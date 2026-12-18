'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');

const url = 'http://127.0.0.1:8080/convert';
const template = fs.readFileSync('/tmp/template.html', 'utf8');
const mustacheTemplate = fs.readFileSync('/tmp/mustache.html', 'utf8');
const cslSummary = fs.readFileSync('/tmp/csl-summary-applicant.html', 'utf8');
const lmrSummary = fs.readFileSync('/tmp/lmr-summary.html', 'utf8');

async function waitForServer() {
  const deadline = Date.now() + 30000;

  while (Date.now() < deadline) {
    const connected = await new Promise(resolve => {
      const socket = net.createConnection({ host: '127.0.0.1', port: 8080 });
      socket.setTimeout(1000);
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
      socket.once('timeout', () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (connected) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Timed out waiting for the converter to start');
}

async function checkPdf(name, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000)
  });
  const pdf = Buffer.from(await response.arrayBuffer());

  assert.equal(response.status, 201, `${name}: unexpected status ${response.status}: ${pdf.toString()}`);
  assert.equal(response.headers.get('content-type'), 'octet-stream', `${name}: unexpected content type`);
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-', `${name}: response is not a PDF`);
  console.log(`${name}: received a PDF`);
}

async function main() {
  await waitForServer();
  await checkPdf('plain HTML', { template });
  await checkPdf('Mustache template', {
    template: mustacheTemplate,
    data: { title: 'Example title', header: 'Example header', para: 'Example content' }
  });
  await checkPdf('noRender', { template: mustacheTemplate, noRender: true });
  await checkPdf('CSL applicant summary', { template: cslSummary, noRender: true });
  await checkPdf('LMR summary', { template: lmrSummary, noRender: true });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
