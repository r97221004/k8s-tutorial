# Color API v2.0: Persisting Data in MongoDB

> Store color-api's data in MongoDB.

---

[Refactoring the Code](color-api-v2-refactoring.md) split color-api into small files, and changed nothing else. Now the first real change: color-api learns what a stored color looks like, and gets the functions to save and read them. `GET /` and `GET /api` use them for the `colorKey` query parameter from [the plan](project-overview.md#3-the-api).

What this chapter doesn't do is connect to MongoDB. That's [Database Connection Logic](color-api-v2-database-connection.md). So at the end, the new code is in place, and section 5 shows what it does without a database to talk to.

## Before you start

You need what [Refactoring the Code](color-api-v2-refactoring.md#before-you-start) needed: **Docker Desktop** running on your laptop, and this repository. Everything in this chapter runs on your laptop. Nothing is pushed yet.

## 1. Mongoose

color-api talks to MongoDB through **[Mongoose](https://mongoosejs.com/)**, a Node library on top of MongoDB's own driver. The driver alone would store any JavaScript object you hand it. Mongoose adds a **schema**: you say once what a document looks like, and it checks every document against it before saving.

It's a new dependency, added with `npm install`, which recorded it in [`package.json`](../../apps/color-api/package.json) and `package-lock.json`:

```json
  "dependencies": {
    "express": "^4.21.2",
    "mongoose": "^9.12.1"
  }
```

The repository already has both files updated, so there's nothing to run. The `Dockerfile` doesn't change: its `npm ci` installs whatever `package-lock.json` lists, Mongoose included.

## 2. What a color looks like

The database code gets a folder of its own, `src/db`, beside `src/routes`. [`src/db/color.js`](../../apps/color-api/src/db/color.js) starts with the schema:

```js
const mongoose = require('mongoose');
const utils = require('../utils');

// What one stored color looks like: a key you choose, like 'primary', and a color, like 'red'.
const colorSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: String, required: true },
});

// The model: the schema, bound to the 'colors' collection.
const Color = mongoose.model('Color', colorSchema);
```

Two fields, both strings, both required:

- **`key`** is the name you store a color under, the `:key` in `/api/color/:key`. `unique: true` makes Mongoose create a **unique index** on it, so MongoDB itself refuses a second document with the same key.
- **`value`** is the color: `red`, `#ff8800`, whatever a browser understands.

`mongoose.model('Color', colorSchema)` turns the schema into a **model**, the thing you query and save through. Mongoose names the collection after it, lower-case and plural: `colors`, in whatever database color-api connects to. It'll be `colordb`, the one [`mongo-init.js`](headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user) gave `colordb_user` access to. Like the database, the collection doesn't need creating: it appears with the first color saved.

## 3. Three functions

The rest of the file is what the routes will call. Nothing outside `src/db` touches `Color` directly:

```js
// Save a color under a key: update it if the key exists, create it if not.
const saveColor = async ({ key, value }) => {
  let color = await Color.findOne({ key });

  if (color) {
    color.value = value;
  } else {
    color = new Color({ key, value });
  }

  await color.save();
};

// Every stored color.
const getColors = async () => Color.find();

// The color stored under key, if there's a key and a color under it.
// Otherwise, the configured color, as before: the file, then COLOR, then blue.
const getColor = async ({ key }) => {
  // Only a plain string: ?colorKey[$ne]=x would otherwise arrive as { $ne: 'x' }, a query operator.
  if (typeof key === 'string' && key) {
    const color = await Color.findOne({ key });

    if (color) {
      return color.value;
    }
  }

  return utils.getColor();
};

module.exports = {
  saveColor,
  getColor,
  getColors,
};
```

- **`saveColor`** looks the key up first. If it's there, it changes the value; if not, it makes a new document. Either way, `save()` checks it against the schema and writes it. That's the "creates it if it's new, updates it if it exists" of `POST /api/color/:key` in the plan. The look-up and the save are two steps, though: if two requests save the same new key at the same moment, both find nothing, both create, and the unique index refuses the second with a duplicate-key error. For color-api, that's a rare failed request, never a duplicate. Where it matters, `Color.findOneAndUpdate({ key }, { value }, { upsert: true })` does both in one step, inside MongoDB.
- **`getColors`** returns every stored color: `find()` with no filter.
- **`getColor`** is the one the existing routes use. Given a key with a color stored under it, it returns that color. In every other case, it returns `utils.getColor()`, the configured color from [Color API v1.4](../configmaps-secrets/color-api-color-from-config.md#1-where-the-color-comes-from): the file at `COLOR_CONFIG_PATH`, then `COLOR`, then blue. So the ConfigMaps from Part 11 still set the color; a stored one only wins when it's asked for.

Three things about `getColor` matter more than they look:

- **Without a key, it doesn't ask the database at all.** It goes straight to the configured color. A plain `GET /api`, which is what every probe, Service test, and earlier chapter sends, works the same with or without MongoDB.
- **Only a string counts as a key.** Express 4 reads query strings with the `qs` library, which turns `?colorKey[$ne]=x` into an object, `{ $ne: 'x' }`. Passed on as it is, that becomes `findOne({ key: { $ne: 'x' } })`: "any color whose key isn't `x`", a query the caller wrote, not you. That's **NoSQL injection**, the MongoDB cousin of SQL injection. Here it would only leak a color, but the habit matters: check that what comes from a request is the type you expect before it reaches a query. Mongoose can also do it for every query, with `mongoose.set('sanitizeFilter', true)`.
- **All three are `async`.** A database answers over the network, and `await` waits for it without blocking anything else. The price is that `getColor` now returns a promise, not a color, so everything that calls it has to `await` it too.

## 4. The routes ask for a key

[`src/routes/api.js`](../../apps/color-api/src/routes/api.js) now reads `colorKey`, and waits for the color:

```js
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
```

[`src/routes/root.js`](../../apps/color-api/src/routes/root.js) gets the same three changes for the HTML page:

- **`getColor` comes from `../db/color` now**, not `../utils`. `utils.js` itself is unchanged; the database's `getColor` calls it for the fallback.
- **The handler is `async`, and `await`s the color.** Without the `await`, `color` would be a promise, and the page would say `color: [object Promise]`.
- **`try`, `catch`, and `next(error)`.** If the database fails, `getColor` throws. Express 4 doesn't notice an error thrown inside an `async` handler: the request would hang, and Node would treat it as an unhandled rejection, which stops the whole process. `next(error)` hands the error to Express instead, which answers that one request with `500` and keeps serving the rest.

`/ready` and `/health` don't change. They don't touch the database.

## 5. Try it without a database

Build it, as in [Refactoring the Code](color-api-v2-refactoring.md#5-check-that-nothing-changed), under a local name:

```bash
docker build -t color-api:persist apps/color-api
docker run -d --rm --name capi -p 8080:8080 -e COLOR=green color-api:persist
sleep 2
curl "http://localhost:8080/api?format=text"
```

```text
COLOR: green, HOSTNAME: 3f2a9c1b7d4e
```

No key, so no database: `COLOR`, as always. Now ask for a key:

```bash
curl -s -o /dev/null -w '%{http_code} after %{time_total}s\n' "http://localhost:8080/api?colorKey=primary"
docker logs capi 2>&1 | grep MongooseError
```

```text
500 after 10.012s
MongooseError: Operation `colors.findOne()` buffering timed out after 10000ms
```

Ten seconds, then `500`. Mongoose doesn't fail a query just because it isn't connected yet: it **buffers** it, expecting a connection soon, and gives up after 10 seconds. Nothing ever connects, because nothing calls `connect` yet. And the app is still up:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/health
docker rm -f capi
```

```text
200
```

That's the `try` and `next(error)` at work: one failed request, not a crashed app. Express's default `500` page shows the error and its stack trace, which is handy here, and something to turn off with `NODE_ENV=production` before strangers can reach it.

## Clean up

```bash
docker ps --filter name=capi      # check: nothing left
docker rmi color-api:persist
```

## Best practices

- **Describe your documents with a schema**, even in a database that doesn't require one. It catches a missing or misspelled field before it's stored.
- **Check the type of anything from a request before it goes into a query.** An object where you expected a string is how NoSQL injection gets in.
- **Make the field you look things up by unique**, with an index, so the database itself refuses duplicates.
- **Keep database code in one place**, behind a few functions, so routes never touch the model directly.
- **Fall back to the configured value** when nothing is stored, so the app works the same for requests that don't use the database.
- **Catch errors in `async` handlers on Express 4**, and pass them to `next`. An uncaught one can take the whole process down.

---

[← Color API v2.0: Refactoring the Code](color-api-v2-refactoring.md) · [↑ Contents](../../README.md) · [Color API v2.0: Database Connection Logic →](color-api-v2-database-connection.md)
