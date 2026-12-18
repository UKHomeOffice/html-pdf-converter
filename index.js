'use strict';

const app = require('express')();
const bodyParser = require('body-parser');
const churchill = require('churchill');
const config = require('./config');
const logger = require('hof-logger')({
  loglevel: config.loglevel || 'info'
});
const controller = require('./controllers/convert');
const errorHandler = require('./middleware/error-handler');
const converter = require('./models/converter');

app.locals.shuttingDown = false;

app.use(churchill(logger));

app.get('/healthz', (req, res) => res.sendStatus(app.locals.shuttingDown ? 503 : 200));
app.get('/readyz', async (req, res) => {
  try {
    await converter.checkReady();
    res.sendStatus(app.locals.shuttingDown ? 503 : 200);
  } catch (error) {
    logger.error('Chromium readiness check failed', error);
    res.sendStatus(503);
  }
});

app.use((req, res, next) => {
  if (app.locals.shuttingDown) {
    return res.sendStatus(503);
  }
  return next();
});

app.use(bodyParser.json({ limit: config.limit }));

app.use('/convert', controller);
app.use(errorHandler);
const server = app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  logger.info(`Listening on ${config.host}:${config.port}`);
});

process.once('SIGTERM', () => {
  app.locals.shuttingDown = true;
  logger.info('SIGTERM received, shutting down');

  const timer = setTimeout(() => {
    logger.error('Shutdown grace period expired, forcing shutdown');
    process.exit(1);
  }, config.shutdownGracePeriod);

  server.close(async error => {
    if (error) {
      logger.error('Failed to close server gracefully, forcing shutdown', error);
      process.exit(1);
    }
    await converter.waitForPending().then(() => {
      clearTimeout(timer);
      logger.info('Shutdown complete');
      process.exit(0);
    });
  });
});

module.exports = app;
