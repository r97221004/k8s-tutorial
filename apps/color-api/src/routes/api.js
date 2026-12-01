const express = require('express');
const { getHostname } = require('../utils');
const { saveColor, getColor, getColors, findColor, deleteColor } = require('../db/color');

const apiRouter = express.Router();

// A color name, like red or rebeccapurple, or a hex code, like #f80 or #ff8800.
// Anything else is refused: a stored value ends up in the HTML of GET /.
const isValidColor = (value) =>
  typeof value === 'string' && /^([a-z]{1,30}|#[0-9a-f]{3}|#[0-9a-f]{6})$/i.test(value);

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

// Every stored color.
apiRouter.get('/color', async (req, res, next) => {
  try {
    res.json(await getColors());
  } catch (error) {
    next(error);
  }
});

// One stored color, or 404.
apiRouter.get('/color/:key', async (req, res, next) => {
  try {
    const { key } = req.params;
    const value = await findColor({ key });

    if (!value) {
      return res.status(404).json({ error: `No color stored under '${key}'` });
    }
    res.json({ key, value });
  } catch (error) {
    next(error);
  }
});

// Save a color: body { "value": "red" }. 201 if it's new, 200 if it replaced one.
apiRouter.post('/color/:key', async (req, res, next) => {
  try {
    const { key } = req.params;
    const value = req.body?.value;

    if (!isValidColor(value)) {
      return res
        .status(400)
        .json({ error: 'Body must be JSON like { "value": "red" }: a color name or a hex code' });
    }

    const created = await saveColor({ key, value });
    res.status(created ? 201 : 200).json({ key, value });
  } catch (error) {
    next(error);
  }
});

// Delete a color: 204 if it was there, 404 if not.
apiRouter.delete('/color/:key', async (req, res, next) => {
  try {
    const { key } = req.params;
    const deleted = await deleteColor({ key });

    if (!deleted) {
      return res.status(404).json({ error: `No color stored under '${key}'` });
    }
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

module.exports = {
  apiRouter,
};
