# Color API v2.0: Refactoring the Code

> Restructure color-api's code, ready for a database.

---

MongoDB is running, checked, and back to one Pod. Now the app's half of the project. color-api `2.0.0` will connect to the database, describe what it stores, and serve the four new routes from [the plan](project-overview.md#3-the-api). That's a lot more code, and today all of color-api is one file, [`src/index.js`](../../apps/color-api/src/index.js): routes, settings, the color logic, and the server, side by side.

So before adding anything, this chapter **refactors**: it splits that file into smaller ones, each with one job, and changes nothing about what the app does. Same endpoints, same responses, same log lines. Section 5 checks exactly that.

## Before you start

You need what [Color API v1.4](../configmaps-secrets/color-api-color-from-config.md#before-you-start) needed: **Docker Desktop** running on your laptop, and this repository. Everything in this chapter runs on your laptop, not the node. Nothing is pushed: there's no new version until the database code is in.

## 1. The new layout

```text
apps/color-api/
├── Dockerfile
├── package.json
└── src/
    ├── index.js          # creates the app, mounts the routes, starts the server
    ├── utils.js          # getColor() and getHostname()
    └── routes/
        ├── root.js       # GET /         the HTML page
        ├── api.js        # GET /api      JSON, or one line of text
        └── health.js     # GET /ready, GET /health, and their failure switches
```

Each route file holds one group of endpoints, as an Express **router**: a mini-app with routes of its own, which `index.js` attaches to the main app. `utils.js` holds what more than one router needs. The [`Dockerfile`](../../apps/color-api/Dockerfile) doesn't change: it already copies all of `src`, so the new files go into the image without a word.

## 2. `utils.js`: what the routes share

[`src/utils.js`](../../apps/color-api/src/utils.js):

```js
const fs = require('node:fs');
const os = require('node:os');

// The color: from the file at COLOR_CONFIG_PATH if it has one, else from COLOR, else blue.
// The file is read on every request, so a change to it shows up without a restart.
const getColor = () => {
  // ...exactly as in 1.4.0
};

// In a Pod, the Pod's name; in a plain container, the container's ID.
const getHostname = () => os.hostname();

module.exports = {
  getColor,
  getHostname,
};
```

`getColor()` moves here unchanged, from [Color API v1.4](../configmaps-secrets/color-api-color-from-config.md#1-where-the-color-comes-from): file first, then `COLOR`, then blue. `getHostname()` is new, and tiny. It wraps `os.hostname()`, so the routers ask `utils.js` for both things they show, and none of them has to know where either comes from.

`module.exports` is how a file in Node offers things to other files. Whatever is in it is what `require('./utils')` returns.

## 3. Three routers

[`src/routes/root.js`](../../apps/color-api/src/routes/root.js) is the HTML page:

```js
const express = require('express');
const { getColor, getHostname } = require('../utils');

const rootRouter = express.Router();

rootRouter.get('/', (req, res) => {
  const color = getColor();
  res.send(
    `<h1 style="color:${color};">Hello from color-api!</h1>` +
      `<p>Served by <code>${getHostname()}</code></p>`
  );
});

module.exports = {
  rootRouter,
};
```

The route is the one from `index.js`, word for word, except that `app.get` is now `rootRouter.get`. `express.Router()` makes the router; `require('../utils')` goes up one folder, from `routes/` to `src/`.

[`src/routes/api.js`](../../apps/color-api/src/routes/api.js) is the same move for `/api`:

```js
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
```

One thing changed: the path. It was `'/api'`, and it's now `'/'`. A router's paths are relative to wherever it's mounted, and `index.js` mounts this one at `/api`. That's what makes adding routes easy: the new ones from the plan live under `/api` too, and a router mounted there only needs paths relative to it.

[`src/routes/health.js`](../../apps/color-api/src/routes/health.js) takes the two probe endpoints, `/ready` and `/health`, from [Color API v1.3](../resources-probes/color-api-health-endpoints.md), together with the switches that break them:

```js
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
```

The switches live with the endpoints they affect. They're exported too, because `index.js` still prints them in the startup log line, as before.

## 4. `index.js`: just the wiring

What's left of [`src/index.js`](../../apps/color-api/src/index.js) is the app itself:

```js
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

// ...the startup delay, app.listen, and the SIGTERM handler, unchanged
```

The three `app.use` lines are the whole map of the app. `app.use(path, router)` mounts a router at a path: a request whose path starts there is handed to the router, with that part taken off. So `GET /api` reaches `apiRouter` as `GET /`, and `GET /ready` reaches `healthRouter` as `GET /ready`. Two routers mounted at `/` is fine: Express tries them in order, and a request goes to the first route that matches.

What stays in `index.js` is what belongs to the whole app: the port, `DELAY_STARTUP`, the server, and shutting it down on `SIGTERM`, as in [From Dockerfile to Pod](../pods/from-dockerfile-to-pod.md). The startup delay stays a `setTimeout` before `app.listen`, so the app is quietly not listening yet, which is what the [startup probe](../resources-probes/startup-probes.md) chapter relies on.

Earlier chapters showed `index.js` as it was then, in one piece. Those snippets are still what each version did; the code itself now lives in these files.

## 5. Check that nothing changed

A refactor is only a refactor if the behavior is the same, so check it. Build an image from the new code, on your laptop, under a local name, since it won't be pushed (on an Apple Silicon Mac, `--platform linux/amd64` isn't needed for an image you only run locally):

```bash
docker build -t color-api:refactor apps/color-api
docker run -d --rm --name capi -p 8080:8080 -e COLOR=green color-api:refactor
sleep 2      # give the app a moment to start listening
docker logs capi
```

```text
Delay startup: false, fail liveness: false, fail readiness: false
color-api listening on port 8080 (color: green)
```

The same two lines `1.4.0` logged. Now every endpoint:

```bash
for p in / /api "/api?format=text" /ready /health /nope; do
  printf '%-18s %s  ' "$p" "$(curl -s -o /tmp/capi-body -w '%{http_code}' "http://localhost:8080$p")"
  head -1 /tmp/capi-body | cut -c1-60
done
```

```text
/                  200  <h1 style="color:green;">Hello from color-api!</h1><p>Served
/api               200  {"color":"green","hostname":"3f2a9c1b7d4e"}
/api?format=text   200  COLOR: green, HOSTNAME: 3f2a9c1b7d4e
/ready             200  ok
/health            200  ok
/nope              404  <!DOCTYPE html>
```

`head -1 | cut -c1-60` keeps the first line of each response, cut to 60 characters, so one line per path.

Every path answers as `1.4.0` did: the HTML page, JSON by default, text with `?format=text`, `ok` from both probes, and a `404` for a path nobody defined. The switches still work too:

```bash
docker rm -f capi
docker run -d --rm --name capi -p 8080:8080 -e FAIL_LIVENESS=true color-api:refactor
sleep 2
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/health
docker rm -f capi
```

```text
503
```

Same code, in smaller pieces, doing the same thing. That's the point to be at before adding a database: if something breaks in the next chapters, it's the new code, not the move.

## Clean up

```bash
docker ps --filter name=capi      # check: nothing left
docker rmi color-api:refactor
rm -f /tmp/capi-body
```

Leave MongoDB running in the cluster; the next chapters connect to it.

## Best practices

- **Refactor before adding features, not at the same time.** A change that only moves code is easy to check; one that moves and changes it isn't.
- **Check that a refactor changed nothing**, endpoint by endpoint, before building on it.
- **Give each file one job**: one router per group of routes, shared helpers in their own file, and the entry point only wiring them together.
- **Mount routers at their prefix**, and keep their paths relative, so a group of routes can move without each path being rewritten.

---

[← Testing Scaling the StatefulSet](scaling-the-statefulset.md) · [↑ Contents](../../README.md) · [Color API v2.0: Persisting Data in MongoDB →](color-api-v2-persisting-data.md)
