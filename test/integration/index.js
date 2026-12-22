'use strict';

const supertest = require('supertest');
const puppeteer = require('puppeteer');
const mustache = require('mustache');
const path = require('path');
const fs = require('fs');
const fixtures = path.resolve(__dirname, '../fixtures');

const template = fs.readFileSync(`${fixtures}/template.html`, 'utf-8');
const mustacheTemplate = fs.readFileSync(`${fixtures}/mustache.html`, 'utf-8');

const App = require('../../');
const result = Buffer.from('');

describe('POSTing to /convert', () => {
  let pdfStub;
  let setContentStub;

  beforeEach(() => {
    pdfStub = jest.fn().mockResolvedValue(result);
    setContentStub = jest.fn().mockResolvedValue();
    const clientStub = {
      close: jest.fn().mockResolvedValue(),
      newPage: jest.fn().mockResolvedValue({
        setContent: setContentStub,
        pdf: pdfStub
      })
    };
    jest.spyOn(puppeteer, 'launch').mockResolvedValue(clientStub);
    jest.spyOn(mustache, 'render');
  });

  afterEach(() => jest.restoreAllMocks());

  describe('without a template', () => {
    it('returns a NoTemplate, 400 JSON error', () =>
      supertest(App)
        .post('/convert')
        .expect('Content-type', /json/)
        .expect(400, {
          code: 'NoTemplate',
          message: 'Template must be supplied'
        })
    );
  });

  describe('with a non-string template', () => {
    it('returns a InvalidTemplate, 400 JSON error', () =>
      supertest(App)
        .post('/convert')
        .send({ template: 1234 })
        .expect('Content-type', /json/)
        .expect(400, {
          code: 'InvalidTemplate',
          message: 'Template must be a string'
        })
    );
  });

  describe('with a mustache template and incomplete data', () => {
    it('returns a MissingTemplateData, 400 JSON error', () => {
      return supertest(App)
        .post('/convert')
        .send({
          template: mustacheTemplate,
          data: { title: 'My title' }
        })
        .expect('Content-type', /json/)
        .expect(400, {
          code: 'MissingData',
          message: 'Data missing: header,para'
        });
    });
  });

  describe('if the client can\'t connect to chrome', () => {
    beforeEach(() => {
      puppeteer.launch.mockRejectedValue({ code: 'ECONNREFUSED' });
    });

    it('returns a 400 error', () => {
      return supertest(App)
        .post('/convert')
        .send({ template: template })
        .expect('Content-type', /json/)
        .expect(400, {
          code: 'ChromeConnectionRefused',
          message: 'Ensure Chrome Headless is running'
        })
        .expect(res => expect(res.error).toBeInstanceOf(Error));
    });
  });

  describe('with a valid html string', () => {
    it('renders the html without calling a mustache render', () => {
      return supertest(App)
        .post('/convert')
        .send({ template: template })
        .expect(201)
        .expect('Content-type', /octet-stream/)
        .expect(() => expect(mustache.render).not.toHaveBeenCalled());
    });

    it('returns a 201 and a PDF', () => {
      return supertest(App)
        .post('/convert')
        .send({ template: template })
        .expect(201)
        .expect('Content-type', /octet-stream/)
        .expect(res => expect(res.text).toBe(result.toString()));
    });

    it('can render a mustache template with a complete data set', () => {
      return supertest(App)
        .post('/convert')
        .send({
          template: mustacheTemplate,
          data: {
            title: 'My title',
            header: 'My header',
            para: 'My para'
          }
        })
        .expect(201)
        .expect('Content-type', /octet-stream/)
        .expect(res => expect(res.text).toBe(result.toString()));
    });

    it('passes pdf render options to pdf method if defined', () => {
      return supertest(require('../../'))
        .post('/convert')
        .send({ template: template, pdfOptions: { printBackgrounds: true } })
        .expect(201)
        .expect('Content-type', /octet-stream/)
        .expect(() => {
          expect(pdfStub).toHaveBeenCalledTimes(1);
          expect(pdfStub).toHaveBeenCalledWith(
            expect.objectContaining({ format: 'A4', printBackgrounds: true })
          );
        });
    });

    it('respects custom waitUntil option if defined', () => {
      return supertest(require('../../'))
        .post('/convert')
        .send({ template: template, pdfOptions: { waitUntil: 'networkidle0' } })
        .expect(201)
        .expect('Content-type', /octet-stream/)
        .expect(() => {
          expect(setContentStub).toHaveBeenCalledTimes(1);
          expect(setContentStub).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ waitUntil: 'networkidle0' })
          );
        });
    });

    it('waits for load event by default', () => {
      return supertest(require('../../'))
        .post('/convert')
        .send({ template: template })
        .expect(201)
        .expect('Content-type', /octet-stream/)
        .expect(() => {
          expect(setContentStub).toHaveBeenCalledTimes(1);
          expect(setContentStub).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ waitUntil: 'load' })
          );
        });
    });
  });
});
