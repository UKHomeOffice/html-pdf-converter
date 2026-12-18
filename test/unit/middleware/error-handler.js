'use strict';

const errorHandler = require('../../../middleware/error-handler');

describe('middleware/error-handler', () => {
  let req;
  let res;

  beforeEach(() => {
    req = { log: jest.fn() };
    res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  });

  it('maps connection refusal to a Chrome connection error', () => {
    const error = { code: 'ECONNREFUSED', message: 'connection refused' };

    errorHandler(error, req, res, jest.fn());

    expect(error).toEqual({
      code: 'ChromeConnectionRefused',
      message: 'Ensure Chrome Headless is running'
    });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(error);
    expect(req.log).toHaveBeenCalledWith('error', 'html-pdf-converter: Handling error', error);
  });

  it('returns other coded errors as 400', () => {
    const error = { code: 'MissingData', message: 'Data missing: name' };

    errorHandler(error, req, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(error);
  });

  it('returns uncoded errors as 500', () => {
    const error = new Error('unexpected failure');

    errorHandler(error, req, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(error);
    expect(req.log).toHaveBeenCalledWith('error', 'html-pdf-converter: Handling error', error);
  });
});
