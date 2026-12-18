'use strict';

const puppeteer = require('puppeteer');
const debug = require('debug')('pdf:models:converter');
const config = require('../config');

const pendingProcessBacklog = new Set();
const launchOpts = {
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--ignore-certificate-errors'
  ],
  handleSIGTERM: false
};

async function addToProcessBacklog(operation) {
  const task = operation();
  pendingProcessBacklog.add(task);
  try {
    return await task;
  } finally {
    pendingProcessBacklog.delete(task);
  }
}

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
  static async waitForPending() {
    while (pendingProcessBacklog.size) {
      await Promise.allSettled([...pendingProcessBacklog]);
    }
  }

  static async checkReady() {
    return addToProcessBacklog(async () => {
      let browser;
      try {
        browser = await puppeteer.launch(launchOpts);
        await browser.newPage();
      } finally {
        await browser?.close();
      }
    });
  }

  async create(html, options) {
    return addToProcessBacklog(async () => {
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

      const browser = await puppeteer.launch(launchOpts);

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
    });
  }
};
