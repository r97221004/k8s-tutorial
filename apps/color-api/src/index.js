const express = require('express');
const mongoose = require('mongoose');
const { getColor } = require('./utils');
const { metricsMiddleware } = require('./metrics');
const { rootRouter } = require('./routes/root');
const { apiRouter } = require('./routes/api');
const { healthRouter, failLiveness, failReadiness } = require('./routes/health');

const app = express();
const port = Number(process.env.PORT) || 8080;

const delayStartup = process.env.DELAY_STARTUP === 'true';

console.log(
  `Delay startup: ${delayStartup}, fail liveness: ${failLiveness}, fail readiness: ${failReadiness}`
);

// First, so it measures every request, whichever router answers it.
app.use(metricsMiddleware);
app.use(express.json()); // parse JSON request bodies into req.body

app.use('/', rootRouter);
app.use('/api', apiRouter);
app.use('/', healthRouter);

// With DELAY_STARTUP, wait a minute before listening, like an app loading a large cache.
const startupDelayMs = delayStartup ? 60_000 : 0;
if (delayStartup) {
  console.log('Starting in 60 seconds');
}

let server;

// Connect to MongoDB first, and only then start taking requests.
// Without a database, color-api can't do its job, so it exits, and Kubernetes restarts it.
const start = async () => {
  const dbUrl = process.env.DB_URL;
  if (!dbUrl) {
    console.error('DB_URL is not set');
    process.exit(1);
  }

  try {
    await mongoose.connect(dbUrl);
    console.log('Connected to MongoDB'); // never log DB_URL: it holds the password
  } catch (error) {
    console.error(`Could not connect to MongoDB: ${error.message}`);
    process.exit(1);
  }

  server = app.listen(port, () => {
    console.log(`color-api listening on port ${port} (color: ${getColor()})`);
  });
};

setTimeout(start, startupDelayMs);

// As PID 1, Node ignores stop signals it doesn't handle.
// SIGTERM: Kubernetes and `docker stop`. SIGINT: Ctrl+C.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down`);
    if (!server) {
      process.exit(0); // still starting: nothing to close
    }
    // Stop taking requests, let the ones in flight finish, then close the database connection.
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  });
}
