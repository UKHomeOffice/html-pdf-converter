'use strict';
try {
  require('dotenv').config();
} catch (e) {
  // noop
}

/* eslint-disable no-process-env */
const config = {
  port: process.env.APP_PORT || process.env.PORT || 8080,
  host: process.env.APP_HOST || 'localhost',
  env: process.env.NODE_ENV,
  loglevel: process.env.LOG_LEVEL,
  limit: process.env.BODY_SIZE_LIMIT || '2mb',
  renderTimeout: Number.parseInt(process.env.RENDER_TIMEOUT, 10) || 30000,
  shutdownGracePeriod: Number.parseInt(process.env.SHUTDOWN_GRACE_PERIOD, 10) || 30000
};

module.exports = config;
