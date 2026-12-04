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
