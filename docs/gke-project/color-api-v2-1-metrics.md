# Color API v2.1.0-dev: Exposing Prometheus Metrics

> Add Prometheus metrics to color-api.

---

As [GKE Project Overview](project-overview.md) planned it, dev and prod won't run the same color-api: prod keeps `2.0.0`, and dev gets a newer version, `2.1.0-dev`, to try first. This chapter builds that version. What's new is one endpoint, `/metrics`: how many requests color-api has answered, which ones, with what status, and how long they took, in the format **Prometheus**, the usual monitoring system for Kubernetes, reads. In this chapter, you'll add the metrics with a small Express middleware, keep their labels from growing without limit, try it on your laptop, and push the image.

## Before you start

You need what [Routes for Business Logic](../project/color-api-v2-routes.md#before-you-start) needed: **Docker Desktop** running, logged in to Docker Hub, and this repository. Nothing here touches the cluster. Commands run from the repository's root.

## 1. Metrics, and Prometheus

A metric is a number with a name, and labels, that changes over time. Prometheus collects them by **scraping**: every so often, it sends `GET /metrics` to each app, and stores what comes back. The app only has to keep the numbers, and serve them as text:

```text
http_request_duration_seconds_count{status_code="200",method="GET",path="/api/color/#key"} 2
```

Two requests so far, `GET`, to a color's key, answered with `200`. The part in braces is the **labels**; each combination of label values is a **series** of its own, which Prometheus stores separately.

This chapter only exposes the metrics. Nothing scrapes them yet; you'll read them with `curl`.

## 2. The packages

Two npm packages:

- **[`prom-client`](https://www.npmjs.com/package/prom-client)**, the Prometheus client for Node.js: it keeps metrics, and writes them in Prometheus' text format.
- **[`express-prom-bundle`](https://www.npmjs.com/package/express-prom-bundle)**, an Express middleware built on it: it times every request, and serves `/metrics`.

They were added with `npm install`, which recorded them in [`package.json`](../../apps/color-api/package.json) and `package-lock.json`:

```json
  "dependencies": {
    "express": "^4.21.2",
    "express-prom-bundle": "^8.0.0",
    "mongoose": "^9.12.1",
    "prom-client": "^15.1.3"
  }
```

As with Mongoose in [Persisting Data in MongoDB](../project/color-api-v2-persisting-data.md#1-mongoose), the repository already has both files updated, so there's nothing to run, and no need for Node.js on your laptop. The Dockerfile's `npm ci` installs exactly what `package-lock.json` lists.

The versions are pinned to these majors on purpose. `express-prom-bundle` `9.0.0`, released in November 2026, switched to `@prometheus-io/client`, the new name of `prom-client`, which npm now marks deprecated in favor of it. That's the direction things are going, but a version a few weeks old is a lot to build a lesson on. `8.x` with `prom-client` `15` is the pair most examples use, and it works the same. Moving to `9` later is a dependency update, not a rewrite.

## 3. The middleware

[`src/metrics.js`](../../apps/color-api/src/metrics.js), a new file:

```javascript
const promBundle = require('express-prom-bundle');

// The paths color-api answers. Each becomes a value of the `path` label.
const knownPaths = new Set(['/', '/api', '/api/color', '/ready', '/health']);

// Every distinct label value is a new series that Prometheus stores.
// Color keys are made up by whoever calls the API, and scanners on a public IP
// try thousands of paths, so neither may become a label value of its own.
const labelPath = (req) => {
  // The path without the query string, and without one trailing slash, as Express routes it.
  // Plain string handling: parsing it as a URL throws on paths like `//`, and would crash the app.
  let path = req.originalUrl.split('?')[0];
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  if (knownPaths.has(path)) {
    return path;
  }
  if (/^\/api\/color\/[^/]+$/.test(path)) {
    return '/api/color/#key';
  }
  return '#other';
};

// Counts and durations of every request, served at GET /metrics.
const metricsMiddleware = promBundle({
  includeMethod: true, // GET, POST, ...
  includeStatusCode: true, // 200, 404, ...
  includePath: true, // which route, as labelPath names it
  includeUp: true, // up = 1, while the app runs
  normalizePath: labelPath,
});

module.exports = { metricsMiddleware };
```

`promBundle` makes the middleware. Its four `include` options choose the labels, and one extra metric:

- **`includeMethod`** and **`includeStatusCode`** add `method` and `status_code`: how many `POST`s, how many `404`s.
- **`includePath`** adds `path`: which route. Useful, and the one that needs care, below.
- **`includeUp`** adds `up`, a metric that's `1` whenever `/metrics` answers. Prometheus also records on its own whether a scrape worked.

### Keeping `path` bounded

By default, `path` is the request's path, with only number-like parts, such as IDs, replaced. For color-api, that's a problem twice over:

- **Color keys.** `/api/color/primary`, `/api/color/accent`: every key anyone stores would be its own `path`, and its own series. [The routes](../project/color-api-v2-routes.md#4-the-routes) accept any key, from anyone.
- **Scanners.** color-api now has a public IP, from [the last chapter](loadbalancer-service.md#6-open-to-everyone). Bots will try `/wp-login.php`, `/.env`, and thousands more. Each would be a `path`, too.

Every series costs memory, in color-api, which keeps them all until it restarts, and in Prometheus, which stores each one. Labels whose values come from outside, without limit, are called **high cardinality**, and they're the classic way to overload a Prometheus.

So `labelPath` names the paths itself: the five that color-api answers, as they are, `/api/color/#key` for any single key, and `#other` for everything else. However many keys, however many scanners, `path` has seven values at most. `normalizePath` accepts a function for that.

Two details in it:

- **One trailing slash is dropped**, because Express answers `/api/` as it does `/api`. Without that, `/api/` would be counted as `#other`, though it got a real answer.
- **The path is cut at `?` as plain text, not parsed as a URL.** The middleware calls `labelPath` after each response is sent, outside any route, where nothing catches an error. `new URL()` throws on paths like `//`, and a single request for one would crash color-api. Anything a stranger sends ends up here, so this code must not be able to fail.

### Using it

In [`src/index.js`](../../apps/color-api/src/index.js), import it, and use it first:

```javascript
const { metricsMiddleware } = require('./metrics');
...
// First, so it measures every request, whichever router answers it.
app.use(metricsMiddleware);
app.use(express.json()); // parse JSON request bodies into req.body

app.use('/', rootRouter);
app.use('/api', apiRouter);
app.use('/', healthRouter);
```

Express runs middleware in the order it's added. First in line, the metrics middleware starts a timer for every request, and stops it when the response is sent, whichever router answered, or none did. It also answers `GET /metrics` itself, before any router sees it.

## 4. Try it

The same setup as [Routes for Business Logic](../project/color-api-v2-routes.md#5-try-it): a throwaway MongoDB, and color-api beside it.

```bash
docker build -t color-api:metrics apps/color-api
docker network create capi-net
docker run -d --rm --name capi-mongo --network capi-net mongo:8.0.0
sleep 5
docker run -d --rm --name capi --network capi-net -p 8080:8080 \
  -e DB_URL=mongodb://capi-mongo:27017/colordb color-api:metrics
sleep 2
```

Send a few requests, including two keys and a path that doesn't exist:

```bash
curl -s http://localhost:8080/health > /dev/null
curl -s http://localhost:8080/ready > /dev/null
curl -s http://localhost:8080/api/color/primary > /dev/null
curl -s http://localhost:8080/api/color/accent > /dev/null
curl -s http://localhost:8080/wp-login.php > /dev/null
```

Then ask for the metrics. The whole output is long, histogram buckets for every series; the counts are enough:

```bash
curl -s http://localhost:8080/metrics | grep -E '^(http_request_duration_seconds_count|up)'
```

```text
http_request_duration_seconds_count{status_code="200",method="GET",path="/health"} 1
http_request_duration_seconds_count{status_code="200",method="GET",path="/ready"} 1
http_request_duration_seconds_count{status_code="404",method="GET",path="/api/color/#key"} 2
http_request_duration_seconds_count{status_code="404",method="GET",path="#other"} 1
up 1
```

- `primary` and `accent` share one series, `/api/color/#key`, both `404`: nothing is stored in this fresh database.
- `/wp-login.php` is `#other`, not a path of its own.
- `up 1`: the app is running.

The `_count` lines are one part of a **histogram**: with them come `_sum`, the total time, and `_bucket` lines, how many requests took under 3 ms, under 30 ms, and so on. From those, Prometheus works out request rates and response times.

Clean up:

```bash
docker stop capi capi-mongo
docker network rm capi-net
```

## 5. Version and push

Exposing metrics adds something, and breaks nothing: every route answers as before. In [semantic versioning](../project/deploying-color-api-v2.md#1-push-200), that's a **minor** version: `2.0.0` to `2.1.0`. And it isn't released yet, so it gets a **pre-release** suffix, `-dev`: `2.1.0-dev` sorts before `2.1.0`, and says this is for dev, not prod.

Build it under that tag, and push. On an Apple Silicon Mac, add `--platform linux/amd64`, as for `2.0.0`: GKE's nodes are `amd64`.

```bash
docker build -t <YOUR_DOCKERHUB_USER>/color-api:2.1.0-dev apps/color-api
docker push <YOUR_DOCKERHUB_USER>/color-api:2.1.0-dev
docker rmi color-api:metrics
```

The image is on Docker Hub, next to `2.0.0`. Nothing runs it yet: dev still runs `2.0.0`. [Deploying the Prod Overlay and Customizing the Dev Color API Image](prod-overlay-dev-image.md) switches dev to it, with a patch from [Customizing Database Deployments](customizing-database-deployments.md#2-dev-the-new-color-api-image).

### `/metrics` is public, too

Once dev runs `2.1.0-dev`, `/metrics` is reachable through the same load balancer as everything else. The numbers aren't secret, but they tell a stranger what's being used, and how much. Prometheus normally scrapes from inside the cluster, so `/metrics` needn't be public at all; later chapters of this part narrow what traffic reaches color-api, and the address stays limited by `loadBalancerSourceRanges` if you added it.

## Best practices

- **Expose metrics at `/metrics`**, in Prometheus' format, with a ready-made middleware rather than by hand.
- **Put the metrics middleware first**, so every request is measured.
- **Keep label values bounded.** Never use a value from a request, like a key or a raw path, as a label as it is.
- **Make code that handles every request unable to throw**, the metrics' included: there, one bad request can crash the app.
- **Bump the minor version for additions**, and mark builds that aren't released with a pre-release suffix like `-dev`.
- **Pin the dependencies you teach with**, and update them on purpose, not because a new major appeared.

---

[← Creating a LoadBalancer Service for External Access](loadbalancer-service.md) · [↑ Contents](../../README.md) · [Customizing Database Deployments →](customizing-database-deployments.md)
