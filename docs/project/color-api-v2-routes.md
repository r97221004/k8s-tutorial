# Color API v2.0: Routes for Business Logic

> Add the routes that use the database.

---

color-api can now [connect to MongoDB](color-api-v2-database-connection.md), and read a stored color for `?colorKey`. But nothing can store one, except `mongosh`. This chapter adds the four routes from [the plan](project-overview.md#3-the-api), under `/api/color`, and with them, the first way for anyone outside to write to color-api. That last part needs some care.

## Before you start

You need what [Database Connection Logic](color-api-v2-database-connection.md#before-you-start) needed: **Docker Desktop** running on your laptop, and this repository. Section 5 tests against a throwaway MongoDB on your laptop again. Nothing is pushed yet: that's the next chapter.

## 1. The four routes

From the plan:

| Method and path | What it does | Answers |
|---|---|---|
| `GET /api/color` | Returns all stored colors | `200`, a list |
| `GET /api/color/:key` | Returns the color stored under `key` | `200`, or `404` if there isn't one |
| `POST /api/color/:key` | Saves a color under `key`, from a JSON body like `{ "value": "red" }` | `201` if it's new, `200` if it replaced one, `400` if the body isn't a color |
| `DELETE /api/color/:key` | Deletes the color stored under `key` | `204`, or `404` if there wasn't one |

One thing about `POST`: by the usual REST conventions, "store this under exactly this name, replacing whatever is there" is `PUT`'s job. `PUT /api/color/primary` with the same body, sent twice, leaves the same result, which is what `PUT` promises; `POST` is more often for "create something new, and you pick where", like `POST /api/color` with the key in the body. This project keeps `POST`, as the plan says, but when you design an API of your own, `PUT` is what most clients will expect for this.

They all go into `apiRouter` in [`src/routes/api.js`](../../apps/color-api/src/routes/api.js), beside `GET /`. It's mounted at `/api`, so, as in [Refactoring the Code](color-api-v2-refactoring.md#3-three-routers), the paths in the router are just `/color` and `/color/:key`.

## 2. Two more database functions

The routes need two things [`src/db/color.js`](../../apps/color-api/src/db/color.js) couldn't do yet: tell "nothing stored" apart from a color, and delete. Three changes:

```js
// Save a color under a key: update it if the key exists, create it if not.
// Returns true if it created a new one, false if it updated one.
const saveColor = async ({ key, value }) => {
  let color = await Color.findOne({ key });
  const created = !color;
  // ...as before...
  await color.save();
  return created;
};

// Every stored color, as plain { key, value } objects, sorted by key.
const getColors = async () => {
  const colors = await Color.find().sort({ key: 1 });
  return colors.map(({ key, value }) => ({ key, value }));
};

// The color stored under key, or null if there isn't one.
const findColor = async ({ key }) => {
  // Only a plain string: ?colorKey[$ne]=x would otherwise arrive as { $ne: 'x' }, a query operator.
  if (typeof key !== 'string' || !key) {
    return null;
  }

  const color = await Color.findOne({ key });
  return color ? color.value : null;
};

// The color stored under key, if there's a key and a color under it.
// Otherwise, the configured color, as before: the file, then COLOR, then blue.
const getColor = async ({ key }) => {
  const color = await findColor({ key });
  return color || utils.getColor();
};

// Delete the color stored under key. Returns true if there was one to delete.
const deleteColor = async ({ key }) => {
  const result = await Color.deleteOne({ key });
  return result.deletedCount === 1;
};
```

- **`saveColor` says whether it created**, so `POST` can answer `201 Created` or `200 OK`.
- **`getColors` returns plain objects**, just `key` and `value`. A Mongoose document also carries MongoDB's `_id` and Mongoose's version field `__v`, which are nobody's business outside `src/db`.
- **`findColor` is the old `getColor` without the fallback.** `GET /api/color/:key` has to say `404` when nothing is stored, not quietly answer with `COLOR`. `getColor` is now `findColor` plus the fallback, and behaves exactly as before.
- **`deleteColor`** uses `deleteOne`, and MongoDB's count of what it deleted, `0` or `1`, tells it whether the key was there.

## 3. Reading JSON bodies

`POST` sends its color in the request body, as JSON. Express doesn't read bodies unless told to, so [`src/index.js`](../../apps/color-api/src/index.js) gets one line, before the routers:

```js
app.use(express.json()); // parse JSON request bodies into req.body
```

`express.json()` is **middleware**: it runs before the routes, and for a request with `Content-Type: application/json`, parses the body into `req.body`. A body that isn't valid JSON gets `400` from Express before any route sees it. Without the header, the body is left alone, and `req.body` stays empty.

## 4. The routes

The two reads:

```js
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
```

`:key` in the path is a **route parameter**: whatever is in that place in the URL arrives as `req.params.key`, always a string. Every handler keeps the `try`, `catch`, and `next(error)` from [Persisting Data in MongoDB](color-api-v2-persisting-data.md#4-the-routes-ask-for-a-key), so a database error is one `500`, not a crashed app.

The delete:

```js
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
```

`204 No Content` means "done, nothing to send back".

And the write, which is where the care goes:

```js
// A color name, like red or rebeccapurple, or a hex code, like #f80 or #ff8800.
// Anything else is refused: a stored value ends up in the HTML of GET /.
const isValidColor = (value) =>
  typeof value === 'string' && /^([a-z]{1,30}|#[0-9a-f]{3}|#[0-9a-f]{6})$/i.test(value);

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
```

Why check the value so strictly? Follow it. A stored color goes into the page `GET /` serves, inside an HTML attribute:

```js
`<h1 style="color:${color};">Hello from color-api!</h1>`
```

Until now, only whoever deployed color-api could set the color, through `COLOR` or a ConfigMap. With `POST`, anyone who can reach the API can. Store `red;"><script>…</script>` as a color, and every browser that opens `/?colorKey=…` runs that script: **stored cross-site scripting (XSS)**. So the route only accepts what a color looks like: letters, like `red` or `rebeccapurple`, or a `#` and 3 or 6 hex digits. Nothing with a quote, a `<`, or a `;` gets through.

`typeof value === 'string'` matters on its own, too. JSON can carry objects, so a body like `{ "value": { "$gt": "" } }` would otherwise hand an object to Mongoose, the same trap as `?colorKey[$ne]` in [Persisting Data in MongoDB](color-api-v2-persisting-data.md#3-three-functions).

The check is on what comes **in**, which is the simplest place for color-api. A bigger app would also escape what goes **out**, with a template engine that escapes by default, so that no stored value can ever become HTML, whatever got in.

What the check doesn't decide is **who** may write. color-api has no login: anyone who can reach these routes can add, replace, and delete colors, and add as many keys as they like. That's fine for a lab, and nothing else. A real app would require authentication for writes, or at least not expose the write routes outside the cluster. Which Service color-api gets, and so who can reach it, is part of deploying it.

## 5. Try it

The same setup as [Database Connection Logic](color-api-v2-database-connection.md#4-try-it): a throwaway MongoDB, and color-api beside it on a Docker network:

```bash
docker build -t color-api:routes apps/color-api
docker network create capi-net
docker run -d --rm --name capi-mongo --network capi-net mongo:8.0.0
sleep 5
docker run -d --rm --name capi --network capi-net -p 8080:8080 -e COLOR=green \
  -e DB_URL=mongodb://capi-mongo:27017/colordb color-api:routes
sleep 2
```

Each `curl` below adds `-w ' [%{http_code}]\n'`, to print the status code after the body. Start empty:

```bash
curl -s -w ' [%{http_code}]\n' http://localhost:8080/api/color
curl -s -w ' [%{http_code}]\n' http://localhost:8080/api/color/primary
```

```text
[] [200]
{"error":"No color stored under 'primary'"} [404]
```

Save a color, then save over it:

```bash
curl -s -w ' [%{http_code}]\n' -X POST -H 'Content-Type: application/json' \
  -d '{"value": "red"}' http://localhost:8080/api/color/primary
curl -s -w ' [%{http_code}]\n' -X POST -H 'Content-Type: application/json' \
  -d '{"value": "#ff8800"}' http://localhost:8080/api/color/primary
curl -s -w ' [%{http_code}]\n' -X POST -H 'Content-Type: application/json' \
  -d '{"value": "blue"}' http://localhost:8080/api/color/secondary
```

```text
{"key":"primary","value":"red"} [201]
{"key":"primary","value":"#ff8800"} [200]
{"key":"secondary","value":"blue"} [201]
```

`201` the first time, `200` when it replaced `red`. Read them back, every way:

```bash
curl -s -w ' [%{http_code}]\n' http://localhost:8080/api/color
curl -s -w ' [%{http_code}]\n' http://localhost:8080/api/color/primary
curl -s "http://localhost:8080/api?format=text&colorKey=primary"
curl -s "http://localhost:8080/?colorKey=secondary"; echo
```

```text
[{"key":"primary","value":"#ff8800"},{"key":"secondary","value":"blue"}] [200]
{"key":"primary","value":"#ff8800"} [200]
COLOR: #ff8800, HOSTNAME: 9d2e4b7a1c3f
<h1 style="color:blue;">Hello from color-api!</h1><p>Served by <code>9d2e4b7a1c3f</code></p>
```

Open `http://localhost:8080/?colorKey=secondary` in a browser, and the heading is blue, where `COLOR` says green. Now what should fail:

```bash
curl -s -w ' [%{http_code}]\n' -X POST -H 'Content-Type: application/json' \
  -d '{"value": "red;\"><script>alert(1)</script>"}' http://localhost:8080/api/color/evil
curl -s -w ' [%{http_code}]\n' -X POST -H 'Content-Type: application/json' \
  -d '{"value": {"$gt": ""}}' http://localhost:8080/api/color/evil
curl -s -w ' [%{http_code}]\n' -X POST -d 'value=red' http://localhost:8080/api/color/evil
```

```text
{"error":"Body must be JSON like { \"value\": \"red\" }: a color name or a hex code"} [400]
{"error":"Body must be JSON like { \"value\": \"red\" }: a color name or a hex code"} [400]
{"error":"Body must be JSON like { \"value\": \"red\" }: a color name or a hex code"} [400]
```

The script, the object, and a form body without the JSON header: all `400`, and nothing stored. Last, delete:

```bash
curl -s -w ' [%{http_code}]\n' -X DELETE http://localhost:8080/api/color/primary
curl -s -w ' [%{http_code}]\n' -X DELETE http://localhost:8080/api/color/primary
curl -s "http://localhost:8080/api?format=text&colorKey=primary"
```

```text
 [204]
{"error":"No color stored under 'primary'"} [404]
COLOR: green, HOSTNAME: 9d2e4b7a1c3f
```

`204` with no body, then `404`, since it's gone. And `colorKey=primary` falls back to `COLOR` again.

## Clean up

```bash
docker stop capi capi-mongo
docker network rm capi-net
docker rmi color-api:routes
docker ps --filter name=capi      # check: nothing left
```

## Best practices

- **Answer with the status code that says what happened**: `201` for created, `204` for deleted with nothing to return, `404` for not there, `400` for a bad request.
- **Validate everything that comes in**, by type and by shape, before it reaches the database. Accept what you expect, not "everything except what looks bad".
- **Decide who may write**, not only what may be written. Without authentication, a write route is open to everyone who can reach it.
- **Think about where stored data ends up.** A value that's harmless in the database can be a script in a web page.
- **Return plain objects from the database layer**, not the database's own documents, so its internal fields stay inside.
- **Keep reads that can be empty separate from reads with a fallback**, so an API can say `404` when it means it.

---

[← Color API v2.0: Database Connection Logic](color-api-v2-database-connection.md) · [↑ Contents](../../README.md) · [Deploying the New Color API Version →](deploying-color-api-v2.md)
