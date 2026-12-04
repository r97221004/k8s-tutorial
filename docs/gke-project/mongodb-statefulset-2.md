# Deploying the MongoDB StatefulSet, Part 2

> Deploy MongoDB on GKE, part 2.

---

[Part 1](mongodb-statefulset-1.md) put the init script and the Service in the base. This chapter adds the last piece, the StatefulSet itself, and the two environment folders that use the base. Most of the StatefulSet is [Part 12's](../project/creating-the-statefulset.md); what changes is what the cloud changes: the resources it asks for, which Autopilot bills, and the storage class, a Google Cloud disk instead of a directory on `node-1`. [Part 3](mongodb-statefulset-3.md) applies it.

## Before you start

You need Part 1's base, in [`color-db/_base/`](../../manifests/gke-project/color-db/_base/). As in Part 1, nothing here touches the cluster: the chapter ends with a build. Commands run from the repository's root.

## 1. The StatefulSet

[`_base/mongodb-ss.yaml`](../../manifests/gke-project/color-db/_base/mongodb-ss.yaml):

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: mongodb-ss
  labels:
    app: mongodb
spec:
  serviceName: mongodb-svc                  # the headless Service
  replicas: 1
  selector:
    matchLabels:
      app: mongodb
  template:
    metadata:
      labels:
        app: mongodb                        # what mongodb-svc selects
    spec:
      containers:
        - name: mongo
          image: mongo:8.0.0
          ports:
            - containerPort: 27017
          env:
            - name: MONGO_INITDB_ROOT_USERNAME    # the image creates this administrator
              valueFrom:
                secretKeyRef:
                  name: mongodb-root-creds
                  key: username
            - name: MONGO_INITDB_ROOT_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-root-creds
                  key: password
            - name: DB_NAME                       # read by mongo-init.js
              value: colordb
            - name: DB_USER
              valueFrom:
                secretKeyRef:
                  name: mongodb-colordb-creds
                  key: username
            - name: DB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-colordb-creds
                  key: password
          volumeMounts:
            - name: mongodb-data
              mountPath: /data/db                       # MongoDB's data directory
            - name: mongodb-init-config
              mountPath: /docker-entrypoint-initdb.d    # scripts run on the first start
          resources:
            requests:                               # what Autopilot reserves, and bills
              memory: 4Gi
              cpu: "1"
            limits:
              memory: 8Gi
              cpu: "2"
      volumes:
        - name: mongodb-init-config
          configMap:
            name: mongodb-init-colordb
  volumeClaimTemplates:
    - metadata:
        name: mongodb-data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: standard-rwo      # GKE's balanced Persistent Disk; the default, named anyway
        resources:
          requests:
            storage: 10Gi
```

This is the file as this chapter leaves it; [Part 3](mongodb-statefulset-3.md#2-which-zones-the-pod-may-use) adds an `affinity` to it, before deploying.

If you followed Part 12, compare it with [`manifests/project/mongodb-ss.yaml`](../../manifests/project/mongodb-ss.yaml): only `resources` and the claim template differ. The rest, explained in [Creating the StatefulSet](../project/creating-the-statefulset.md), works the same here:

- **`serviceName: mongodb-svc`** matches Part 1's headless Service, so the Pod is `mongodb-ss-0.mongodb-svc`.
- **The credentials** come from the two Secrets in [Creating Database Credentials for MongoDB](database-credentials.md), by their fixed names, and with the same keys, `username` and `password`.
- **`DB_NAME`, `DB_USER`, and `DB_PASSWORD`** are what `mongo-init.js` reads, to create color-api's user.
- **The ConfigMap volume**, mounted at `/docker-entrypoint-initdb.d`, is where the `mongo` image looks for scripts on its first start. Mistype that path, and the script silently never runs.

The volume refers to `mongodb-init-colordb`, the generator's name. The built ConfigMap is `mongodb-init-colordb-bbmk7d66fh`, and Kustomize rewrites the reference to match, because both are in the same base.

The Secrets are a different case: they come from `shared-config/`, a separate build, so the StatefulSet refers to them by the fixed names that folder chose. That's the split Part 1 and the credentials chapter set up. One could argue that `mongodb-root-creds` belongs here instead: only MongoDB reads it, while `mongodb-colordb-creds` is shared with color-api. Moving its generator and its `.env` files into `color-db/` would be a fair exercise; this project leaves them where they are.

## 2. Resources: what Autopilot bills

```yaml
resources:
  requests:
    memory: 4Gi
    cpu: "1"
  limits:
    memory: 8Gi
    cpu: "2"
```

On `node-1`, the limits were small, `1Gi` and `500m`, to fit a 4 GB VM next to everything else. On GKE, there's room to give the database what it should have: a whole vCPU and 4 GiB, with limits set at twice that.

Room isn't free, though. As [Creating a GKE Cluster](creating-gke-cluster.md#1-autopilot-or-standard) said, Autopilot bills what Pods **request**, and finds nodes to fit them. So these requests are the bill: 1 vCPU and 4 GiB for as long as the Pod runs, per environment. With dev and prod both running, that's 2 vCPUs and 8 GiB, plus their disks. The free trial's credit covers that comfortably, but not indefinitely: when you're away from the project for more than a few days, delete what's running, as [Overview of Project Costs](project-costs.md#2-what-keeps-running-after-you-stop) said, and check the billing page now and then for what's been used.

The limits are higher than the requests. Whether a Pod can actually use more than it requests on Autopilot depends on the cluster's version, as [Deploying an Nginx-based Website](nginx-website.md#4-what-autopilot-changed) showed. Either way, it's billed for the requests.

Unlike nginx's, these requests should reach the cluster as written. 1 vCPU to 4 GiB is within the CPU-to-memory ratio Autopilot allows, so there's nothing for it to raise. When Part 3 deploys it, the StatefulSet's `autopilot.gke.io/resource-adjustment` annotation, if it has one, says for sure.

## 3. Storage: a Persistent Disk

```yaml
volumeClaimTemplates:
  - metadata:
      name: mongodb-data
    spec:
      accessModes: ["ReadWriteOnce"]
      storageClassName: standard-rwo
      resources:
        requests:
          storage: 10Gi
```

`local-path` doesn't exist on GKE. [Exploring Storage Classes in GKE](storage-classes.md#1-the-list) listed what does: `standard-rwo`, a balanced Persistent Disk, is GKE's default, and `premium-rwo` a faster SSD. Leaving `storageClassName` out would give the default anyway; naming it makes the manifest say what it gets, as that chapter's best practices suggested.

10 GiB, for a database that will hold a handful of colors, is generous, but disks are cheap per GiB. And a disk can grow later, which the class's `AllowVolumeExpansion: True` allows, but never shrink. Each environment's MongoDB gets its own disk, billed for as long as the claim exists, even with the Pod gone.

The base uses `standard-rwo` for both environments, for now. The project's plan, from [GKE Project Overview](project-overview.md#2-the-picture), is a premium disk for prod; a later chapter changes that in prod's folder.

## 4. The base, complete

[`_base/kustomization.yaml`](../../manifests/gke-project/color-db/_base/kustomization.yaml) now lists both:

```yaml
resources:
  - mongodb-ss.yaml
  - mongodb-svc.yaml
```

The rest of the file is as in Part 1. Note that Part 1's labels now reach the StatefulSet's `volumeClaimTemplates` too, as [Part 1 warned](mongodb-statefulset-1.md#4-the-bases-kustomization): from here on, they're settled.

## 5. The environments

[`dev/kustomization.yaml`](../../manifests/gke-project/color-db/dev/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev

resources:
  - ../_base
```

One level up, `../_base`, since `dev/` sits right next to `_base/`. And `namespace: dev`, so everything, the StatefulSet, the Service, the ConfigMap, lands next to the Secrets in `dev`. [`prod/kustomization.yaml`](../../manifests/gke-project/color-db/prod/kustomization.yaml) is the same, with `namespace: prod`.

For now, that's all each environment changes. Later chapters give them more, like prod's premium disk.

## 6. Build it

```bash
kubectl kustomize manifests/gke-project/color-db/dev
```

Three objects, all in `dev`: the ConfigMap, the Service, and the StatefulSet. The end of the StatefulSet shows the two things Kustomize did to it:

```yaml
      volumes:
      - configMap:
          name: mongodb-init-colordb-bbmk7d66fh
        name: mongodb-init-config
  volumeClaimTemplates:
  - metadata:
      labels:
        app: mongodb
        project: proj-gke
      name: mongodb-data
    spec:
      accessModes:
      - ReadWriteOnce
      resources:
        requests:
          storage: 10Gi
      storageClassName: standard-rwo
```

The ConfigMap's name, with its hash, filled in. And the base's labels, on the claim template. Build `prod` too: the same, in `prod`.

## Best practices

- **Size requests for what the app needs, and know what they cost.** On Autopilot, requests are the bill.
- **Name the storage class**, even when it's the default.
- **Request disk space you'll grow into**: a disk can grow, but not shrink.
- **Refer to generated objects in the same build by the generator's name**, and to ones from other builds by their fixed names.
- **Delete what's running when you're away**, on a free trial or not.

---

[← Deploying the MongoDB StatefulSet, Part 1](mongodb-statefulset-1.md) · [↑ Contents](../../README.md) · [Deploying the MongoDB StatefulSet, Part 3 →](mongodb-statefulset-3.md)
