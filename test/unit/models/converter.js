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
    sinon.restore();
    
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

  it('closes the browser when content injection remains pending', async () => {
    const clock = sinon.useFakeTimers();
    page.setContent.returns(sinon.promise());

    const result = new Converter().create('<h1>Test</h1>');
    const rejection = assert.rejects(result, {
      name: 'TimeoutError',
      message: 'Content rendering timed out after 1500 ms'
    });

    await clock.tickAsync(0);
    sinon.assert.calledOnce(page.setContent);

    await clock.tickAsync(1499);
    sinon.assert.notCalled(browser.close);

    await clock.tickAsync(1);
    await rejection;

    sinon.assert.notCalled(page.pdf);
    sinon.assert.calledOnce(browser.close);
  });

  it('closes the browser when PDF generation remains pending', async () => {
    const clock = sinon.useFakeTimers();
    page.pdf.returns(sinon.promise());

    const result = new Converter().create('<h1>Test</h1>');
    const rejection = assert.rejects(result, {
      name: 'TimeoutError',
      message: 'PDF rendering timed out after 1500 ms'
    });

    await clock.tickAsync(0);
    sinon.assert.calledOnce(page.pdf);

    await clock.tickAsync(1499);
    sinon.assert.notCalled(browser.close);

    await clock.tickAsync(1);
    await rejection;

    sinon.assert.calledOnce(browser.close);
  });
  describe('waitForPendingProcesses', function () {
    this.timeout(5000);

    it('waits for all pending conversions', async () => {
      const clock = sinon.useFakeTimers();
      const firstProcess = sinon.promise();
      const secondProcess = sinon.promise();
      page.setContent.onFirstCall().returns(firstProcess);
      page.setContent.onSecondCall().returns(secondProcess);

      const conversion1 = new Converter().create('<h1>First</h1>');
      const conversion2 = new Converter().create('<h1>Second</h1>');
      await clock.tickAsync(0);

      const hasFinishedSpy = sinon.spy();
      const waiting = Converter.waitForPending().then(hasFinishedSpy);
      await clock.tickAsync(0);
      sinon.assert.notCalled(hasFinishedSpy);

      firstProcess.resolve();
      await conversion1;
      await clock.tickAsync(0);
      sinon.assert.notCalled(hasFinishedSpy);

      secondProcess.resolve();
      await Promise.all([conversion2, waiting]);
      sinon.assert.calledOnce(hasFinishedSpy);
    });
  });

  it('Waits until before timeout if there are pending processes', async () => {
    const clock = sinon.useFakeTimers();
    const pendingProcess = sinon.promise();
    page.setContent.returns(pendingProcess);

    const conversion = new Converter().create('<h1>Test</h1>');
    const hasFinishedSpy = sinon.spy();
    const waiting = Converter.waitForPending().then(hasFinishedSpy);

    try {
      await clock.tickAsync(0);
      sinon.assert.notCalled(hasFinishedSpy);

      await clock.tickAsync(1499);
      sinon.assert.notCalled(hasFinishedSpy);
    } finally {
      pendingProcess.resolve();
      await conversion;
      await waiting;
      sinon.assert.calledOnce(hasFinishedSpy);
    }
  });
  describe('checkReady', () => {
    beforeEach(() => {
      sinon.restore();
    });

    it('should not throw error if the browser launches successfully', async () => {
      let testBrowser = {
        newPage: sinon.stub().resolves(true),
        close: sinon.stub().resolves()
      };
      sinon.stub(puppeteer, 'launch').resolves(testBrowser);

      try {
        await Converter.checkReady();
        sinon.assert.calledOnce(puppeteer.launch);
        sinon.assert.calledOnce(testBrowser.newPage);
        sinon.assert.calledOnce(testBrowser.close);
      } catch (error) {
        sinon.assert.fail('checkReady threw an error');
      }
    });
    it('should throw an error if the browser fails to launch', async () => {
      sinon.stub(puppeteer, 'launch').rejects(new Error('Launch failed'));

      try {
        await Converter.checkReady();
        sinon.assert.fail('checkReady did not throw an error');
      } catch (error) {
        sinon.assert.calledOnce(puppeteer.launch);
      }
    });
    it('should throw an error if the browser fails to create new page', async () => {
      let testBrowser = {
        newPage: sinon.stub().rejects(new Error('New page failed')),
        close: sinon.stub().resolves()
      };
      sinon.stub(puppeteer, 'launch').resolves(testBrowser);

      try {
        await Converter.checkReady();
        sinon.assert.fail('checkReady did not throw an error');
      } catch (error) {
        sinon.assert.calledOnce(puppeteer.launch);
        sinon.assert.calledOnce(testBrowser.newPage);
        sinon.assert.calledOnce(testBrowser.close);
      }
    });
  });
});
