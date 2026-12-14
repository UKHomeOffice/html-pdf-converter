'use strict';

const puppeteer = require('puppeteer');
const debug = require('debug')('pdf:models:converter');
const config = require('../config');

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
      let timer;

      try {
        await Promise.race([
          page.setContent(html, contentOptions),
          new Promise((resolve, reject) => {
            timer = setTimeout(() => {
              const error = new Error(
                `Content rendering timed out after ${config.renderTimeout} ms`
              );
              error.name = 'TimeoutError';
              reject(error);
            }, config.renderTimeout);
          })
        ]);
      } finally {
        clearTimeout(timer);
      }

      const data = await page.pdf(renderOptions);
      return Buffer.from(data, 'base64');
    } finally {
      await browser.close().catch(err => {
        debug('Failed to close browser %o', err);
      });
    }
  }
};