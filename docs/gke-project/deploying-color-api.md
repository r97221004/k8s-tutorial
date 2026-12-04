# Deploying the Color API Application

> Deploy color-api on GKE.

---

MongoDB runs in `dev`, with color-api's user in it. Next is color-api itself: the same `2.0.0` Deployment as in [Part 12](../project/deploying-color-api-v2.md), in a Kustomize folder of its own, laid out like `color-db/`. Two things change for the cloud: the database's address, and the resources, which Autopilot bills. In this chapter, you'll write the base and the two environment folders, deploy dev's, and check in the logs that color-api reached the database. [Creating a LoadBalancer Service for External Access](loadbalancer-service.md) adds the Service, to reach it from outside.

## Before you start

You need dev's MongoDB from [Deploying the MongoDB StatefulSet, Part 3](mongodb-statefulset-3.md), running:

```bash
kubectl get pods -n dev -l app=mongodb
```

```text
NAME           READY   STATUS    RESTARTS   AGE
mongodb-ss-0   1/1     Running   0          1h
```

And the `color-api:2.0.0` image on Docker Hub, under your username, as [Deploying the New Color API Version](../project/deploying-color-api-v2.md#1-push-200) pushed it. GKE's nodes are `amd64`, like `node-1`, so an image built on an Apple Silicon Mac needs `--platform linux/amd64`, as there. Commands run from the repository's root.

## 1. The layout

[`color-api/`](../../manifests/gke-project/color-api/) sits next to `color-db/`, with the same shape:

```text
manifests/gke-project/
├── namespaces/
├── shared-config/
├── color-db/
└── color-api/
    ├── _base/
    │   ├── kustomization.yaml
    │   └── color-api.yaml
    ├── dev/
    │   └── kustomization.yaml
    └── prod/
        └── kustomization.yaml
```

One app, one folder, a base, and a folder per environment, as [Part 1](mongodb-statefulset-1.md#1-the-layout) set up. The Service, `color-svc.yaml`, joins the base in the next chapter.

## 2. The Deployment

[`_base/color-api.yaml`](../../manifests/gke-project/color-api/_base/color-api.yaml) is Part 12's [`color-api.yaml`](../../manifests/project/color-api.yaml), with two changes:

```yaml
            - name: DB_HOST                   # the one MongoDB Pod, in this Pod's own namespace
              value: mongodb-ss-0.mongodb-svc
            ...
          resources:
            requests:                         # within Autopilot's rules, so billed as written
              cpu: 250m
              memory: 256Mi
            limits:
              cpu: 500m
              memory: 512Mi
```

The rest is as Part 12 explained it, in [Deploying the New Color API Version](../project/deploying-color-api-v2.md#2-the-connection-string-from-five-variables):

- **Two replicas**: color-api is stateless, so any number can share the one database.
- **`DB_USER` and `DB_PASSWORD`** come from `mongodb-colordb-creds`, the Secret `shared-config/` made, by its fixed name. The same Secret MongoDB's init script read to create the user, so the two agree.
- **`DB_URL`** is built from five variables with `$(...)`, inside the container, so the password never appears in the Deployment.
- **The probes**: `2.0.0` only listens once it's connected, so a Pod is only ready once it can reach the database.

### The database's address

In Part 12, `DB_HOST` was `mongodb-ss-0.mongodb-svc.default.svc.cluster.local`: the full name, with the namespace, `default`, in it. Here that would be wrong twice over: dev's MongoDB is in `dev`, and prod's in `prod`. One base can't name both.

So `DB_HOST` is the short name, `mongodb-ss-0.mongodb-svc`. A short name is looked up in the Pod's own namespace first, as [ClusterIP Services](../services/clusterip-services.md#5-how-the-name-works) showed. color-api in `dev` reaches `dev`'s MongoDB, and in `prod`, `prod`'s, from the same line. That's what lets the base stay free of namespaces: the environments set them, and the address follows.

### Resources, for Autopilot

Part 12 requested `100m` CPU and `64Mi` memory, sized for `node-1`. On Autopilot, that's below the rules from [Deploying an Nginx-based Website](nginx-website.md#4-what-autopilot-changed): about 1 GiB of memory for each vCPU requested. For `100m`, that's about `102Mi`, so Autopilot would raise the memory request, and bill for the raised one. It would have to adjust the `128Mi` limit too, or leave it barely above the request; either way, the manifest would no longer say what runs, and only the annotation from that chapter would tell you.

So the requests here are written to meet the rules already. The CPU is `250m`, a quarter of a vCPU, a little more headroom than Part 12's; the memory follows from it, `256Mi`, a quarter of 1 GiB. color-api needs less memory than that, but the ratio sets the minimum. The limits are twice the requests, as in Part 12.

`250m` isn't the only choice. `100m` with `128Mi` meets the same ratio and costs less; for a lightly used API, that's enough. What matters is that the pair meets the rule, so the bill matches the manifest.

## 3. Your image

The image is `<YOUR_DOCKERHUB_USER>/color-api:2.0.0`, as in Part 12: a placeholder. Open [`_base/color-api.yaml`](../../manifests/gke-project/color-api/_base/color-api.yaml) and put your Docker Hub username in its place. Then check:

```bash
grep image: manifests/gke-project/color-api/_base/color-api.yaml
```

```text
          image: your-dockerhub-user/color-api:2.0.0
```

Your username, not `<YOUR_DOCKERHUB_USER>`. This changes a file in your copy of the repository; leave the change uncommitted, or commit it to your own fork. Later chapters may change this file too, and then `git pull` refuses to overwrite your edit. Set it aside first, and put it back after:

```bash
git stash
git pull
git stash pop
```

If `git stash pop` reports a conflict, the `image:` line is the one to keep as yours. [Deploying the Prod Overlay and Customizing the Dev Color API Image](prod-overlay-dev-image.md) comes back to setting images per environment, with Kustomize instead of an edit.

## 4. The kustomizations

[`_base/kustomization.yaml`](../../manifests/gke-project/color-api/_base/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

# No namespace here: the dev and prod folders choose it.

resources:
  - color-api.yaml

labels:
  - includeTemplates: true    # on every object and its Pods, but not in selectors
    pairs:
      app: color-api
      project: proj-gke
```

The same pattern as `color-db`'s base: `labels`, not `commonLabels`, with `app` and `project` on the Deployment and its Pods, and the selector left as written, `app: color-api`. `project: proj-gke` is the same on both apps, so `kubectl get pods -n dev -l project=proj-gke` lists the whole project.

No `volumeClaimTemplates` here, so the labels aren't locked in the way MongoDB's are. Changing them later is safe, as long as they stay out of the selector.

[`dev/kustomization.yaml`](../../manifests/gke-project/color-api/dev/kustomization.yaml) and [`prod/kustomization.yaml`](../../manifests/gke-project/color-api/prod/kustomization.yaml) are `color-db`'s, word for word:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev

resources:
  - ../_base
```

With `namespace: prod` in prod's.

## 5. Deploy dev

```bash
kubectl apply -k manifests/gke-project/color-api/dev
kubectl get pods -n dev -l app=color-api
```

```text
deployment.apps/color-api created
NAME                         READY   STATUS              RESTARTS   AGE
color-api-7c9d8b6f5-2xkqm    0/1     ContainerCreating   0          5s
color-api-7c9d8b6f5-h8w4r    0/1     ContainerCreating   0          5s
```

Only dev: prod has no MongoDB yet, so its color-api would never get ready. Two small Pods probably fit on the nodes MongoDB's start added, so no new node is needed this time, and they start within seconds. If one stays `Pending`, Autopilot is adding a node, as in [Part 3](mongodb-statefulset-3.md#4-watch-autopilot-add-a-node). Wait until both are `1/1 Running`:

```bash
kubectl rollout status deployment/color-api -n dev
```

```text
deployment "color-api" successfully rolled out
```

## 6. Check the connection

Ready means connected, because of the readiness probe. The logs say so too:

```bash
kubectl logs -n dev -l app=color-api
```

```text
Delay startup: false, fail liveness: false, fail readiness: false
Connected to MongoDB
color-api listening on port 8080 (color: blue)
Delay startup: false, fail liveness: false, fail readiness: false
Connected to MongoDB
color-api listening on port 8080 (color: blue)
```

`Connected to MongoDB`, from each Pod. That one line confirms the whole chain: the short `DB_HOST` found `dev`'s MongoDB, and the user and password from the Secret are the ones the init script created. If a Pod doesn't get ready, its logs say why, as in Part 12: `Could not connect to MongoDB:`, and the error. A wrong host takes about 30 seconds to fail; a wrong password, a moment.

And check what Autopilot did with the resources, as for MongoDB:

```bash
kubectl get deployment color-api -n dev \
  -o jsonpath='{.metadata.annotations.autopilot\.gke\.io/resource-adjustment}'; echo
```

Expect `ephemeral-storage` added, as always. `cpu` and `memory` should be the same in `input` and `output`: that's what writing them to the rules was for.

## Costs

Two more Pods, at `250m` and `256Mi` each: half a vCPU and half a GiB in all, small next to MongoDB's 1 vCPU and 4 GiB. When you stop for a while, `kubectl delete -k manifests/gke-project/color-api/dev` removes them; unlike MongoDB, there's nothing left behind to keep paying for.

## Best practices

- **Use short Service names in a base** shared by namespaces: each environment reaches its own copy.
- **Write requests that already meet Autopilot's rules**, so the bill matches the manifest.
- **Give every app of the project the same `project` label**, to list it all with one selector.
- **Deploy an app only where what it needs is running**: dev, until prod has its database.
- **Check the logs once the Pods are ready**: `Connected to MongoDB` confirms the address and the credentials together.

---

[← Deploying the MongoDB StatefulSet, Part 3](mongodb-statefulset-3.md) · [↑ Contents](../../README.md) · [Creating a LoadBalancer Service for External Access →](loadbalancer-service.md)
