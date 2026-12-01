# Color API v2.0: Database Connection Logic

> Connect color-api to the database.

---

[Persisting Data in MongoDB](color-api-v2-persisting-data.md) gave color-api a model and functions to save and read colors, and ended with every database query waiting 10 seconds and failing: nothing had connected. This chapter connects. It's a few lines in [`src/index.js`](../../apps/color-api/src/index.js), but they decide something bigger: what color-api does when the database isn't there.

## Before you start

You need what [Persisting Data in MongoDB](color-api-v2-persisting-data.md#before-you-start) needed: **Docker Desktop** running on your laptop, and this repository. Everything runs on your laptop; section 4 starts a throwaway MongoDB there to test against. Nothing is pushed yet.

## 1. Connect first, then listen

Until now, `index.js` started listening as soon as it could (after the optional [startup delay](../resources-probes/startup-probes.md)). Now it connects to MongoDB first:

```js
const mongoose = require('mongoose');
// ...

let server;

// Connect to MongoDB first, and only then start taking requests.
// Without a database, color-api can't do its job, so it exits, and Kubernetes restarts it.
const start = async () => {
  const dbUrl = process.env.DB_URL;
  if (!dbUrl) {
    console.error('DB_URL is not set');
    process.exit(1);
  }

  try {
    await mongoose.connect(dbUrl);
    console.log('Connected to MongoDB'); // never log DB_URL: it holds the password
  } catch (error) {
    console.error(`Could not connect to MongoDB: ${error.message}`);
    process.exit(1);
  }

  server = app.listen(port, () => {
    console.log(`color-api listening on port ${port} (color: ${getColor()})`);
  });
};

setTimeout(start, startupDelayMs);
```

`mongoose.connect` opens the connection that the model from the last chapter uses. There's one connection for the whole app, shared by every request; Mongoose keeps a pool of sockets behind it, and reconnects on its own if the database goes away for a while later.

The order is the point. **color-api doesn't listen until it's connected.** Until then, nothing answers on port 8080, not even `/health` or `/ready`. To Kubernetes, that looks exactly like an app still starting, which is the truth.

And if it can't connect, **it exits, with code `1`**. That's a choice. The alternative is to listen anyway and fail every request that needs the database. But an app that exits is something Kubernetes can see and act on: it restarts the container, and if it keeps failing, the Pod shows `CrashLoopBackOff`, with the reason in `kubectl logs --previous`, as in [Pod Lifecycle](../pods/pod-lifecycle.md). An app that runs but doesn't work shows `Running`, and hides the problem.

If MongoDB is only late, say, still starting, the restarts take care of it: one of them finds it up. That's why the order MongoDB and color-api are deployed in doesn't have to be exact.

How long does a failed connect take? If the address doesn't answer at all, Mongoose keeps trying for 30 seconds, its `serverSelectionTimeoutMS`, before giving up. A wrong password fails at once.

Losing the database **after** starting is different, and color-api doesn't exit for that. Mongoose notices, and keeps trying to reconnect in the background. Meanwhile, requests that need the database wait, much as in [the last chapter](color-api-v2-persisting-data.md#5-try-it-without-a-database), and fail with `500` after a timeout, somewhere between 10 and 30 seconds depending on whether Mongoose has noticed the database is gone yet; requests that don't, like a plain `GET /api`, carry on. `/health` and `/ready` don't touch the database either, so the Pod stays `Ready` and isn't restarted. When MongoDB is back, Mongoose reconnects, and everything works again, with no restart. Exiting is for a database that was never there, which usually means a wrong `DB_URL`; a restart wouldn't fix a database that's down for a minute, only add to the noise.

## 2. `DB_URL`

Everything color-api needs to know about the database comes in one environment variable, a MongoDB **connection string**:

```text
mongodb://colordb_user:colordb_password@<host>:27017/colordb
          └──── user ──┘ └── password ──┘ └ host ┘ └port┘ └ database ┘
```

- **The user and password** are color-api's own, from [Creating Database Credentials](database-credentials.md#1-two-users-two-secrets): `colordb_user`, never the administrator.
- **The host** is where MongoDB answers. In the cluster, it's a DNS name from the headless Service; [Deploying the New Color API Version](deploying-color-api-v2.md) sets it.
- **The database** at the end, `colordb`, is where the model's `colors` collection lives. It also tells MongoDB where to look the user up: [`mongo-init.js`](headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user) created `colordb_user` in `colordb`, so no `authSource` is needed.

Two things follow from the password being inside the string:

- **It's a secret, all of it.** In Kubernetes, the password has to reach the container from a Secret, never from the manifest, as in [Passing Secrets as Environment Variables](../configmaps-secrets/secrets-as-env-vars.md). And the app never prints `DB_URL`: the log line says `Connected to MongoDB`, not where.
- **Special characters need encoding.** A password with `@`, `:`, or `/` would break the string apart. They have to be percent-encoded, `@` as `%40` and so on. The lab passwords have none; a random one from `openssl rand -base64` can have `/` and `+`.

Without `DB_URL`, color-api says so, and exits, instead of failing somewhere less obvious.

## 3. Closing the connection on the way out

The [`SIGTERM` handler](../pods/from-dockerfile-to-pod.md) gets one more step:

```js
    // Stop taking requests, let the ones in flight finish, then close the database connection.
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
```

`server.close` stops accepting new requests and waits for the ones in progress, so a color being saved when the Pod is stopped gets saved. Then `mongoose.disconnect()` closes the connection cleanly, so MongoDB isn't left holding sockets for a client that's gone. If the signal comes before the server is up, during the delay or the connect, there's nothing to finish, and color-api just exits.

## 4. Try it

First, without a database. Build, and run with no `DB_URL`:

```bash
docker build -t color-api:connect apps/color-api
docker run --rm --name capi color-api:connect; echo "exit code: $?"
```

```text
Delay startup: false, fail liveness: false, fail readiness: false
DB_URL is not set
exit code: 1
```

And with a `DB_URL` that goes nowhere. `serverSelectionTimeoutMS=2000`, an option in the string, shortens the 30-second wait for the test:

```bash
docker run --rm --name capi -e 'DB_URL=mongodb://localhost:1/colordb?serverSelectionTimeoutMS=2000' \
  color-api:connect; echo "exit code: $?"
```

```text
Delay startup: false, fail liveness: false, fail readiness: false
Could not connect to MongoDB: connect ECONNREFUSED 127.0.0.1:1
exit code: 1
```

Both exit, both say why. Now a real MongoDB: the same `mongo:8.0.0` image the cluster runs, in a throwaway container on your laptop. The two containers need a network to find each other by name, as Pods do through a Service:

```bash
docker network create capi-net
docker run -d --rm --name capi-mongo --network capi-net mongo:8.0.0
sleep 5      # give MongoDB a moment to start
docker run -d --name capi --network capi-net -p 8080:8080 -e COLOR=green \
  -e DB_URL=mongodb://capi-mongo:27017/colordb color-api:connect
sleep 2
docker logs capi
```

```text
Delay startup: false, fail liveness: false, fail readiness: false
Connected to MongoDB
color-api listening on port 8080 (color: green)
```

Connected, then listening. This MongoDB has no users and no access control, which is why `DB_URL` has no password; the one in the cluster has both. Store a color directly with `mongosh`, since the routes to save one come in the next chapter:

```bash
docker exec capi-mongo mongosh colordb --quiet --eval 'db.colors.insertOne({ key: "primary", value: "red" })'
curl "http://localhost:8080/api?format=text&colorKey=primary"
curl "http://localhost:8080/api?format=text&colorKey=nothing-here"
curl "http://localhost:8080/api?format=text"
```

```text
{
  acknowledged: true,
  insertedId: ObjectId('674c1e5f8a2b3c4d5e6f7a8b')
}
COLOR: red, HOSTNAME: 9d2e4b7a1c3f
COLOR: green, HOSTNAME: 9d2e4b7a1c3f
COLOR: green, HOSTNAME: 9d2e4b7a1c3f
```

The whole chain from the last chapter, working: a stored key answers with its color, at once, not after 10 seconds. A key with nothing stored, or no key, gets the configured color, `COLOR=green`.

Stop color-api, and watch it shut down in order:

```bash
docker stop capi
docker logs capi | tail -1
docker rm capi
```

```text
capi
SIGTERM received, shutting down
capi
```

`docker stop` sends `SIGTERM`, as Kubernetes does when it stops a Pod. This `capi` was started without `--rm`, so the stopped container, and its logs, stay until `docker rm`. The last line is the handler from section 3; after it, the server finished its requests, the connection closed, and the process exited with `0`.

## Clean up

```bash
docker stop capi-mongo
docker network rm capi-net
docker rmi color-api:connect
docker ps --filter name=capi      # check: nothing left
```

`capi-mongo` was started with `--rm`, so stopping it removes it, and its data with it.

## Best practices

- **Connect to the database before taking requests.** Until it's connected, the app can't do its job, and shouldn't say it can.
- **Exit when you can't connect**, with a clear message. Kubernetes restarts the container, and `CrashLoopBackOff` makes the problem visible.
- **Pass the connection string in one environment variable**, and treat all of it as a secret, since it holds the password.
- **Never log the connection string.** Log that you connected, not to what.
- **Percent-encode special characters** in a password inside a connection string.
- **Close the connection on `SIGTERM`**, after the requests in flight have finished.

---

[← Color API v2.0: Persisting Data in MongoDB](color-api-v2-persisting-data.md) · [↑ Contents](../../README.md) · [Color API v2.0: Routes for Business Logic →](color-api-v2-routes.md)
