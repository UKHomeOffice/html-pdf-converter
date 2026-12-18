#!/bin/sh
set -eu

image=${1:?Usage: sh bin/test-container.sh IMAGE}
container=$(docker run -d "$image")

cleanup() {
  result=$?
  if [ "$result" -ne 0 ]; then
    docker logs "$container" || true
  fi
  docker rm -f "$container" >/dev/null || true
}
trap cleanup EXIT

docker cp test/fixtures/template.html "$container:/tmp/template.html"
docker cp test/fixtures/mustache.html "$container:/tmp/mustache.html"
docker cp test/fixtures/csl-summary-applicant.html "$container:/tmp/csl-summary-applicant.html"
docker cp test/fixtures/lmr-summary.html "$container:/tmp/lmr-summary.html"
docker cp test/container/smoke.cjs "$container:/tmp/smoke.cjs"
docker exec "$container" node /tmp/smoke.cjs
