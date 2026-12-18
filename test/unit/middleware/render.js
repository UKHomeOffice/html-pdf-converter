'use strict';

const mustache = require('mustache');
const render = require('../../../middleware/render');

describe('middleware/render', () => {
  let req;
  let res;
  let next;

  beforeEach(() => {
    req = { body: { template: '<p>{{name}}</p>' }, log: jest.fn() };
    res = { locals: {} };
    next = jest.fn();
  });

  afterEach(() => jest.restoreAllMocks());

  it('passes the template through when data is absent', () => {
    const renderSpy = jest.spyOn(mustache, 'render');

    render(req, res, next);

    expect(res.locals.html).toBe(req.body.template);
    expect(renderSpy).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it('passes the template through when noRender is set', () => {
    req.body.data = { name: 'Example' };
    req.body.noRender = true;
    const renderSpy = jest.spyOn(mustache, 'render');

    render(req, res, next);

    expect(res.locals.html).toBe(req.body.template);
    expect(renderSpy).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it('renders the template with the supplied data', () => {
    req.body.data = { name: 'Example' };

    render(req, res, next);

    expect(res.locals.html).toBe('<p>Example</p>');
    expect(next).toHaveBeenCalledWith();
  });

  it('passes rendering errors to next', () => {
    req.body.data = { name: 'Example' };
    const error = new Error('render failed');
    jest.spyOn(mustache, 'render').mockImplementation(() => {
      throw error;
    });

    render(req, res, next);

    expect(res.locals.html).toBeUndefined();
    expect(next).toHaveBeenCalledWith(error);
  });
});
