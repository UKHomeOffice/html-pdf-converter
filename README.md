# HTML PDF Converter

[![GitHub release](https://img.shields.io/github/v/release/UKHomeOffice/html-pdf-converter)](https://github.com/UKHomeOffice/html-pdf-converter/releases)

A small HTTP service used by HOF (Home Office Forms) applications to turn HTML into PDF files. It uses [Puppeteer](https://pptr.dev/) and headless Chromium.

You send it an HTML string, or a [Mustache](https://github.com/janl/mustache.js) template with data, in a JSON `POST` request. It sends back the PDF as binary data.

## Contents

- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [API](#api)
- [Health checks and shutdown](#health-checks-and-shutdown)
- [Running locally with Docker](#running-locally-with-docker)
- [Using it from a HOF service](#using-it-from-a-hof-service)
- [Development](#development)
- [Configuration](#configuration)
- [Build, CI and releases](#build-ci-and-releases)
- [Limitations and things to know](#limitations-and-things-to-know)
- [Troubleshooting](#troubleshooting)

## How it works

```mermaid
sequenceDiagram
    participant C as HOF service
    box html-pdf-converter
        participant A as HTTP server<br/>(Express, body-parser, logging)
        participant V as validate
        participant R as render (Mustache)
        participant P as converter (Puppeteer)
        participant B as Headless Chromium
    end

    C->>A: POST /convert<br/>{ template, data, noRender, pdfOptions }
    alt body invalid or larger than BODY_SIZE_LIMIT
        A-->>C: 500 JSON error
    end
    A->>V: req.body
    alt noRender is true
        V->>R: skip validation
    else template missing, not a string, or placeholders missing from data
        V-->>C: 400 { code, message }
    else valid
        V->>R: continue
    end
    alt data present and noRender is not set
        R->>R: Mustache.render(template, data)
    else
        R->>R: use template as is
    end
    R->>P: html + pdfOptions (defaults: A4, waitUntil load)
    P->>B: launch new browser
    P->>B: page.setContent(html, waitUntil)<br/>limited by RENDER_TIMEOUT
    P->>B: page.pdf(options)<br/>limited by RENDER_TIMEOUT
    B-->>P: PDF buffer
    P->>B: browser.close()<br/>always, even after an error or timeout
    P-->>C: 201 PDF bytes (Content-Type: octet-stream)
    Note over P,C: Errors from Puppeteer/Chromium: 400 if the error has a code, otherwise 500 (including timeouts)
```

The sections below describe each part of the diagram.

- **HTTP server** ([index.js](index.js)):
  - Express parses the JSON body, up to `BODY_SIZE_LIMIT`.
  - [churchill](https://www.npmjs.com/package/churchill) and [hof-logger](https://www.npmjs.com/package/hof-logger) log every request, including its status, URL, response time and content length.
  - Health endpoints report liveness and Chromium readiness. On SIGTERM, the server stops accepting connections and waits for pending active work to finish - or timeout if the queue of pending work takes too long to complete.
- **validate** ([middleware/validate.js](middleware/validate.js)):
  - `template` must be present and must be a string.
  - Each `{{placeholder}}` in the template must exist as a **top-level** key in `data`. [lib/missing-data.js](lib/missing-data.js) does this check. If anything is missing, the request fails with a `MissingData` error.
  - If `noRender` is `true`, validation is skipped.
- **render** ([middleware/render.js](middleware/render.js)): if `data` is given and `noRender` isn't set, the template is rendered with Mustache. Otherwise the template is used as it is.
- **converter** and **Headless Chromium** ([models/converter.js](models/converter.js)):
  - A **new** headless Chromium is started for each request, using the flags `--no-sandbox`, `--disable-setuid-sandbox`, `--disable-dev-shm-usage` and `--ignore-certificate-errors`.
  - The HTML is loaded with `page.setContent()`, and `page.pdf()` produces the PDF.
  - Each of these two steps has its own `RENDER_TIMEOUT` limit (default 30 seconds). If a step takes longer, the request fails with a `TimeoutError`.
  - Once launched, browser closure is attempted even when a step fails or times out.
  - Default options are `format: 'A4'` and `waitUntil: 'load'`. Anything in `pdfOptions` is merged on top of these, except that `waitUntil` is only used for `page.setContent()`, and `timeout` is always set to `RENDER_TIMEOUT`.
- **Response** ([controllers/convert.js](controllers/convert.js)): the PDF is returned with status `201`.
- **Errors** ([middleware/error-handler.js](middleware/error-handler.js)): errors are returned as JSON. See [Error responses](#error-responses).

## Project structure

| Path | Purpose |
| --- | --- |
| [index.js](index.js) | Express app: health endpoints, graceful shutdown, logging, JSON body parsing, the `/convert` route and the error handler |
| [config.js](config.js) | Reads configuration from environment variables (and `.env` if `dotenv` is installed) |
| [controllers/convert.js](controllers/convert.js) | `POST /convert` route |
| [middleware/validate.js](middleware/validate.js) | Request validation |
| [middleware/render.js](middleware/render.js) | Mustache rendering |
| [middleware/error-handler.js](middleware/error-handler.js) | Turns errors into JSON responses |
| [models/converter.js](models/converter.js) | Puppeteer/Chromium PDF generation |
| [lib/](lib) | Helpers: placeholder checking and `ValidationError` |
| [test/](test) | Mocha unit and integration tests (Puppeteer is stubbed) |
| [bin/generate_github_app_token.sh](bin/generate_github_app_token.sh) | CI helper: creates a short-lived GitHub App installation token, used to clone `hof-services-config` |
| [Dockerfile](Dockerfile) | Production image, based on Alpine with the system Chromium |
| [.drone.yml](.drone.yml) | CI/CD pipeline |

## API

### `GET /healthz`

Returns `200 OK` whenever the server responds to it. This can be used as a Kubernetes liveness probe; it does not check Chromium.

### `GET /readyz`

Each request launches Chromium, opens a page and closes the browser. It returns `200 OK` if the check completes successfully, or `503 Service Unavailable` if launching Chromium, opening the page, or closing the browser fails, or if shutdown is in progress. The check runs even if shutdown in progress.

### `POST /convert`

Request headers: `Content-Type: application/json`

Request body:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `template` | string | yes | An HTML document, or a Mustache template that renders to HTML |
| `data` | object | no | Values for the Mustache placeholders. If you leave it out, the template is treated as plain HTML. It must then contain no `{{...}}` placeholders, unless `noRender` is set. |
| `noRender` | boolean | no | Skips validation and Mustache rendering, so `template` is sent to Chromium exactly as it is. Useful if your HTML contains `{{ }}` and has already been rendered by the caller. |
| `pdfOptions` | object | no | Passed to Puppeteer's [`page.pdf()`](https://pptr.dev/api/puppeteer.pdfoptions). The default `format` is `'A4'`. Two keys are handled differently: `waitUntil` (default `'load'`) is passed to `page.setContent()` only, not to `page.pdf()`, and any `timeout` you send is ignored and replaced by `RENDER_TIMEOUT`. |

#### Successful response

- Status: `201 Created`
- Header: `Content-Type: octet-stream`. This is the value the service actually sends; it isn't `application/pdf`.
- Body: the raw PDF bytes, starting with `%PDF-1.4…`

#### Error responses

| Status | `code` | When |
| --- | --- | --- |
| `400` | `NoTemplate` | `template` is missing or empty |
| `400` | `InvalidTemplate` | `template` is not a string |
| `400` | `MissingData` | One or more placeholders have no matching key in `data`. Example message: `Data missing: title,name` |
| `400` | `ChromeConnectionRefused` | Chromium refused the connection (`ECONNREFUSED`) |
| `400` | *(other)* | Any other error that has a `code` property |
| `503` | – | Shutdown is in progress |
| `500` | – | Loading the content or generating the PDF took longer than `RENDER_TIMEOUT`. The body is `{ "name": "TimeoutError" }`. |
| `500` | – | Any other error without a `code`: Chromium launch failures, invalid `pdfOptions`, malformed JSON (`"type": "entity.parse.failed"`) or a body larger than `BODY_SIZE_LIMIT` (`"type": "entity.too.large"`). The body may be `{}`, so check the service logs. |

Example:

```json
{ "code": "MissingData", "message": "Data missing: title" }
```

Other routes normally return Express's default `404`, or `503` during shutdown if the request reaches the server.

### Examples

Mustache template with data:

```bash
curl -H "Content-Type: application/json" \
     -d '{
           "template": "<html><head><title>{{title}}</title></head><body><h1>{{header}}</h1><p>{{para}}</p></body></html>",
           "data": { "title": "My title", "header": "My header", "para": "My content" }
         }' \
     -o output.pdf \
     http://localhost:8082/convert
```

Plain HTML with PDF options:

```bash
curl -H "Content-Type: application/json" \
     -d '{
           "template": "<html><body style=\"background:#eee\"><p>Hello world</p></body></html>",
           "pdfOptions": { "printBackground": true, "landscape": true, "margin": { "top": "20mm", "bottom": "20mm" } }
         }' \
     -o output.pdf \
     http://localhost:8082/convert
```

Pre-rendered HTML that contains literal `{{ }}`:

```bash
curl -H "Content-Type: application/json" \
     -d '{ "template": "<p>Use {{name}} as a placeholder</p>", "noRender": true }' \
     -o output.pdf \
     http://localhost:8082/convert
```

Use `-i` instead of `-o output.pdf` if you want to see the status and headers. `file output.pdf` should report `PDF document`.

## Health checks and shutdown

Use `/healthz` for liveness (response with 200 to indicate service is running) and `/readyz` for readiness (launches a separate Chromium instance on every check).

On `SIGTERM`, the service marks itself as shutting down and all new conversion requests are rejected while active requests made previous to shutdown are finalized. Requests made during shutdown receive `503` responses.

The service waits for active conversion tasks started before shutdown to complete before shutdown. It exits with code `0` when shutdown completes, or code `1` if closing the server fails or `SHUTDOWN_GRACE_PERIOD` expires.

## Running locally with Docker

This is the recommended way to run the converter alongside a HOF service on your machine.

1. Find a tag on [quay.io/ukhomeofficedigital/html-pdf-converter](https://quay.io/repository/ukhomeofficedigital/html-pdf-converter?tab=tags). Images are tagged with the git commit SHA, and release tags (for example `3.1.0`) are also published. In deployments, refer to images by digest (`image:tag@sha256:…`) so the image can't change underneath you.

2. Pull the image and start it. HOF apps normally use ports `8080` and `8081`, so map the converter to `8082`:

   ```bash
   docker pull quay.io/ukhomeofficedigital/html-pdf-converter:<tag>
   docker run --rm -it -p 8082:8080 quay.io/ukhomeofficedigital/html-pdf-converter:<tag>
   ```

   > **Apple Silicon (arm64) Macs:** the image is built for `linux/amd64` only. Add `--platform linux/amd64` to `docker pull`, `docker run` and `docker build`.

3. When it's ready, you'll see:

   ```
   2026-01-01T12:00:00.000Z - info: Listening on localhost:8080
   ```

   The log line shows the port **inside** the container (`8080`). The `host` value is only used in this message, because the server listens on all interfaces. Run `docker ps` to check the port mapping.

4. Send a test request (see [Examples](#examples)). A successful conversion is logged like this:

   ```
   info:  status=201, method=POST, url=/convert, id=0T9mOrZT, response_time=392, content_length=39644
   ```

To build and run the image from source:

```bash
docker build -t html-pdf-converter .          # add --platform linux/amd64 on Apple Silicon
docker run --rm -it -p 8082:8080 html-pdf-converter
```

## Using it from a HOF service

HOF services find the converter through the `PDF_CONVERTER_URL` environment variable, which should point at the `/convert` endpoint:

```bash
PDF_CONVERTER_URL=http://localhost:8082/convert
```

In deployed environments, this points to the converter's Kubernetes service, for example `http://html-pdf-converter:<port>/convert`. The service usually renders its own HTML (for example a summary page with inlined CSS), POSTs it as `template`, and attaches the returned PDF to an email or uploads it.

## Development

Prerequisites:

- Node.js (see `engines` in [package.json](package.json))
- Yarn (the repo uses [yarn.lock](yarn.lock))

```bash
git clone git@github.com:UKHomeOffice/html-pdf-converter.git
cd html-pdf-converter
yarn install      # Puppeteer also downloads a matching Chrome into ~/.cache/puppeteer
yarn start        # node .  → http://localhost:8080
```

Other scripts:

| Command | Description |
| --- | --- |
| `yarn dev` | Runs the app with `nodemon` and loads `.env` via `dotenv` |
| `yarn unit` | Runs the Mocha tests in `test/` (unit and integration, with Puppeteer stubbed so no browser is needed) |
| `yarn lint` | Runs ESLint with `eslint-config-hof` |
| `yarn test` | Runs `unit`, then `lint` (this is what CI runs) |

Use `DEBUG=pdf:*` to turn on detailed debug output from the middleware, for example `DEBUG=pdf:* yarn start`.

## Configuration

Configuration is read from environment variables in [config.js](config.js). If `dotenv` is installed (dev dependency), a `.env` file is loaded as well.

| Variable | Default | Description |
| --- | --- | --- |
| `APP_PORT` / `PORT` | `8080` | Port to listen on. `APP_PORT` is used if both are set. |
| `APP_HOST` | `localhost` | Only used in the startup log message. The server binds to all interfaces. |
| `LOG_LEVEL` | `info` | hof-logger level (for example `debug`, `info`, `error` or `silent`) |
| `BODY_SIZE_LIMIT` | `2mb` | Maximum JSON request body size (see [Troubleshooting](#troubleshooting)) |
| `NODE_ENV` | – | Read into config but not currently used |
| `DEBUG` | – | Turns on [`debug`](https://www.npmjs.com/package/debug) output, for example `pdf:*` |
| `PUPPETEER_EXECUTABLE_PATH` | Puppeteer's bundled Chrome | Chromium binary to use. The Docker image sets this to `/usr/bin/chromium-browser`. |
| `PUPPETEER_SKIP_DOWNLOAD` | – | Set in the Docker image so `yarn install` doesn't download Chrome |
| `RENDER_TIMEOUT` | `30000` | Time limit in milliseconds, applied **separately** to loading the content (`page.setContent()`) and generating the PDF (`page.pdf()`). A request can therefore take up to about twice this value, plus browser start and close time. `0` or a non-numeric value uses the default. |
| `SHUTDOWN_GRACE_PERIOD` | `30000` | Time in milliseconds allowed after SIGTERM for server closure and tracked Chromium operations to complete. Use a positive integer. `0` or a non-numeric value uses the default. On expiry the process exits with code `1`. |

## Build, CI and releases

- **Docker image** ([Dockerfile](Dockerfile)):
  - Built on `quay.io/ukhomeofficedigital/hof-nodejs`
  - Installs the Alpine `chromium` package and fonts (`ttf-freefont`, `freetype` and `harfbuzz`).
  - Removes npm.
  - Installs production dependencies only.
  - Runs as the non-root user `999`.
- **Drone CI** ([.drone.yml](.drone.yml)) runs on pushes and PRs to `master`, and on tags:
  1. On pushes and PRs (not tags): generate a GitHub App token with [bin/generate_github_app_token.sh](bin/generate_github_app_token.sh), and use it to clone `UKHomeOfficeForms/hof-services-config` (pruned to its `infrastructure` folder). The token file is deleted after the clone. The clone is listed in [.dockerignore](.dockerignore), so it never ends up in the image.
  2. Trivy scan of the base image
  3. `yarn install`, `yarn run lint` and `yarn test`
  4. Docker build
  5. Trivy scan of the final image (approved CVE exceptions go in [cve-exceptions.txt](cve-exceptions.txt))
  6. Push to Quay, tagged with the commit SHA. Git tags are also pushed under the tag name.

  The pipeline is also triggered by pushes to `feature/*`, `deps-*` and `deps/*` branches. On those pushes only step 1 runs, because the other steps are limited to `master`. Their code is built and tested through the PR into `master`.
- **GitHub App secrets**: the token step needs the Drone secrets `HOF_GH_APP_ID`, `HOF_GH_APP_PK` (the private key) and `HOF_GH_APP_INSTALL_ID`. These replace the old `drone_git_username` / `drone_git_token` secrets.
- **Scheduled security scans**: a `security_scans` cron job generates its own GitHub App token, clones `hof-services-config`, rebuilds the image and runs strict Trivy scans. Failures are posted to the `sas-hof-security` Slack channel.
- **GitHub Actions**: [scan-for-evil-packages.yml](.github/workflows/scan-for-evil-packages.yml) checks dependencies against known malicious packages. It's triggered by HOF Maestro Scanner.

To release, merge to `master`, then create a git tag on `master`. The image is published to Quay under that tag.

## Limitations and things to know

- **External resources:** the HTML is loaded into a blank page, so **relative** URLs (`/css/app.css`, `images/logo.png`) can't be resolved. Inline your CSS in `<style>` tags, and embed images and fonts as `data:` URIs. Absolute URLs might load if the container has network access, but don't rely on this.
- **Nested data:** placeholder validation only checks the top-level keys of `data`. Dotted placeholders such as `{{person.name}}` fail with `MissingData`, even when `data.person.name` exists. Sections like `{{#items}}…{{/items}}` aren't validated. Either flatten your data, or render the HTML yourself and send it with `noRender: true`.
- **Performance:** each conversion and readiness check starts and stops its own Chromium instance. That's simple and isolated, but it takes noticeable time and memory (often several seconds per PDF on small containers), so size your replicas, probe frequency and timeouts to match.
- **Security:** Chromium runs with `--no-sandbox` and `--ignore-certificate-errors`. Only send trusted, server-generated HTML, and don't expose this service publicly.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Could not find Chrome (ver. …)` or `Could not find browser revision …` when running locally | Run `yarn install` again, or `npx puppeteer browsers install chrome`. Check that `PUPPETEER_SKIP_DOWNLOAD` isn't set in your shell. |
| `no match for platform in manifest` when pulling or building | You're on an arm64 machine. Add `--platform linux/amd64`. |
| `400 MissingData` | Add the listed keys to `data`, flatten nested data, or use `noRender: true` |
| `500` with `"name": "TimeoutError"` | Loading or rendering took longer than `RENDER_TIMEOUT`. Common causes are very large documents, or `waitUntil: 'networkidle0'` waiting on external resources that never load. Inline your assets, or increase `RENDER_TIMEOUT`. Make sure the calling service's HTTP timeout is longer than about twice `RENDER_TIMEOUT`. |
| `500` with an empty `{}` body | Check the service logs, which contain the full error. This is usually a Chromium launch failure or invalid `pdfOptions`. |
| `500` with `"type": "entity.too.large"` | The request is bigger than `BODY_SIZE_LIMIT`. Increase the limit, or shrink the payload; large inlined images are a common cause. |
| `/readyz` returns `503` | Check the logs for a Chromium launch, page creation or browser close failure, or check whether the service is shutting down. |
| HOF service can't reach the converter | Check that `PDF_CONVERTER_URL` includes `/convert` and uses the host port (for example `8082`), not the container port |
| Missing styles or images in the PDF | Inline the assets (see [Limitations](#limitations-and-things-to-know)) |
