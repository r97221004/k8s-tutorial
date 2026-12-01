const express = require('express');

// Switches that make the app misbehave on purpose, for the health-probe chapters.
const failLiveness = process.env.FAIL_LIVENESS === 'true';
// A coin flip when the container starts: with FAIL_READINESS, about half never become ready.
const failReadiness = process.env.FAIL_READINESS === 'true' ? Math.random() < 0.5 : false;

const healthRouter = express.Router();

// For the readiness probe: can this container take traffic right now?
healthRouter.get('/ready', (req, res) => {
  if (failReadiness) {
    return res.sendStatus(503);
  }
  res.send('ok');
});

// For the liveness probe: is this container still working?
healthRouter.get('/health', (req, res) => {
  if (failLiveness) {
    return res.sendStatus(503);
  }
  res.send('ok');
});

module.exports = {
  healthRouter,
  failLiveness,
  failReadiness,
};
