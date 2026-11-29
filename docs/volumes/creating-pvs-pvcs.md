# Creating PVs and PVCs

> Create a PersistentVolume by hand, and claim it with a PersistentVolumeClaim.

---

[Introduction to Persistent Volume Claims](introduction-to-pvcs.md) showed that this cluster has no StorageClass and no provisioner, so every volume here is made by hand: static provisioning. In this chapter you'll make one, a [`local` volume](emptydir-and-local-volumes.md#2-local-data-follows-the-node) in a directory on the node, and claim it. You'll create three objects:

1. A **StorageClass**, `local-storage`, which creates nothing, but says when claims are bound.
2. A **PersistentVolume**, `local-volume`: 1Gi in `/mnt/disks/local1` on `node-1`.
3. A **PersistentVolumeClaim**, `local-volume-claim`, which asks for 1Gi of `local-storage`.

The next chapter, [Mounting Volumes in Pods](mounting-volumes.md), mounts the claim in a Pod.

## Before you start

You need a running cluster, and a shell on the node.

A `local` volume points at a directory that must already exist; Kubernetes won't create it. Make it on the node:

```bash
sudo mkdir -p /mnt/disks/local1
```

It's owned by `root`, and only `root` can write to it. That's enough for the next chapter, whose Pod runs as `root`. For an app that runs as another user, you'd `chown` the directory to that user's ID too.

The volume also names its node, by the `kubernetes.io/hostname` label. Check your node's:

```bash
kubectl get nodes -L kubernetes.io/hostname
```

```text
NAME     STATUS   ROLES           AGE   VERSION   HOSTNAME
node-1   Ready    control-plane   30d   v1.30.4   node-1
```

The volume's manifest says `node-1`. Copy this chapter's manifests, and put your node's hostname in, whatever it is:

```bash
mkdir -p /tmp/volumes
cp manifests/volumes/local-storage-class.yaml manifests/volumes/local-vol-example.yaml \
   manifests/volumes/local-vol-claim.yaml /tmp/volumes/
NODE_HOSTNAME=$(kubectl get nodes -o jsonpath='{.items[0].metadata.labels.kubernetes\.io/hostname}')
sed -i "s/- node-1/- $NODE_HOSTNAME/" /tmp/volumes/local-vol-example.yaml
grep -A 7 'nodeAffinity:' /tmp/volumes/local-vol-example.yaml   # check: your node's hostname
```

```text
  nodeAffinity:                      # mandatory for local: which node that path is on
    required:
      nodeSelectorTerms:
        - matchExpressions:
            - key: kubernetes.io/hostname
              operator: In
              values:
                - node-1
```

The rest of this chapter, and the next two, apply from `/tmp/volumes`. [Deleting PVs and PVCs](deleting-pvs-pvcs.md) removes it at the end.

## 1. The StorageClass

[EmptyDir and Local Volumes](emptydir-and-local-volumes.md#2-local-data-follows-the-node) said a `local` volume comes with a StorageClass. [`local-storage-class.yaml`](../../manifests/volumes/local-storage-class.yaml):

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: local-storage
provisioner: kubernetes.io/no-provisioner   # nothing creates volumes for this class
volumeBindingMode: WaitForFirstConsumer     # bind a claim only once a Pod that uses it is scheduled
```

`no-provisioner` means claims of this class only get volumes someone made by hand. `WaitForFirstConsumer` holds a claim back until a Pod uses it, so the scheduler picks the node first.

```bash
kubectl apply -f /tmp/volumes/local-storage-class.yaml
kubectl get storageclass
```

```text
NAME            PROVISIONER                    RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE
local-storage   kubernetes.io/no-provisioner   Delete          WaitForFirstConsumer   false                  3s
```

`RECLAIMPOLICY` says `Delete` because that's the default when a class doesn't set one. A class's policy is only copied onto volumes its provisioner creates, and this class has no provisioner, so it never applies. The volume you're about to make sets its own policy, `Retain`.

The class isn't marked as the default, so claims that leave out `storageClassName` still don't get it.

## 2. The PersistentVolume

[`local-vol-example.yaml`](../../manifests/volumes/local-vol-example.yaml):

```yaml
apiVersion: v1
kind: PersistentVolume
metadata:
  name: local-volume
spec:
  capacity:
    storage: 1Gi
  volumeMode: Filesystem
  accessModes:
    - ReadWriteOnce
  persistentVolumeReclaimPolicy: Retain
  storageClassName: local-storage
  local:
    path: /mnt/disks/local1          # must already exist on the node
  nodeAffinity:                      # mandatory for local: which node that path is on
    required:
      nodeSelectorTerms:
        - matchExpressions:
            - key: kubernetes.io/hostname
              operator: In
              values:
                - node-1
```

Field by field:

- **`capacity.storage: 1Gi`**: the size a claim is matched against. For a `local` directory, nothing enforces it: the files can grow until the node's disk is full. It's a label for matching, not a quota.
- **`volumeMode: Filesystem`**: the Pod sees a directory, as with every volume so far. The default, written out here. The other choice, `Block`, hands the Pod a raw device with no filesystem, for software that manages its own disk layout.
- **`accessModes: ReadWriteOnce`**: read-write from one node. That's all a `local` volume can do, from [the access modes](introduction-to-pvcs.md#4-access-modes).
- **`persistentVolumeReclaimPolicy: Retain`**: when the claim is deleted, keep the volume and its files. Already the default for a volume made by hand.
- **`storageClassName: local-storage`**: only claims for this class can have it.
- **`local.path`** and **`nodeAffinity`**: where the data is, and on which node.

```bash
kubectl apply -f /tmp/volumes/local-vol-example.yaml
kubectl get pv
```

```text
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      CLAIM   STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Available           local-storage   <unset>                          4s
```

`STATUS` is `Available`: it exists, and no claim has it yet. `CLAIM` is empty. Kubernetes accepted it without looking at the node at all: if `/mnt/disks/local1` didn't exist, you'd only find out when a Pod tried to mount it.

## 3. The PersistentVolumeClaim

[`local-vol-claim.yaml`](../../manifests/volumes/local-vol-claim.yaml) asks for what the volume offers:

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: local-volume-claim
spec:
  storageClassName: local-storage
  volumeMode: Filesystem
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 1Gi
```

Every point [the matching](introduction-to-pvcs.md#2-one-claim-one-volume) checks lines up: the same class, the same access mode and volume mode, and a request no bigger than the volume's capacity. `storageClassName` is set, as [Introduction to Persistent Volume Claims](introduction-to-pvcs.md#best-practices) advised, so a default class added later can't change which volume it gets.

There's no `namespace`, so it goes to `default`, and only Pods in `default` can use it.

```bash
kubectl apply -f /tmp/volumes/local-vol-claim.yaml
kubectl get pvc
```

```text
NAME                 STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-claim   Pending                                      local-storage   <unset>                 3s
```

`Pending`, with no `VOLUME`, even though a volume that fits is right there. Ask why:

```bash
kubectl describe pvc local-volume-claim | grep -A 4 Events
```

```text
Events:
  Type    Reason                Age               From                         Message
  ----    ------                ----              ----                         -------
  Normal  WaitForFirstConsumer  2s (x3 over 20s)  persistentvolume-controller  waiting for first consumer to be created before binding
```

That's the StorageClass's `WaitForFirstConsumer`: the claim isn't stuck, it's waiting for a Pod. It's a `Normal` event, not a `Warning`. The volume is still `Available` too:

```bash
kubectl get pv local-volume
```

```text
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      CLAIM   STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Available           local-storage   <unset>                          1m
```

Binding happens in the next chapter, when a Pod that mounts the claim is scheduled. Then `STATUS` turns to `Bound` on both, and the volume's `CLAIM` column names `default/local-volume-claim`.

## 4. What's cluster-wide, and what isn't

The volume and the class belong to the cluster; the claim belongs to a namespace. `kubectl get` shows it:

```bash
kubectl get pvc -n kube-system
kubectl get pv -n kube-system
```

```text
No resources found in kube-system namespace.
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      CLAIM   STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Available           local-storage   <unset>                          1m
```

The claim isn't in `kube-system`. The volume shows up whatever namespace you ask for, because it isn't in any: `-n` is ignored. A claim in any namespace could be bound to it, if it matched.

## Leave them running

Don't delete anything: [Mounting Volumes in Pods](mounting-volumes.md) mounts `local-volume-claim` in a Pod, and you'll watch it bind. To start over, delete all three, in reverse order:

```bash
kubectl delete -f /tmp/volumes/local-vol-claim.yaml
kubectl delete -f /tmp/volumes/local-vol-example.yaml
kubectl delete -f /tmp/volumes/local-storage-class.yaml
```

## Best practices

- **Create the directory before the volume.** Kubernetes doesn't check it, and the mistake shows up later, in a Pod that won't start.
- **Use `WaitForFirstConsumer` for `local` volumes.** A `Pending` claim with a `WaitForFirstConsumer` event is working as designed.
- **Treat `capacity` on a `local` volume as a label, not a limit.** Watch the disk yourself.
- **Set `storageClassName` on both sides**, the volume and the claim, so they only match each other on purpose.

---

[← Introduction to Persistent Volume Claims](introduction-to-pvcs.md) · [↑ Contents](../../README.md) · [Mounting Volumes in Pods →](mounting-volumes.md)
