# Deploying the MongoDB StatefulSet, Part 3

> Deploy MongoDB on GKE, part 3.

---

[Part 2](mongodb-statefulset-2.md) finished the base, and the dev and prod folders. This chapter deploys dev's. On `node-1`, a Pod either fit on the one node, or didn't. On Autopilot, a Pod that doesn't fit makes the cluster add a node, and that can fail, for a reason outside your manifests: Google Cloud may have no machines left in a zone. So before applying, you'll see where that error shows up, and write down which zones the Pod may use. Then you'll apply it, watch Autopilot add a node, and check the database, its disk, and color-api's user.

## Before you start

You need Part 2's [`color-db/`](../../manifests/gke-project/color-db/), and the Secrets from [Creating Database Credentials for MongoDB](database-credentials.md), in `dev`:

```bash
kubectl get secrets -n dev -l app=mongodb
```

```text
NAME                    TYPE     DATA   AGE
mongodb-colordb-creds   Opaque   2      3d
mongodb-root-creds      Opaque   2      3d
```

Without them, the Pod doesn't start: it waits, with `CreateContainerConfigError`, for Secrets that aren't there. Commands run from the repository's root.

## 1. When there's no machine to be had

MongoDB requests 1 vCPU and 4 GiB. That's probably more than the nodes already running have free; if so, Autopilot has to add a node, a new Compute Engine VM, in one of the region's zones. Usually that takes a minute or two. Sometimes it can't be done: the zone has no machines of that kind left, for now. The Pod stays `Pending`, and nothing in your manifests is wrong.

GKE records each attempt to add a node in the **cluster autoscaler** logs. In the console, open **Kubernetes Engine** → **Clusters** → `demo-cluster`, then the **Logs** tab, and pick **Autoscaler logs**. A failed attempt is a `resultInfo` entry; open it, and under `jsonPayload` → `resultInfo` → `results`, the error reads:

```text
errorMsg:
  messageId: "scale.up.error.out.of.resources"
```

Out of resources: the zone couldn't supply the VM. It's Google Cloud's capacity, not a mistake of yours, and it comes and goes, during the day. Other messages, like a quota being exceeded, are yours to fix, as [Creating a GKE Cluster](creating-gke-cluster.md) did with the trial's vCPU quota. The [cluster autoscaler events page](https://cloud.google.com/kubernetes-engine/docs/how-to/cluster-autoscaler-visibility) lists them all.

When it's capacity, there are three ways out:

- **Wait.** The autoscaler keeps trying, and capacity returns.
- **Request less**, so the Pod fits on a node that already exists, or on a smaller new one. The end of section 4 shows what that looks like.
- **Leave out a zone that keeps failing**, with the zone list in section 2. That doesn't add capacity anywhere: it only keeps the Pod away from a zone you know is short.

None of them makes machines appear. Capacity is the cloud's, and the region has as much as it has.

## 2. Which zones the Pod may use

A Pod can say which nodes it may run on, with **node affinity**. In [`_base/mongodb-ss.yaml`](../../manifests/gke-project/color-db/_base/mongodb-ss.yaml), under the Pod template's `spec`, next to `containers` and `volumes`:

```yaml
      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:   # only nodes that match, when the Pod is placed
            nodeSelectorTerms:
              - matchExpressions:
                  - key: topology.kubernetes.io/zone
                    operator: In
                    values:                     # every zone of the cluster's region, asia-east1
                      - asia-east1-a
                      - asia-east1-b
                      - asia-east1-c
```

Watch the indentation: `affinity` is at the same level as `containers`, not inside it.

- **`requiredDuringSchedulingIgnoredDuringExecution`**, a long name for a simple rule. *Required during scheduling*: the Pod only goes on a node that matches. *Ignored during execution*: if a node's labels change later, a Pod already running there stays. Its counterpart, `preferredDuringScheduling...`, only prefers matching nodes.
- **`nodeSelectorTerms`** is a list of conditions on a node's labels. Here, one: the label `topology.kubernetes.io/zone`, which every node carries, must be `In` the list.
- **The values** are the three zones of `asia-east1`, the region of [the cluster](creating-gke-cluster.md). Google Cloud's [regions and zones page](https://cloud.google.com/compute/docs/regions-zones) lists every region's zones, or ask `gcloud`:

  ```bash
  gcloud compute zones list --filter="region:asia-east1"
  ```

  Not every region's zones start at `a`: `europe-west1`'s are `b`, `c`, and `d`. Copy them, don't guess.

The scheduler only places the Pod on a node in a listed zone, and so the autoscaler only adds a node for it in one of them.

Which zone to leave out, when one keeps failing? The failed attempt's entry in the autoscaler logs, from section 1, names the zone it tried. Expand the whole entry, not only `errorMsg`, to find it.

### What this does, and what it doesn't

Two honest limits:

- **Only the cluster's region.** A regional cluster's nodes are all in its region, `asia-east1`. Listing `europe-west1`'s zones too would add nothing: no node of this cluster will ever be there. Running in another region means another cluster.
- **All three zones is already Autopilot's default.** Without an affinity, a regional Autopilot cluster may already place the Pod in any of its zones. So this list, as written, changes nothing about where the Pod can go, and adds no capacity. What it does is make the choice visible in the manifest, and give you the place to narrow it: delete `asia-east1-a` from the list while that zone is out of machines, or keep the database near something else.

The affinity is in the Pod template, not in `volumeClaimTemplates`, so it can change later, unlike Part 1's labels.

### The disk's zone

One more limit, and it comes from the disk. A Persistent Disk lives in one zone, as [Exploring Storage Classes in GKE](storage-classes.md) explained, and `WaitForFirstConsumer` creates it in the zone where the Pod first lands. From then on, the claim holds the Pod to that zone: every later restart of `mongodb-ss-0` has to go to a node there, whatever the affinity lists. So the zone choice matters for the first start; after that, the disk decides.

That makes narrowing the list risky once the disk exists. Find its zone first, in the `LOCATION` column of `gcloud compute disks list`, from section 6, and never take that zone out of the list. If you do, the Pod needs a node in the disk's zone, and the affinity forbids every node there: no node can satisfy both, and the Pod stays `Pending` for good. Narrowing is for before the first start, while there's no disk yet.

## 3. Apply it

Build first, to see the affinity in the StatefulSet, then apply:

```bash
kubectl kustomize manifests/gke-project/color-db/dev | grep -A 10 'affinity:'
kubectl apply -k manifests/gke-project/color-db/dev
```

```text
configmap/mongodb-init-colordb-bbmk7d66fh created
service/mongodb-svc created
statefulset.apps/mongodb-ss created
```

Everything in `dev`, as the folder said. Only dev: prod gets its own changes first, in a later chapter.

## 4. Watch Autopilot add a node

```bash
kubectl get pods -n dev
```

```text
NAME           READY   STATUS    RESTARTS   AGE
mongodb-ss-0   0/1     Pending   0          20s
```

`Pending`. The Pod's events say why:

```bash
kubectl describe pod -n dev mongodb-ss-0
```

```text
Events:
  Type     Reason            Age   From                                   Message
  ----     ------            ----  ----                                   -------
  Normal   TriggeredScaleUp  60s   cluster-autoscaler                     pod triggered scale-up: ...
  Warning  FailedScheduling  45s   gke.io/optimize-utilization-scheduler  0/2 nodes are available: ...
  Normal   Scheduled         20s   gke.io/optimize-utilization-scheduler  Successfully assigned dev/mongodb-ss-0 to gk3-demo-cluster-pool-2-...
```

Read from the top:

1. **`TriggeredScaleUp`**: no node had room for 1 vCPU and 4 GiB, so the autoscaler asked for a new one.
2. **`FailedScheduling`**: the scheduler tried again while the node was still starting, found nothing, and said so. That's normal. A node takes a minute or two to boot and join, and until it's `Ready`, no Pod is placed on it. More than one of these is normal too.
3. **`Scheduled`**: the node is ready, and the Pod is on it.

If instead the events stop at `TriggeredScaleUp`, or show that the scale-up failed, check the autoscaler logs from section 1.

Meanwhile, the new node appears:

```bash
kubectl get nodes -L topology.kubernetes.io/zone
```

```text
NAME                                   STATUS     ROLES    AGE   VERSION               ZONE
gk3-demo-cluster-pool-2-1f3c9a7e-x2kq  Ready      <none>   2d    v1.33.5-gke.1080000   asia-east1-b
gk3-demo-cluster-pool-2-8d0b4e21-m7vt  NotReady   <none>   30s   v1.33.5-gke.1080000   asia-east1-a
```

`-L` adds the zone label as a column, so there's no need to `describe` each node to find it. Yours will differ in names, zones, and how many nodes Autopilot adds; it may add more than one. The new one turns `Ready` within a minute or two, and the Pod starts:

```bash
kubectl get pods -n dev -o wide
```

```text
NAME           READY   STATUS    RESTARTS   AGE     IP          NODE                                   ...
mongodb-ss-0   1/1     Running   0          2m30s   10.25.1.6   gk3-demo-cluster-pool-2-8d0b4e21-m7vt  ...
```

### If it stays `Pending`: requesting less

If the scale-up keeps failing, smaller requests fit more easily, maybe even on a node that already exists:

```yaml
resources:
  requests:
    memory: 2Gi
    cpu: 500m
  limits:
    memory: 4Gi
    cpu: "1"
```

Half of what Part 2 chose. For this project, with a handful of colors and little traffic, that's still enough to run. It's a trade-off, not a fix: a database with less memory caches less, and slows down sooner under load. This chapter keeps Part 2's values. If you change them, it's a change to the Pod template, so `kubectl apply -k` again. Then check that the Pod has the new values:

```bash
kubectl get pod -n dev mongodb-ss-0 -o jsonpath='{.spec.containers[0].resources.requests}'; echo
```

If it still shows the old requests, delete it, and the StatefulSet creates it again, from the new template:

```bash
kubectl delete pod -n dev mongodb-ss-0
```

A StatefulSet may not replace a Pod that never became Running and Ready on its own: its rollout can wait for that Pod instead, as the [StatefulSet docs](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/#forced-rollback) describe. A Pod stuck in `Pending` is that case. Deleting it is safe: deleting a StatefulSet's Pod never deletes its claim, so a disk, once there is one, and the data on it stay.

## 5. What Autopilot did to the resources

[Part 2](mongodb-statefulset-2.md#2-resources-what-autopilot-bills) expected these requests to reach the cluster as written. The annotation from [Deploying an Nginx-based Website](nginx-website.md#4-what-autopilot-changed) says for sure:

```bash
kubectl get statefulset -n dev mongodb-ss \
  -o jsonpath='{.metadata.annotations.autopilot\.gke\.io/resource-adjustment}'; echo
```

Expect JSON, not an empty line. The manifest doesn't ask for `ephemeral-storage`, so Autopilot adds its default, as it did for nginx, and that alone is an adjustment worth recording. So the question isn't whether there's an annotation, but what's in it: compare `input` and `output`, and look at `cpu` and `memory`. If they're `1` and `4Gi` in both, Part 2's guess held, and only `ephemeral-storage` was added.

The Pod's resources as they are now, to see the result directly:

```bash
kubectl get pod -n dev mongodb-ss-0 -o jsonpath='{.spec.containers[0].resources}'; echo
```

The requests there are what's billed.

## 6. The claim and the disk

The StatefulSet made a claim from its template, named after the template and the Pod:

```bash
kubectl get pvc -n dev
```

```text
NAME                        STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
mongodb-data-mongodb-ss-0   Bound    pvc-5b7e2c41-9d3a-4f6e-8c21-7a0d4e9b3f15   10Gi       RWO            standard-rwo   <unset>                 3m
```

`Bound`, to a volume GKE created for it:

```bash
kubectl get pv
```

```text
NAME                                       CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS   CLAIM                           STORAGECLASS   VOLUMEATTRIBUTESCLASS   REASON   AGE
pvc-5b7e2c41-9d3a-4f6e-8c21-7a0d4e9b3f15   10Gi       RWO            Delete           Bound    dev/mongodb-data-mongodb-ss-0   standard-rwo   <unset>                          3m
```

No `-n dev` this time: PersistentVolumes aren't in a namespace, as in [Introduction to PVCs](../volumes/introduction-to-pvcs.md). The `CLAIM` column says which namespace's claim it belongs to.

On `node-1`, `local-path` made a directory. Here, behind the volume, is a real Compute Engine disk. In the console, open **Compute Engine** → **Storage** → **Disks**: there's a disk with the volume's name, `pvc-5b7e…`. Open it, and its type is **Balanced persistent disk**, `standard-rwo`'s, in the zone of the node the Pod first landed on. Or from the terminal:

```bash
gcloud compute disks list --filter="name~^pvc-"
```

```text
NAME                                      LOCATION      LOCATION_SCOPE  SIZE_GB  TYPE         STATUS
pvc-5b7e2c41-9d3a-4f6e-8c21-7a0d4e9b3f15  asia-east1-a  zone            10       pd-balanced  READY
```

All created from a claim template in a YAML file, with nothing done in the console. A balanced disk is fine for dev. For prod's database, a faster SSD, `premium-rwo`, would be the better choice, which a later chapter sets in prod's folder.

## 7. Check color-api's user

The init script should have run on the first start, and created color-api's user. Log in as that user, as in [Part 12](../project/scaling-the-statefulset.md#1-something-to-look-for):

```bash
kubectl exec -it -n dev mongodb-ss-0 -- mongosh
```

```text
test> use colordb
switched to db colordb
colordb> db.auth('colordb_user', passwordPrompt())
Enter password
********************************
{ ok: 1 }
colordb> exit
```

The user name and the password are both in [`.env.colordb-creds.dev`](../../manifests/gke-project/shared-config/dev/.env.colordb-creds.dev). Copy the password from there, or from the Secret, as [Creating Database Credentials for MongoDB](database-credentials.md) showed. `passwordPrompt()` asks for it, instead of taking it as text, so it doesn't end up in the shell's history.

`{ ok: 1 }`: the user exists, with the password from the Secret. The script ran, and the database is ready for color-api. If the login fails, check the Pod's logs for the script's `INITIALIZING` lines:

```bash
kubectl logs -n dev mongodb-ss-0 | grep INITIALIZING
```

## Costs: what keeps running

From now on, dev's MongoDB is billed for its requests, 1 vCPU and 4 GiB, around the clock, and its disk for 10 GiB. The next chapters build on it, so leave it running while you work through them. When you're away for longer, delete it:

```bash
kubectl delete -k manifests/gke-project/color-db/dev
```

That deletes the StatefulSet, the Service, and the ConfigMap, but not the claim: a StatefulSet's claims stay when it's deleted, so the data survives, as scaling down showed in [Scaling the StatefulSet](../project/scaling-the-statefulset.md#7-back-to-one). The disk is still billed, until you delete the claim too:

```bash
kubectl delete pvc -n dev mongodb-data-mongodb-ss-0
```

With the claim, the disk and the data are gone: the reclaim policy is `Delete`. And with them, color-api's user. The next start would be a first start again, the script would run, and recreate it, from the Secrets as they are. [Overview of Project Costs](project-costs.md#2-what-keeps-running-after-you-stop) has the rest of what to stop.

## Best practices

- **Read the autoscaler logs when a Pod stays `Pending`** on Autopilot: `scale.up.error.out.of.resources` is Google Cloud's capacity, not your manifest.
- **Write the zones a Pod may use with node affinity**, and narrow the list when a zone keeps failing. It adds no capacity, and other regions' zones do nothing in a regional cluster.
- **Remember the disk's zone.** A zonal disk ties a stateful Pod to the zone of its first start, so never leave that zone out of its affinity.
- **Delete a stuck Pod after changing its StatefulSet's template**, if it still has the old values.
- **Show nodes' zones with `kubectl get nodes -L topology.kubernetes.io/zone`.**
- **Check `autopilot.gke.io/resource-adjustment`** after deploying something with large requests.
- **Type passwords with `passwordPrompt()`**, not into the command line.
- **Delete the claims too, when you want the disk's cost gone.** Deleting a StatefulSet leaves them.

---

[← Deploying the MongoDB StatefulSet, Part 2](mongodb-statefulset-2.md) · [↑ Contents](../../README.md) · [Deploying the Color API Application →](deploying-color-api.md)
