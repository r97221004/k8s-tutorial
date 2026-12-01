const express = require('express');
const { getColor } = require('./utils');
const { rootRouter } = require('./routes/root');
const { apiRouter } = require('./routes/api');
const { healthRouter, failLiveness, failReadiness } = require('./routes/health');

const app = express();
const port = Number(process.env.PORT) || 8080;

const delayStartup = process.env.DELAY_STARTUP === 'true';

console.log(
  `Delay startup: ${delayStartup}, fail liveness: ${failLiveness}, fail readiness: ${failReadiness}`
);

app.use('/', rootRouter);
app.use('/api', apiRouter);
app.use('/', healthRouter);

// With DELAY_STARTUP, wait a minute before listening, like an app loading a large cache.
const startupDelayMs = delayStartup ? 60_000 : 0;
if (delayStartup) {
  console.log('Starting in 60 seconds');
}

let server;
setTimeout(() => {
  server = app.listen(port, () => {
    console.log(`color-api listening on port ${port} (color: ${getColor()})`);
  });
}, startupDelayMs);

// As PID 1, Node ignores stop signals it doesn't handle.
// SIGTERM: Kubernetes and `docker stop`. SIGINT: Ctrl+C.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down`);
    if (!server) {
      process.exit(0); // still in the startup delay: nothing to close
    }
    server.close(() => process.exit(0));
  });
}
