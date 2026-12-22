'use strict';

const puppeteer = require('puppeteer');
const config = require('../../../config');
const Converter = require('../../../models/converter');

describe('models/converter', () => {
  let browser;
  let page;

  beforeEach(() => {
    page = {
      setContent: jest.fn().mockResolvedValue(),
      pdf: jest.fn().mockResolvedValue(Buffer.from('pdf'))
    };

    browser = {
      newPage: jest.fn().mockResolvedValue(page),
      close: jest.fn().mockResolvedValue()
    };

    jest.spyOn(puppeteer, 'launch').mockResolvedValue(browser);
    jest.replaceProperty(config, 'renderTimeout', 1500);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('closes the browser after success', async () => {
    const result = await new Converter().create('<h1>Test</h1>');

    expect(result).toEqual(Buffer.from('pdf'));
    expect(browser.close).toHaveBeenCalledTimes(1);
  });

  it('returns the PDF when closing the browser fails', async () => {
    browser.close.mockRejectedValue(new Error('close failed'));

    await expect(new Converter().create('<h1>Test</h1>')).resolves.toEqual(Buffer.from('pdf'));
    expect(browser.close).toHaveBeenCalledTimes(1);
  });

  it('preserves a rendering error when closing the browser also fails', async () => {
    const error = new Error('render failed');
    page.pdf.mockRejectedValue(error);
    browser.close.mockRejectedValue(new Error('close failed'));

    await expect(new Converter().create('<h1>Test</h1>')).rejects.toBe(error);
    expect(browser.close).toHaveBeenCalledTimes(1);
  });

  it('propagates browser launch failures', async () => {
    const error = new Error('launch failed');
    puppeteer.launch.mockRejectedValue(error);

    await expect(new Converter().create('<h1>Test</h1>')).rejects.toBe(error);
    expect(browser.newPage).not.toHaveBeenCalled();
    expect(browser.close).not.toHaveBeenCalled();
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
      stub.mockRejectedValue(error);

      await expect(new Converter().create('<h1>Test</h1>')).rejects.toBe(error);
      expect(stub).toHaveBeenCalledTimes(1);
      expect(browser.close).toHaveBeenCalledTimes(1);
    });
  });

  it('passes timeout and waitUntil to the correct operations', async () => {
    await new Converter().create('<h1>Test</h1>', {
      waitUntil: 'networkidle0',
      timeout: 0
    });

    expect(page.setContent.mock.calls[0][1]).toEqual({
      waitUntil: 'networkidle0',
      timeout: 1500
    });

    const pdfOptions = page.pdf.mock.calls[0][0];
    expect(pdfOptions.timeout).toBe(1500);
    expect(Object.hasOwn(pdfOptions, 'waitUntil')).toBe(false);
  });

  it('defaults waitUntil to load', async () => {
    await new Converter().create('<h1>Test</h1>');

    expect(page.setContent.mock.calls[0][1].waitUntil).toBe('load');
  });

  it('closes the browser when content injection remains pending', async () => {
    jest.useFakeTimers();
    page.setContent.mockReturnValue(new Promise(() => {}));

    const result = new Converter().create('<h1>Test</h1>');
    const rejection = expect(result).rejects.toMatchObject({
      name: 'TimeoutError',
      message: 'Content rendering timed out after 1500 ms'
    });

    await jest.advanceTimersByTimeAsync(0);
    expect(page.setContent).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1499);
    expect(browser.close).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    await rejection;

    expect(page.pdf).not.toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalledTimes(1);
  });

  it('closes the browser when PDF generation remains pending', async () => {
    jest.useFakeTimers();
    page.pdf.mockReturnValue(new Promise(() => {}));

    const result = new Converter().create('<h1>Test</h1>');
    const rejection = expect(result).rejects.toMatchObject({
      name: 'TimeoutError',
      message: 'PDF rendering timed out after 1500 ms'
    });

    await jest.advanceTimersByTimeAsync(0);
    expect(page.pdf).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1499);
    expect(browser.close).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    await rejection;

    expect(browser.close).toHaveBeenCalledTimes(1);
  });
});
