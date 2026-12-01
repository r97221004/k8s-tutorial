# Deploying the New Color API Version

> Deploy color-api v2.0 against the database.

---

The two halves of the project meet here. MongoDB has been running since [Deploying and Validating the StatefulSet](deploying-the-statefulset.md); color-api `2.0.0` has its [routes](color-api-v2-routes.md), tested on your laptop against a throwaway database. In this chapter you'll push the image, give color-api its connection details from the Secret the [first chapter](database-credentials.md) made, and deploy it next to the real MongoDB. Then you'll store colors through it, and check they survive the database's Pod being replaced.

## Before you start

You need MongoDB from the earlier chapters, with one Pod:

```bash
kubectl get statefulset,pods -l app=mongodb
```

```text
NAME                          READY   AGE
statefulset.apps/mongodb-ss   1/1     2h

NAME               READY   STATUS    RESTARTS   AGE
pod/mongodb-ss-0   1/1     Running   0          2h
```

On your laptop, you need what [Routes for Business Logic](color-api-v2-routes.md#before-you-start) needed: **Docker Desktop**, logged in to Docker Hub, and this repository. Section 1 runs there; the rest runs on the node.

## 1. Push `2.0.0`

On your laptop, from the repo root, build the image under its version, and push it. On an Apple Silicon Mac, add `--platform linux/amd64`, as in [From Dockerfile to Pod](../pods/from-dockerfile-to-pod.md#3-build-and-test-it-locally), since this time the node runs it:

```bash
docker build -t <YOUR_DOCKERHUB_USER>/color-api:2.0.0 apps/color-api
docker push <YOUR_DOCKERHUB_USER>/color-api:2.0.0
```

A new major version, because `2.0.0` doesn't start without a database. Anything that ran `1.x` with just `COLOR` would fail with `2.0.0`: that's a breaking change, and the first number says so.

Then, on the node, copy this chapter's manifests and fill in your username:

```bash
DOCKERHUB_USER=your-dockerhub-user      # ← change this to your username
mkdir -p /tmp/project
cp manifests/project/color-api.yaml manifests/project/color-svc.yaml /tmp/project/
sed -i "s/<YOUR_DOCKERHUB_USER>/$DOCKERHUB_USER/" /tmp/project/color-api.yaml
grep image: /tmp/project/color-api.yaml      # check: your username
```

Everything runs in `default`.

## 2. The connection string, from five variables

[`color-api.yaml`](../../manifests/project/color-api.yaml) is a Deployment like the one in [Deploying Color API and Traffic Generator](../services/deploying-color-api.md). Its `env` is what's new. color-api reads one variable, [`DB_URL`](color-api-v2-database-connection.md#2-db_url), but the manifest builds it from five:

```yaml
          env:
            - name: DB_USER                   # color-api's own user, never the administrator
              valueFrom:
                secretKeyRef:
                  name: mongodb-colordb-creds
                  key: username
            - name: DB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-colordb-creds
                  key: password
            - name: DB_HOST                   # the one MongoDB Pod, by name
              value: mongodb-ss-0.mongodb-svc.default.svc.cluster.local
            - name: DB_PORT
              value: "27017"
            - name: DB_NAME
              value: colordb
            - name: DB_URL                    # built from the five above, inside the container
              value: mongodb://$(DB_USER):$(DB_PASSWORD)@$(DB_HOST):$(DB_PORT)/$(DB_NAME)
```

`$(DB_USER)` in a value is a **dependent environment variable**: when the kubelet starts the container, it replaces each `$(NAME)` with the value of a variable defined **earlier in the same list**. So `DB_URL` comes out as `mongodb://colordb_user:colordb_password@mongodb-ss-0.mongodb-svc...:27017/colordb`, inside the container, and nowhere else.

That's the trick that keeps the password out of the manifest. `DB_URL` holds the password, so as a plain `value`, it would have to be written into the file. Built from `$(DB_PASSWORD)`, it takes the password from the Secret, like `MONGO_INITDB_ROOT_PASSWORD` does in [`mongodb-ss`](creating-the-statefulset.md#2-the-container). The Pod's spec, and anything that reads it, only ever sees the `$(...)` text.

Three details in there:

- **The order matters.** A `$(NAME)` that isn't defined above it is left as it is, literally `$(NAME)`, and color-api would get a broken URL. That's why `DB_URL` comes last.
- **`DB_HOST` is the Pod, not the Service.** `mongodb-ss-0.mongodb-svc` is the name [Testing Scaling the StatefulSet](scaling-the-statefulset.md#5-why-thats-dangerous) argued for: with one MongoDB, it's the same Pod either way, but if the StatefulSet is ever scaled, color-api keeps talking to the one database with the data. Here it's written out in full, `.default.svc.cluster.local`, which works from any namespace.
- **Nothing encodes the password.** The kubelet pastes the Secret's bytes in as they are. `colordb_password` is safe; a password with `@`, `:`, or `/` would need [percent-encoding](color-api-v2-database-connection.md#2-db_url), so it would have to be stored in the Secret already encoded.

## 3. The rest of the Deployment

```yaml
spec:
  replicas: 2                                 # stateless: any number can share the database
  # ...
          resources:
            requests:
              cpu: 100m
              memory: 64Mi
            limits:
              cpu: 500m
              memory: 128Mi
          readinessProbe:                     # no traffic until connected and listening
            httpGet:
              path: /ready
              port: 8080
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /health
              port: 8080
            periodSeconds: 10
            failureThreshold: 3
```

- **`replicas: 2`.** Unlike MongoDB, color-api keeps nothing itself, so two copies are two equal ways into the same data. Section 6 shows the difference.
- **`requests` lower than `limits`.** MongoDB already reserves half a CPU and `1Gi` on a node with 2 vCPU and 4 GB, as [Creating the StatefulSet](creating-the-statefulset.md#3-two-volumes) warned. Requests are what the scheduler counts, as in [Setting Requests and Limits](../resources-probes/requests-limits.md), so two color-api Pods reserve a fifth of a CPU between them, and can still use up to half a CPU each when there's room.
- **The probes** are the ones from [Readiness Probes](../resources-probes/readiness-probes.md). They fit `2.0.0` well: it doesn't listen until it's connected, so a Pod only becomes ready, and only gets traffic, once it can reach the database.

[`color-svc.yaml`](../../manifests/project/color-svc.yaml) is a NodePort Service, as in [NodePort Services](../services/nodeport-services.md), on the same port, `30007`, forwarding to `8080`:

```yaml
spec:
  type: NodePort
  selector:
    app: color-api
  ports:
    - port: 80              # the Service's own port, on its ClusterIP
      targetPort: 8080      # color-api listens on 8080
      nodePort: 30007       # opened on every node; must be in 30000-32767
```

This one is a normal Service, with a ClusterIP. Both color-api Pods are equal, so it doesn't matter which one a request reaches. That's exactly what a ClusterIP is for, and exactly what MongoDB couldn't have.

## 4. Deploy it

```bash
kubectl apply -f /tmp/project/color-api.yaml -f /tmp/project/color-svc.yaml
kubectl rollout status deployment/color-api --timeout=120s
kubectl get pods -l app=color-api
```

```text
deployment.apps/color-api created
service/color-svc created
Waiting for deployment "color-api" rollout to finish: 0 of 2 updated replicas are available...
deployment "color-api" successfully rolled out
NAME                         READY   STATUS    RESTARTS   AGE
color-api-6f8b9c7d5-4kx2p    1/1     Running   0          15s
color-api-6f8b9c7d5-q9m7w    1/1     Running   0          15s
```

Both ready, so both connected. Their logs say so:

```bash
kubectl logs -l app=color-api
```

```text
Delay startup: false, fail liveness: false, fail readiness: false
Connected to MongoDB
color-api listening on port 8080 (color: blue)
Delay startup: false, fail liveness: false, fail readiness: false
Connected to MongoDB
color-api listening on port 8080 (color: blue)
```

`color: blue`: no `COLOR` is set, so that's the default. And the password stays out of sight where it should. The Deployment only has the `$(...)` text:

```bash
kubectl get deployment color-api \
  -o jsonpath='{.spec.template.spec.containers[0].env[?(@.name=="DB_URL")].value}'; echo
```

```text
mongodb://$(DB_USER):$(DB_PASSWORD)@$(DB_HOST):$(DB_PORT)/$(DB_NAME)
```

Inside the container, it's the real thing. `kubectl exec -- printenv DB_URL` would print it, password included: as [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md#4-using-a-secret) warned, anyone who can `exec` into the Pod can read its environment.

If a Pod doesn't become ready, `kubectl logs` on it has the reason: `Could not connect to MongoDB:` and the error, before it exits and restarts. A wrong name in `DB_HOST` takes 30 seconds to fail; a wrong password, a moment.

## 5. Store some colors

On the node, the NodePort is open on `localhost:30007`, as in [NodePort Services](../services/nodeport-services.md#2-try-it-on-the-node). Save two colors:

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"value": "red"}' \
  http://localhost:30007/api/color/primary; echo
curl -s -X POST -H 'Content-Type: application/json' -d '{"value": "#ff8800"}' \
  http://localhost:30007/api/color/accent; echo
curl -s http://localhost:30007/api/color; echo
```

```text
{"key":"primary","value":"red"}
{"key":"accent","value":"#ff8800"}
[{"key":"accent","value":"#ff8800"},{"key":"primary","value":"red"}]
```

They're in MongoDB, in `colordb`, in the `colors` collection, just as [Persisting Data in MongoDB](color-api-v2-persisting-data.md#2-what-a-color-looks-like) said. Look, as color-api's user. There's no need to type its password: `mongodb-ss-0`'s container already has it, as `DB_USER` and `DB_PASSWORD`, for [`mongo-init.js`](headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user). The single quotes keep your shell on the node from expanding them, so the container's shell does:

```bash
kubectl exec mongodb-ss-0 -- sh -c \
  'mongosh colordb -u "$DB_USER" -p "$DB_PASSWORD" --quiet --eval "db.colors.find()"'
```

```text
[
  {
    _id: ObjectId('674c3a1f9e8b7c6d5e4f3a2b'),
    key: 'primary',
    value: 'red',
    __v: 0
  },
  {
    _id: ObjectId('674c3a209e8b7c6d5e4f3a2c'),
    key: 'accent',
    value: '#ff8800',
    __v: 0
  }
]
```

The documents as stored, with MongoDB's `_id` and Mongoose's `__v`, which `getColors` [leaves out](color-api-v2-routes.md#2-two-more-database-functions). And `colordb` now shows in `show dbs`, at last: it exists, because something is stored in it.

## 6. Two Pods, one set of colors

Ask for `primary` a few times, through the Service:

```bash
for i in 1 2 3 4; do
  curl -s "http://localhost:30007/api?format=text&colorKey=primary"
done
```

```text
COLOR: red, HOSTNAME: color-api-6f8b9c7d5-q9m7w
COLOR: red, HOSTNAME: color-api-6f8b9c7d5-4kx2p
COLOR: red, HOSTNAME: color-api-6f8b9c7d5-4kx2p
COLOR: red, HOSTNAME: color-api-6f8b9c7d5-q9m7w
```

Two hostnames, one answer. The Service spreads the requests across both Pods, and both find `red`, because both ask the same MongoDB. Compare [Testing Scaling the StatefulSet](scaling-the-statefulset.md#4-look-for-the-document), where two MongoDB Pods meant two databases that disagreed. That's the plan's first [best practice](project-overview.md#best-practices) at work: keep the app stateless and the state in a database, and the app scales with one number.

Open `http://<your node's IP>:30007/?colorKey=primary` in a browser, if you've opened the firewall as in [NodePort Services](../services/nodeport-services.md#4-open-the-firewall-for-your-laptop-only), and the heading is red. Otherwise, `curl` on the node shows the same page as HTML.

## 7. The colors outlive the database's Pod

The last check is what the StatefulSet and its claim are for. Delete MongoDB's Pod:

```bash
kubectl delete pod mongodb-ss-0
kubectl rollout status statefulset/mongodb-ss --timeout=120s
```

```text
pod "mongodb-ss-0" deleted
statefulset rolling update complete 1 pods at revision mongodb-ss-7b9c6d5f4c...
```

`kubectl delete` waits until the old Pod is gone, and the new one may not exist yet at that moment, so `rollout status` is the one to wait with: it waits for the StatefulSet as a whole. The new `mongodb-ss-0` has the same name, on the same claim, `mongodb-data-mongodb-ss-0`. Its `/data/db` isn't empty, so the init script doesn't run again.

Ready isn't quite the end. MongoDB needs a moment to start listening, the Pod's DNS name only comes back once it's ready, and Mongoose retries on its own schedule. So ask color-api every 5 seconds until it answers, for up to a minute:

```bash
SECONDS=0
until curl -sf -o /dev/null http://localhost:30007/api/color || [ $SECONDS -ge 60 ]; do
  sleep 5
done
echo "waited ${SECONDS}s"
curl -s http://localhost:30007/api/color; echo
kubectl get pods -l app=color-api
```

```text
waited 10s
[{"key":"accent","value":"#ff8800"},{"key":"primary","value":"red"}]
NAME                         READY   STATUS    RESTARTS   AGE
color-api-6f8b9c7d5-4kx2p    1/1     Running   0          6m
color-api-6f8b9c7d5-q9m7w    1/1     Running   0          6m
```

Both colors, from a MongoDB Pod that didn't exist a minute ago. And color-api didn't restart: `RESTARTS` is `0`. While MongoDB was away, Mongoose kept trying, as [Database Connection Logic](color-api-v2-database-connection.md#1-connect-first-then-listen) described, and reconnected to the new Pod under the same name. Requests in that gap would have failed with `500`; once it was back, nothing needed doing. If the loop waited the full 60 seconds, check `kubectl logs -l app=color-api` for errors, and that `mongodb-ss-0` is `Running`.

## Keep it running

Don't delete anything: [Project Wrap-Up and Clean-Up](wrap-up-and-clean-up.md) looks back at the whole project, then removes it.

## Best practices

- **Keep passwords out of connection strings in manifests.** Build them from Secret-backed variables with `$(NAME)`, defined earlier in the list.
- **Bump the major version** when a release can't run where the old one did.
- **Give the database's address by its stable name**, the Pod's DNS name for a single instance.
- **Set requests to what the app needs, and limits above them**, on a small node shared with a database.
- **Gate traffic on readiness**, so a Pod gets requests only once it can reach its database.
- **Test that data survives the database's Pod being replaced**, before relying on it.

---

[← Color API v2.0: Routes for Business Logic](color-api-v2-routes.md) · [↑ Contents](../../README.md) · [Project Wrap-Up and Clean-Up →](wrap-up-and-clean-up.md)
