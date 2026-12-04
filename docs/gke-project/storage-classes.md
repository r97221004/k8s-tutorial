# Exploring Storage Classes in GKE

> The storage classes GKE provides.

---

On `node-1`, there was one StorageClass, and only because you installed it: `local-path`, in [Dynamic Provisioning](../volumes/dynamic-provisioning.md), which made each volume a directory on the node. A managed cluster comes with several, ready to use, each backed by a different kind of Google Cloud storage. MongoDB's claims will use two of them later in the project, so this chapter looks at what's there before anything uses it. It only looks: nothing is created, and nothing is billed.

## Before you start

You need `kubectl` pointed at `demo-cluster`, from [Connecting kubectl and GKE](connecting-kubectl.md):

```bash
kubectl config current-context
```

```text
gke_color-api-gke-482910_asia-east1_demo-cluster
```

## 1. The list

```bash
kubectl get storageclass
```

The default output has six columns, and the names are long, so the lines wrap and are hard to read. `custom-columns` picks only the fields you want, and lets you name the columns:

```bash
kubectl get storageclass \
  -o custom-columns=NAME:.metadata.name,PROVISIONER:.provisioner,TYPE:.parameters.type
```

```text
NAME                        PROVISIONER                    TYPE
enterprise-multishare-rwx   filestore.csi.storage.gke.io   <none>
enterprise-rwx              filestore.csi.storage.gke.io   <none>
premium-rwo                 pd.csi.storage.gke.io          pd-ssd
premium-rwx                 filestore.csi.storage.gke.io   <none>
standard                    pd.csi.storage.gke.io          pd-standard
standard-rwo                pd.csi.storage.gke.io          pd-balanced
standard-rwx                filestore.csi.storage.gke.io   <none>
```

Your list may differ a little: GKE adds classes over time, for newer kinds of disk. Each column is `HEADER:path`, where the path is a field of the object, as in its YAML: `.metadata.name`, like every object's name, `.provisioner`, a top-level field of a StorageClass, and `.parameters.type`, which only some classes set. Separate columns with commas, and no spaces.

## 2. What the names say

The names follow a pattern: a **tier** and an **access mode**.

The suffix is the access mode, from [Introduction to PVCs](../volumes/introduction-to-pvcs.md#4-access-modes):

- **`-rwo`**, `ReadWriteOnce`: one node mounts the volume at a time. The provisioner is `pd.csi.storage.gke.io`, and the volume is a **Persistent Disk**, a Compute Engine disk that attaches to one VM, the node.
- **`-rwx`**, `ReadWriteMany`: Pods on many nodes mount it at once. A disk can't do that, so these use a different provisioner, `filestore.csi.storage.gke.io`, and the volume is a **Filestore** instance, a network file system Google runs for you.

The prefix is the tier, which, for the disk classes, is the `type` parameter:

| Class | Disk type | What it is |
|---|---|---|
| `standard-rwo` | `pd-balanced` | SSD, balanced between performance and cost. GKE's default class |
| `premium-rwo` | `pd-ssd` | Faster SSD, for workloads that need it, at a higher price |
| `standard` | `pd-standard` | Hard disk. The cheapest, and the slowest |

The project plans to use the two tiers for MongoDB: a standard-tier class in dev, and a premium-tier one in prod, as in [GKE Project Overview](project-overview.md#2-the-picture).

The `-rwx` classes are another matter. A Filestore instance has a large minimum size, and costs far more than a small disk. It also needs the Filestore API, `file.googleapis.com`, which this project hasn't enabled: without it, a claim for one of these classes stays `Pending`. This project doesn't need `ReadWriteMany`: each MongoDB Pod has its own claim. Don't create one by accident.

The default class is marked in the plain `kubectl get storageclass` output, with `(default)` after its name. On GKE, it's `standard-rwo`. A claim without a `storageClassName` gets it, as with `local-path` in [Dynamic Provisioning](../volumes/dynamic-provisioning.md#5-the-default-class).

## 3. One class in detail

```bash
kubectl describe storageclass premium-rwo
```

```text
Name:                  premium-rwo
IsDefaultClass:        No
Annotations:           components.gke.io/component-name=pdcsi,...
Provisioner:           pd.csi.storage.gke.io
Parameters:            type=pd-ssd
AllowVolumeExpansion:  True
MountOptions:          <none>
ReclaimPolicy:         Delete
VolumeBindingMode:     WaitForFirstConsumer
Events:                <none>
```

`standard-rwo` looks the same, with `type=pd-balanced`. Three lines matter:

- **`ReclaimPolicy: Delete`**, as with `local-path`. Delete a claim, and its volume goes, and the Persistent Disk behind it, with the data on it. That's what keeps the bill clean, and what makes deleting a claim deleting data, as [Dynamic Provisioning](../volumes/dynamic-provisioning.md#4-delete-the-claim-takes-its-data-with-it) showed.
- **`VolumeBindingMode: WaitForFirstConsumer`**, also as with `local-path`. Creating a claim creates nothing: the disk is made when a Pod that uses the claim is scheduled. The reason is the same, too. A Persistent Disk lives in one zone, and can only attach to a node in that zone, so GKE waits to see where the Pod lands. And no disk sits there, billed, for a claim nothing uses yet.
- **`AllowVolumeExpansion: True`**. You can make a claim bigger later, by raising its `storage` request, and GKE grows the disk. You can't make it smaller.

If none of the built-in classes fits, you can write your own StorageClass, with the same provisioner and the parameters you need, like a different disk type, or `reclaimPolicy: Retain`. The [GKE storage documentation](https://cloud.google.com/kubernetes-engine/docs/concepts/storage-overview) lists the disk types, and what each costs and offers.

## 4. Where the disks show up

A Persistent Disk is a Google Cloud resource, outside the cluster, like the load balancer in [the last chapter](nginx-website.md#6-what-gke-created-in-google-cloud). The console lists them under **Compute Engine** → **Storage** → **Disks**, or type `Disks` in the search box. Nothing from a claim is there yet. You may see a few disks named `gk3-...`: the nodes' boot disks, which GKE manages. Once MongoDB's claims are bound, each shows up there as a disk, with a name that starts with `pvc-`, the same name as its PersistentVolume. And, like everything there, billed for as long as it exists.

That's what "managed" means in practice: the cluster creates and deletes Google Cloud resources for you, from objects in your manifests.

## Best practices

- **Name the class in every claim**, rather than relying on the default, so the manifest says what you pay for.
- **Use the cheaper tier where speed doesn't matter**, like a dev environment, and the faster one where it does.
- **Use `-rwx` classes only when Pods on several nodes really need the same files.** They're a different, much more expensive kind of storage.
- **Remember that `Delete` deletes the data.** Back up, or use a class with `Retain`, before deleting claims you might need.
- **Check the console's Disks page** after cleaning up, for disks left behind.

---

[← Deploying an Nginx-based Website](nginx-website.md) · [↑ Contents](../../README.md) · [Exploring API Resources in GKE →](api-resources.md)
