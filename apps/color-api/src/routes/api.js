const express = require('express');
const { getColor, getHostname } = require('../utils');

const apiRouter = express.Router();

// Mounted at /api, so '/' here is /api.
// JSON by default; ?format=text for one plain line, handy for scripts and logs.
apiRouter.get('/', (req, res) => {
  const color = getColor();
  const hostname = getHostname();
  if (req.query.format === 'text') {
    return res.type('text/plain').send(`COLOR: ${color}, HOSTNAME: ${hostname}\n`);
  }
  res.json({ color, hostname });
});

module.exports = {
  apiRouter,
};
