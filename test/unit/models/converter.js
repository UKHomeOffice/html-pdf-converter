'use strict';

const assert = require('assert');
const sinon = require('sinon');
const puppeteer = require('puppeteer');
const config = require('../../../config');
const Converter = require('../../../models/converter');

describe('models/converter', () => {
  let browser;
  let page;

  beforeEach(() => {
    page = {
      setContent: sinon.stub().resolves(),
      pdf: sinon.stub().resolves(Buffer.from('pdf'))
    };

    browser = {
      newPage: sinon.stub().resolves(page),
      close: sinon.stub().resolves()
    };

    sinon.stub(puppeteer, 'launch').resolves(browser);
    sinon.stub(config, 'renderTimeout').value(1500);
  });

  afterEach(() => sinon.restore());

  it('closes the browser after success', async () => {
    const result = await new Converter().create('<h1>Test</h1>');

    assert.deepStrictEqual(result, Buffer.from('pdf'));
    sinon.assert.calledOnce(browser.close);
  });

  [
    { operation: 'newPage', message: 'newPage failed' },
    { operation: 'setContent', message: 'setContent failed' },
    { operation: 'pdf', message: 'pdf failed' },
    { operation: 'setContent', message: 'setContent timeout', timeout: true },
    { operation: 'pdf', message: 'pdf timeout', timeout: true }
  ].forEach(({ operation, message, timeout }) => {
    it(`closes the browser after ${message}`, async () => {
      const error = new Error(message);
      if (timeout) {
        error.name = 'TimeoutError';
      }

      const stub = operation === 'newPage' ? browser.newPage : page[operation];
      stub.rejects(error);

      await assert.rejects(
        new Converter().create('<h1>Test</h1>'),
        actual => actual === error
      );
      sinon.assert.calledOnce(stub);
      sinon.assert.calledOnce(browser.close);
    });
  });

  it('passes timeout and waitUntil to the correct operations', async () => {
    await new Converter().create('<h1>Test</h1>', {
      waitUntil: 'networkidle0',
      timeout: 0
    });

    assert.deepStrictEqual(page.setContent.firstCall.args[1], {
      waitUntil: 'networkidle0',
      timeout: 1500
    });

    const pdfOptions = page.pdf.firstCall.args[0];
    assert.strictEqual(pdfOptions.timeout, 1500);
    assert.strictEqual(Object.hasOwn(pdfOptions, 'waitUntil'), false);
  });

  it('defaults waitUntil to load', async () => {
    await new Converter().create('<h1>Test</h1>');

    assert.strictEqual(page.setContent.firstCall.args[1].waitUntil, 'load');
  });
});
