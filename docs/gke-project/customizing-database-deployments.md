# Customizing Database Deployments

> Customize the database's deployment per environment.

---

Until now, the dev and prod folders only chose a namespace. This chapter gives each environment what makes it different, with **patches**: dev's color-api gets the new `2.1.0-dev` image, prod's color-api more replicas, and prod's MongoDB the premium disk [GKE Project Overview](project-overview.md#2-the-picture) planned. The last one is the interesting one: the obvious patch quietly breaks the StatefulSet, and a JSON patch does it right. In this chapter, you'll write the three patches, see why the obvious one fails, and deploy prod's MongoDB on an SSD.

## Before you start

You need Part 2's [`color-db/`](../../manifests/gke-project/color-db/) and the last chapters' [`color-api/`](../../manifests/gke-project/color-api/), and prod's Secrets, from [Creating Database Credentials for MongoDB](database-credentials.md):

```bash
kubectl get secrets -n prod -l app=mongodb
```

```text
NAME                    TYPE     DATA   AGE
mongodb-colordb-creds   Opaque   2      5d
mongodb-root-creds      Opaque   2      5d
```

Part 13 covered patches in full, in [Introduction to Patching](../kustomize/introduction-to-patching.md), [Working with Strategic Merge Patches](../kustomize/strategic-merge-patches.md), and [Working with JSON Patches](../kustomize/json-patches.md). This chapter recaps what it uses as it goes. Commands run from the repository's root.

## 1. Two kinds of patch

A patch changes part of an object from the base, in one overlay. Kustomize's `patches` field takes two kinds:

- **A strategic merge patch** is a partial manifest: the object's `apiVersion`, `kind`, and name, and only the fields to change. Kustomize merges it into the base's object. It reads like the object itself.
- **A JSON patch** is a list of operations, each with a path to one field: `replace` this value, `add` that one, `remove` another. It names no object, so the kustomization says which, with a `target`.

Strategic merge patches are the usual choice, and the first two below are ones. The third shows where they fall short.

## 2. Dev: the new color-api image

[`color-api/dev/use-dev-image.yaml`](../../manifests/gke-project/color-api/dev/use-dev-image.yaml):

```yaml
# Dev runs the newer color-api: everything else comes from the base.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: color-api
spec:
  template:
    spec:
      containers:
        - name: color-api                 # matched by name, so only its image changes
          image: <YOUR_DOCKERHUB_USER>/color-api:2.1.0-dev
```

Start from the base's Deployment, and delete everything that stays the same: the selector, the labels, the environment variables, the probes. What's left is the path down to the one field, and the field. `containers` is a list, but a strategic merge patch knows its containers are matched by `name`: this changes `color-api`'s image, and leaves the rest of that container, and any other container, as the base has it.

Put your Docker Hub username in place of `<YOUR_DOCKERHUB_USER>`, as you did in the base in [Deploying the Color API Application](deploying-color-api.md#3-your-image). That's two files with your edit now, the base and this patch. The `git stash` before a `git pull`, from that chapter, covers both: it sets aside every uncommitted change.

And list it in [`color-api/dev/kustomization.yaml`](../../manifests/gke-project/color-api/dev/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev

resources:
  - ../_base

patches:
  - path: use-dev-image.yaml
```

The file's name says what it does. An overlay with `use-dev-image.yaml` and, later, a few more, reads like a list of how dev differs from the base.

The `images` transformation from [Working with Transformations](../kustomize/working-with-transformations.md#image) could do the same, in three lines of the kustomization, with no extra file:

```yaml
images:
  - name: <YOUR_DOCKERHUB_USER>/color-api
    newTag: 2.1.0-dev
```

It has one advantage here: it changes only the tag, so your username stays in the base alone, not in two files. The patch has the named file. Both are fine; this project uses the patch.

## 3. Prod: more replicas

[`color-api/prod/increase-replica-count.yaml`](../../manifests/gke-project/color-api/prod/increase-replica-count.yaml):

```yaml
# Prod takes the real traffic: more Pods than the base's two.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: color-api
spec:
  replicas: 3
```

Listed in [`color-api/prod/kustomization.yaml`](../../manifests/gke-project/color-api/prod/kustomization.yaml) the same way, with `- path: increase-replica-count.yaml`. Again, the `replicas` transformation would do it too; again, the named file says why.

Build both, without touching the cluster:

```bash
kubectl kustomize manifests/gke-project/color-api/dev | grep -E 'replicas|image:'
kubectl kustomize manifests/gke-project/color-api/prod | grep -E 'replicas|image:'
```

```text
  replicas: 2
        image: <YOUR_DOCKERHUB_USER>/color-api:2.1.0-dev
  replicas: 3
        image: <YOUR_DOCKERHUB_USER>/color-api:2.0.0
```

With your username in place of the placeholder. Dev: the base's two replicas, the new image. Prod: three, the base's image. Neither is applied in this chapter: [the next one](prod-overlay-dev-image.md) deploys them.

## 4. Prod's database: the obvious patch

Prod's MongoDB should use `premium-rwo`, an SSD Persistent Disk, from [Exploring Storage Classes in GKE](storage-classes.md#1-the-list), instead of the base's `standard-rwo`. Following the pattern above, a patch with just that field:

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: mongodb-ss
spec:
  volumeClaimTemplates:
    - metadata:
        name: mongodb-data
      spec:
        storageClassName: premium-rwo
```

Built, the claim template comes out as:

```yaml
  volumeClaimTemplates:
  - metadata:
      name: mongodb-data
    spec:
      storageClassName: premium-rwo
```

Everything else is gone: the access mode, the `10Gi`, and the labels from the base. The patch didn't merge into the claim template; it replaced the whole list.

That's the difference from `containers`. A strategic merge patch merges list items only when the object's schema says how to match them, like containers by `name`. `volumeClaimTemplates` has no such key, so a list in the patch simply replaces the base's list. The result is a claim template with no size and no access mode: unusable, and at best rejected when you apply it.

Writing the whole claim template in the patch, access mode and size included, does build to a working one. But still without the base's labels, `app` and `project`: the base's `labels` transformation ran on the base's objects, before the overlay's patch replaced the list. You'd have to copy them into the patch too, and keep two copies of everything in the claim template in step, forever. That defeats the point of a base.

## 5. The JSON patch

All that's needed is to change one field. A JSON patch does exactly that. [`color-db/prod/use-premium-storage.yaml`](../../manifests/gke-project/color-db/prod/use-premium-storage.yaml):

```yaml
# Prod's MongoDB gets an SSD Persistent Disk instead of the base's balanced one.
# A JSON patch: it changes this one field, and leaves the rest of the claim template alone.
- op: replace
  path: /spec/volumeClaimTemplates/0/spec/storageClassName
  value: premium-rwo
```

A list of operations, written in YAML; here, one:

- **`op: replace`**: change a value that's there.
- **`path`**: where, from the top of the object, one level per `/`: `spec`, then `volumeClaimTemplates`, then `0`, the first item of that list, then its `spec`, then `storageClassName`.
- **`value`**: the new value.

`replace` needs the field to exist. It does, because [Part 2](mongodb-statefulset-2.md#3-storage-a-persistent-disk) named `standard-rwo` in the base, even though it's the default. Had the base left it out, this would fail to build, and the operation would have to be `add`, which sets a field whether it's there or not.

The patch file doesn't say which object it applies to, so [`color-db/prod/kustomization.yaml`](../../manifests/gke-project/color-db/prod/kustomization.yaml) does:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: prod

resources:
  - ../_base

patches:
  - path: use-premium-storage.yaml
    target:                     # a JSON patch says nothing about its object: the target does
      group: apps
      version: v1
      kind: StatefulSet
      name: mongodb-ss
```

The `target` matches objects by their API group, version, kind, and name: `apps/v1`, the `apiVersion` of a StatefulSet, split in two, and `mongodb-ss`.

Leaving out `name` would patch every StatefulSet in the overlay, which can look attractive: every database in prod on SSDs. But the path assumes each one has a claim template with a `storageClassName`. Add a StatefulSet without one, and the build stops:

```text
error: replace operation does not apply: doc is missing path: /spec/volumeClaimTemplates/0/spec/storageClassName: missing value
```

So name the object, and add a target for the next one when it comes. And mind the other assumption, in the path itself: `0` is the first claim template, and only that one. A StatefulSet with a second claim template would need a second operation.

Build it:

```bash
kubectl kustomize manifests/gke-project/color-db/prod | sed -n '/volumeClaimTemplates/,$p'
```

```yaml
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
      storageClassName: premium-rwo
```

Everything from the base, labels included, and one value changed. Dev's build still says `standard-rwo`.

Which kind of patch, then? A strategic merge patch when it merges, which is most of the time: it reads like the object. A JSON patch when it doesn't, like a list without a merge key, or when one exact field is all you mean to change.

## 6. Deploy prod's MongoDB

```bash
kubectl apply -k manifests/gke-project/color-db/prod
```

```text
configmap/mongodb-init-colordb-bbmk7d66fh created
service/mongodb-svc created
statefulset.apps/mongodb-ss created
```

The same three objects as dev's, in `prod`. Another 1 vCPU and 4 GiB, so Autopilot adds another node, as in [Part 3](mongodb-statefulset-3.md#4-watch-autopilot-add-a-node):

```bash
kubectl get pods -n prod
kubectl describe pod -n prod mongodb-ss-0
```

This time, you may see what Part 3 only described. Among the events, something like:

```text
  Warning  FailedScaleUp     2m    cluster-autoscaler   Node scale up in zones asia-east1-a associated with this pod failed: GCE out of resources. Pod is at risk of not being scheduled.
```

The zone had no machine to give, as in [Part 3's section 1](mongodb-statefulset-3.md#1-when-theres-no-machine-to-be-had). Nothing to fix: wait. The autoscaler keeps trying, and can try another of the region's zones, which the affinity allows. A few minutes later, the events go on with `TriggeredScaleUp`, `Scheduled`, and the Pod starts. Where it ended up:

```bash
kubectl get nodes -L topology.kubernetes.io/zone
```

The newest node, and the zone it's in. If it's not the zone that failed, the autoscaler moved on by itself. If you don't see the error at all, so much the better: capacity varies by the hour.

Once the Pod is `Running`, its claim:

```bash
kubectl get pvc -n prod
```

```text
NAME                        STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
mongodb-data-mongodb-ss-0   Bound    pvc-8e1f3b27-5c4a-4d9e-a6b2-0f7c9d3e1a48   10Gi       RWO            premium-rwo    <unset>                 2m
```

`premium-rwo`. And the disk behind it, next to dev's:

```bash
gcloud compute disks list --filter="name~^pvc-"
```

```text
NAME                                      LOCATION      LOCATION_SCOPE  SIZE_GB  TYPE         STATUS
pvc-5b7e2c41-9d3a-4f6e-8c21-7a0d4e9b3f15  asia-east1-a  zone            10       pd-balanced  READY
pvc-8e1f3b27-5c4a-4d9e-a6b2-0f7c9d3e1a48  asia-east1-b  zone            10       pd-ssd       READY
```

Dev's `pd-balanced`, prod's `pd-ssd`. In the console, **Compute Engine** → **Storage** → **Disks** shows the same, as **Balanced persistent disk** and **SSD persistent disk**. A different kind of disk, from one changed field, with a storage class GKE provides: no StorageClass of your own, and nothing set up in Compute Engine by hand.

To check that prod's init script ran too, log in as color-api's user as in [Part 3's section 7](mongodb-statefulset-3.md#7-check-color-apis-user), with `-n prod`, and the password from `.env.colordb-creds.prod`.

## Costs

Two MongoDBs now, each billed for 1 vCPU and 4 GiB around the clock, and two disks. Prod's SSD costs noticeably more per GiB than dev's balanced disk, though less than twice as much; the [disk pricing page](https://cloud.google.com/compute/disks-image-pricing#disk) has the figures for your region. At 10 GiB, either is still little next to the Pods. When you're away, delete both, and their claims if you want the disks gone too, as [Part 3's costs section](mongodb-statefulset-3.md#costs-what-keeps-running) described, with `-n prod` for prod's.

## Best practices

- **Name patch files for what they do**, like `use-dev-image.yaml`: the overlay then reads as a list of differences.
- **Build after every patch**, and look at the whole object: a strategic merge patch can replace a list it seemed to merge into.
- **Use a JSON patch for one exact field**, or where a list has no merge key, like `volumeClaimTemplates`.
- **Give JSON patches a precise `target`**, with a name: their paths assume a shape that other objects may not have.
- **Name a field in the base when an overlay will `replace` it**, even when the base's value is the default.

---

[← Color API v2.1.0-dev: Exposing Prometheus Metrics](color-api-v2-1-metrics.md) · [↑ Contents](../../README.md) · [Deploying the Prod Overlay and Customizing the Dev Color API Image →](prod-overlay-dev-image.md)
