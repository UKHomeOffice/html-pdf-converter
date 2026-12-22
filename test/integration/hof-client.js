'use strict';

const puppeteer = require('puppeteer');
const hofConfig = require('hof/config/hof-defaults');
const app = require('../../');

const pdf = Buffer.from('%PDF-1.4\nHOF contract test');
const browser = {
  close: jest.fn().mockResolvedValue(),
  newPage: jest.fn().mockResolvedValue({
    setContent: jest.fn().mockResolvedValue(),
    pdf: jest.fn().mockResolvedValue(pdf)
  })
};

describe('HOF pdfConverter contract', () => {
  let server;
  let PDFConverter;
  let originalPdfConverterUrl;

  beforeAll(async () => {
    originalPdfConverterUrl = hofConfig.apis.pdfConverter;
    server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));

    hofConfig.apis.pdfConverter = `http://127.0.0.1:${server.address().port}/convert`;
    PDFConverter = require('hof').apis.pdfConverter;
    jest.spyOn(puppeteer, 'launch').mockResolvedValue(browser);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    hofConfig.apis.pdfConverter = originalPdfConverterUrl;
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  });

  it('POSTs HTML and resolves with PDF data and the service status', async () => {
    const model = new PDFConverter();
    model.set({ template: '<h1>HOF contract test</h1>', noRender: true });

    const success = new Promise(resolve => {
      model.once('success', (data, settings, statusCode) => resolve({ data, statusCode }));
    });

    const result = await model.save();
    const { data, statusCode } = await success;

    expect(statusCode).toBe(201);
    expect(Buffer.from(result).subarray(0, 4).toString()).toBe('%PDF');
    expect(Buffer.from(data).subarray(0, 4).toString()).toBe('%PDF');
    expect(browser.newPage).toHaveBeenCalledTimes(1);
    expect(browser.close).toHaveBeenCalledTimes(1);
  });
});
