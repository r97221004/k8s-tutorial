const express = require('express');
const { getHostname } = require('../utils');
const { getColor } = require('../db/color');

const apiRouter = express.Router();

// Mounted at /api, so '/' here is /api.
// JSON by default; ?format=text for one plain line, handy for scripts and logs.
// ?colorKey=primary answers with the color stored as 'primary', if there is one.
apiRouter.get('/', async (req, res, next) => {
  try {
    const { format, colorKey } = req.query;
    const color = await getColor({ key: colorKey });
    const hostname = getHostname();

    if (format === 'text') {
      return res.type('text/plain').send(`COLOR: ${color}, HOSTNAME: ${hostname}\n`);
    }
    res.json({ color, hostname });
  } catch (error) {
    next(error); // Express 4 doesn't catch a rejected promise on its own
  }
});

module.exports = {
  apiRouter,
};
