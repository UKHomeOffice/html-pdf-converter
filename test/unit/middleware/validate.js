'use strict';

const validate = require('../../../middleware/validate');
const ValidationError = require('../../../lib/validation-error');

describe('middleware/validate', () => {
  it('skips validation when noRender is set', () => {
    const req = { body: { noRender: true }, log: jest.fn() };
    const next = jest.fn();

    validate(req, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(req.log).not.toHaveBeenCalled();
  });

  describe('called with no template', () => {
    const req = {
      log: jest.fn(),
      body: {
        template: undefined
      }
    };
    const res = {};

    it('returns a NoTemplate ValidationError', () =>
      validate(req, res, error => {
        expect(error).toBeInstanceOf(Error);
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.code).toBe('NoTemplate');
        expect(error.message).toBe('Template must be supplied');
      })
    );
  });

  describe('called with a template that is not a string', () => {
    const req = {
      log: jest.fn(),
      body: {
        template: 1234
      }
    };
    const res = {};

    it('returns a InvalidTemplate ValidationError', () =>
      validate(req, res, error => {
        expect(error).toBeInstanceOf(Error);
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.code).toBe('InvalidTemplate');
        expect(error.message).toBe('Template must be a string');
      })
    );
  });

  describe('called with a mustache template and missing data', () => {
    const req = {
      log: jest.fn(),
      body: {
        template: '<p>{{content}}</p>',
        data: {}
      }
    };
    const res = {};

    it('returns a MissingData ValidationError and names of missing data', () =>
      validate(req, res, error => {
        expect(error).toBeInstanceOf(Error);
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.code).toBe('MissingData');
        expect(error.message).toBe('Data missing: content');
      })
    );
  });

  describe('called with a HTML template string', () => {
    const req = {
      log: jest.fn(),
      body: {
        template: '<p>Content</p>'
      }
    };
    const res = {};

    it('Does not return an error', () =>
      validate(req, res, error => {
        expect(error).toBeUndefined();
      })
    );
  });

  describe('called with a mustache template with data', () => {
    const req = {
      log: jest.fn(),
      body: {
        template: '<p>{{content}}</p>',
        data: {
          content: 'My content'
        }
      }
    };
    const res = {};

    it('Does not return an error', () =>
      validate(req, res, error => {
        expect(error).toBeUndefined();
      })
    );
  });
});
