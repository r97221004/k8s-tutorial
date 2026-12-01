const express = require('express');
const { getHostname } = require('../utils');
const { getColor } = require('../db/color');

const rootRouter = express.Router();

rootRouter.get('/', async (req, res, next) => {
  try {
    const { colorKey } = req.query;
    const color = await getColor({ key: colorKey });

    res.send(
      `<h1 style="color:${color};">Hello from color-api!</h1>` +
        `<p>Served by <code>${getHostname()}</code></p>`
    );
  } catch (error) {
    next(error); // Express 4 doesn't catch a rejected promise on its own
  }
});

module.exports = {
  rootRouter,
};
