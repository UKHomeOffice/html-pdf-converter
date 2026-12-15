'use strict';

const puppeteer = require('puppeteer');
const debug = require('debug')('pdf:models:converter');
const config = require('../config');

async function withRenderTimeout(operation, description) {
  let timer;

  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          const error = new Error(
            `${description} timed out after ${config.renderTimeout} ms`
          );
          error.name = 'TimeoutError';
          reject(error);
        }, config.renderTimeout);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = class PDFConverterModel {
  async create(html, options) {
    const opts = {
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--ignore-certificate-errors'
      ]
    };

    const { waitUntil = 'load', ...pdfOptions } = options || {};

    const contentOptions = {
      waitUntil,
      timeout: config.renderTimeout
    };

    const renderOptions = {
      format: 'A4',
      ...pdfOptions,
      timeout: config.renderTimeout
    };

    const browser = await puppeteer.launch(opts);

    try {
      const page = await browser.newPage();

      await withRenderTimeout(
        () => page.setContent(html, contentOptions),
        'Content rendering'
      );
      const data = await withRenderTimeout(
        () => page.pdf(renderOptions),
        'PDF rendering'
      );

      return Buffer.from(data, 'base64');
    } finally {
      await browser.close().catch(err => {
        debug('Failed to close browser %o', err);
      });
    }
  }
};
