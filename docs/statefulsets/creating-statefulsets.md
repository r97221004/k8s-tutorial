# Creating a StatefulSet

> Prepare PersistentVolumes, create a StatefulSet, and see each Pod keep its name and its data.

---

[Introduction to StatefulSets](introduction-to-statefulsets.md) said a StatefulSet gives each Pod a stable name, its own claim, and a place in an order. In this chapter you'll see all three. You'll make three `local` volumes by hand, as in [Creating PVs and PVCs](../volumes/creating-pvs-pvcs.md), then a StatefulSet with two replicas that claims two of them. Then you'll delete a Pod, scale up, and scale up once more than the volumes allow.

## Before you start

You need a running cluster, and a shell on the node.

The volumes are `local` directories on the node, one per volume. Make all three:

```bash
sudo mkdir -p /mnt/disks/ss-0 /mnt/disks/ss-1 /mnt/disks/ss-2
```

Copy this chapter's manifests, and put your node's hostname into the volumes, as in [Creating PVs and PVCs](../volumes/creating-pvs-pvcs.md#before-you-start). The `local-storage` StorageClass comes from Part 9; [Deleting PVs and PVCs](../volumes/deleting-pvs-pvcs.md#clean-up) deleted it, so copy it too:

```bash
mkdir -p /tmp/statefulsets
cp manifests/volumes/local-storage-class.yaml manifests/statefulsets/pvs.yaml \
   manifests/statefulsets/stateful-set.yaml /tmp/statefulsets/
NODE_HOSTNAME=$(kubectl get nodes -o jsonpath='{.items[0].metadata.labels.kubernetes\.io/hostname}')
sed -i "s/- node-1/- $NODE_HOSTNAME/" /tmp/statefulsets/pvs.yaml
grep -A 7 'nodeAffinity:' /tmp/statefulsets/pvs.yaml   # check: your node's hostname, three times
```

```text
  nodeAffinity:
    required:
      nodeSelectorTerms:
        - matchExpressions:
            - key: kubernetes.io/hostname
              operator: In
              values:
                - node-1
--
  nodeAffinity:
    required:
      nodeSelectorTerms:
        - matchExpressions:
            - key: kubernetes.io/hostname
              operator: In
              values:
                - node-1
--
  nodeAffinity:
    required:
      nodeSelectorTerms:
        - matchExpressions:
            - key: kubernetes.io/hostname
              operator: In
              values:
                - node-1
```

[Dynamic Provisioning](../volumes/dynamic-provisioning.md#leave-it-installed) left `local-path` as the default class. That's fine here: the StatefulSet's claims name `local-storage`, so the provisioner leaves them alone.

## 1. Three volumes, made by hand

[`pvs.yaml`](../../manifests/statefulsets/pvs.yaml) holds three PersistentVolumes, `ss-0`, `ss-1`, and `ss-2`, separated by `---`. Each is the `local` volume from [Creating PVs and PVCs](../volumes/creating-pvs-pvcs.md#2-the-persistentvolume), at 128Mi, in its own directory:

```yaml
apiVersion: v1
kind: PersistentVolume
metadata:
  name: ss-0
spec:
  capacity:
    storage: 128Mi
  accessModes:
    - ReadWriteOnce
  storageClassName: local-storage
  local:
    path: /mnt/disks/ss-0          # must already exist on the node
  nodeAffinity:
    ...                            # node-1, as before
---
# ss-1 and ss-2: the same, with their own name and path
```

Create the StorageClass, then the volumes:

```bash
kubectl apply -f /tmp/statefulsets/local-storage-class.yaml
kubectl apply -f /tmp/statefulsets/pvs.yaml
kubectl get pv
```

```text
storageclass.storage.k8s.io/local-storage created
persistentvolume/ss-0 created
persistentvolume/ss-1 created
persistentvolume/ss-2 created
NAME   CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      CLAIM   STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
ss-0   128Mi      RWO            Retain           Available           local-storage   <unset>                          3s
ss-1   128Mi      RWO            Retain           Available           local-storage   <unset>                          3s
ss-2   128Mi      RWO            Retain           Available           local-storage   <unset>                          3s
```

Three volumes, all `Available`. The StatefulSet will start with two replicas, so one is spare.

## 2. The StatefulSet

[`stateful-set.yaml`](../../manifests/statefulsets/stateful-set.yaml):

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: local-sts
spec:
  serviceName: local-sts            # a headless Service of this name gives the Pods DNS names
  replicas: 2
  selector:
    matchLabels:
      app: local-sts
  template:
    metadata:
      labels:
        app: local-sts
    spec:
      containers:
        - name: local-sts
          image: busybox:1.36
          command: ["sh", "-c", "sleep 3600"]
          ...
          volumeMounts:
            - name: local-volume
              mountPath: /mnt/local
  volumeClaimTemplates:             # one claim per Pod, made from this
    - metadata:
        name: local-volume
      spec:
        accessModes:
          - ReadWriteOnce
        storageClassName: local-storage
        resources:
          requests:
            storage: 128Mi
```

Most of it looks like a [Deployment](../replicasets-deployments/introduction-to-deployments.md): `replicas`, a `selector`, and a Pod `template` whose labels match it. Two parts are new:

- **`serviceName`** names the headless Service that gives each Pod a DNS name. This chapter doesn't create one: the StatefulSet runs fine without it, but its Pods have no DNS names. [Headless Services](headless-services.md) adds one, to another StatefulSet, and uses the names.
- **`volumeClaimTemplates`** is a list of claims, written like the claim in [Creating PVs and PVCs](../volumes/creating-pvs-pvcs.md#3-the-persistentvolumeclaim), but without the `apiVersion` and `kind`. The StatefulSet makes one claim from it for each Pod. The container mounts it by the template's name, `local-volume`, the way a Pod usually names a volume in `spec.volumes`: there's no `volumes` section here at all.

The template names its class, `local-storage`, so the default class from [Dynamic Provisioning](../volumes/dynamic-provisioning.md#5-the-default-class) never gets a say.

## 3. Pods, one at a time

Create the StatefulSet, and watch its Pods:

```bash
kubectl apply -f /tmp/statefulsets/stateful-set.yaml
kubectl get pods -l app=local-sts -w
```

```text
NAME          READY   STATUS              RESTARTS   AGE
local-sts-0   0/1     Pending             0          0s
local-sts-0   0/1     Pending             0          1s
local-sts-0   0/1     ContainerCreating   0          1s
local-sts-0   1/1     Running             0          3s
local-sts-1   0/1     Pending             0          0s
local-sts-1   0/1     Pending             0          1s
local-sts-1   0/1     ContainerCreating   0          1s
local-sts-1   1/1     Running             0          3s
```

Press Ctrl+C. The names are `local-sts-0` and `local-sts-1`: the StatefulSet's name and an ordinal, nothing random. And `local-sts-1` didn't appear until `local-sts-0` was `Running` and ready, as [the ordering](introduction-to-statefulsets.md#3-pods-in-order) said.

`kubectl get sts` sums it up:

```bash
kubectl get sts local-sts
```

```text
NAME        READY   AGE
local-sts   2/2     20s
```

## 4. A claim for each Pod

The StatefulSet made the claims too:

```bash
kubectl get pvc
```

```text
NAME                       STATUS   VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-0   Bound    ss-1     128Mi      RWO            local-storage   <unset>                 30s
local-volume-local-sts-1   Bound    ss-0     128Mi      RWO            local-storage   <unset>                 27s
```

Each is named `<template name>-<pod name>`: `local-volume-local-sts-0` for `local-sts-0`, `local-volume-local-sts-1` for `local-sts-1`. Each is bound to its own volume.

Look at which volume, though. Yours may differ, but nothing makes `local-sts-0` get `ss-0`. The claims are matched to volumes as any claim is, [by size, access mode and class](../volumes/introduction-to-pvcs.md#2-one-claim-one-volume), and all three volumes match equally. The names `ss-0`, `ss-1`, `ss-2` are only names. What the StatefulSet keeps stable is the claim; once a claim is bound, it keeps its volume.

If a volume has to go to one particular Pod, say because it already holds that Pod's data, you can reserve it. The claim names are predictable, so a volume can name its claim before the claim exists, with `claimRef`:

```yaml
spec:
  claimRef:                         # only this claim can be bound to this volume
    namespace: default
    name: local-volume-local-sts-0
```

A `selector` in the claim template can't do this: every Pod's claim gets the same template, so every claim would match the same volumes.

```bash
kubectl get pv
```

```text
NAME   CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      CLAIM                              STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
ss-0   128Mi      RWO            Retain           Bound       default/local-volume-local-sts-1   local-storage   <unset>                          1m
ss-1   128Mi      RWO            Retain           Bound       default/local-volume-local-sts-0   local-storage   <unset>                          1m
ss-2   128Mi      RWO            Retain           Available                                      local-storage   <unset>                          1m
```

Two `Bound`, and one still `Available`, for the next Pod.

## 5. Each Pod, its own data

Have each Pod write its name, and the time, to its volume:

```bash
for i in 0 1; do
  kubectl exec local-sts-$i -- sh -c 'echo "$(hostname) wrote this at $(date +%T)" > /mnt/local/whoami.txt'
done
```

A Pod's `hostname` is its name. On the node, see where each file went:

```bash
for d in /mnt/disks/ss-*; do echo "$d: $(cat $d/whoami.txt 2>/dev/null)"; done
```

```text
/mnt/disks/ss-0: local-sts-1 wrote this at 10:42:07
/mnt/disks/ss-1: local-sts-0 wrote this at 10:42:06
/mnt/disks/ss-2:
```

Each Pod wrote to its own volume, matching the claims in section 4. No data is shared, unlike the two Pods on one claim in [Mounting Volumes in Pods](../volumes/mounting-volumes.md#5-two-pods-one-claim).

## 6. A deleted Pod comes back as itself

Delete `local-sts-1`:

```bash
kubectl delete pod local-sts-1
kubectl rollout status sts/local-sts --timeout=90s
kubectl get pods -l app=local-sts
```

`kubectl rollout status` waits until every replica the StatefulSet wants is ready again. Unlike `kubectl wait` on one Pod, it doesn't fail if the new Pod hasn't been created yet.

```text
pod "local-sts-1" deleted
Waiting for 1 pods to be ready...
statefulset rolling update complete 2 pods at revision local-sts-6c8d7f9b4c...
NAME          READY   STATUS    RESTARTS   AGE
local-sts-0   1/1     Running   0          3m
local-sts-1   1/1     Running   0          4s
```

The delete takes about 30 seconds, as in [Working with emptyDir](../volumes/emptydir.md#5-a-new-pod-gets-a-new-empty-one). Then the StatefulSet makes a new Pod, with the same name: `local-sts-1`, `AGE` 4s. A Deployment would have made one with a new random name.

The new Pod mounts the same claim, so it finds the old Pod's file:

```bash
kubectl exec local-sts-1 -- cat /mnt/local/whoami.txt
```

```text
local-sts-1 wrote this at 10:42:07
```

That's the time from section 5, written by the Pod that's now gone. Same name, same claim, same data: to anything that talks to it, `local-sts-1` never changed.

## 7. Scale up, and use the spare volume

```bash
kubectl scale sts local-sts --replicas=3
kubectl rollout status sts/local-sts --timeout=90s
kubectl get pvc
```

```text
statefulset.apps/local-sts scaled
Waiting for 1 pods to be ready...
statefulset rolling update complete 3 pods at revision local-sts-6c8d7f9b4c...
NAME                       STATUS   VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-0   Bound    ss-1     128Mi      RWO            local-storage   <unset>                 4m
local-volume-local-sts-1   Bound    ss-0     128Mi      RWO            local-storage   <unset>                 4m
local-volume-local-sts-2   Bound    ss-2     128Mi      RWO            local-storage   <unset>                 6s
```

A new Pod, `local-sts-2`, with a new claim, `local-volume-local-sts-2`, bound to the last volume left, `ss-2`.

## 8. Scale past the volumes

There are no `Available` volumes now. Ask for one more Pod:

```bash
kubectl scale sts local-sts --replicas=4
sleep 5
kubectl get pod local-sts-3
kubectl get pvc local-volume-local-sts-3
kubectl describe pod local-sts-3 | grep -o "didn't find available persistent volumes to bind"
```

```text
statefulset.apps/local-sts scaled
NAME          READY   STATUS    RESTARTS   AGE
local-sts-3   0/1     Pending   0          5s
NAME                       STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-3   Pending                                      local-storage   <unset>                 5s
didn't find available persistent volumes to bind
```

The StatefulSet made the Pod and its claim, as always. But with static provisioning, someone has to make the volume, and nobody has. `local-sts-3` stays `Pending` until a fourth volume appears. That's the cost of making volumes by hand: every new replica needs one prepared first. [StatefulSets with Dynamic Provisioning](statefulsets-dynamic-provisioning.md) removes it.

## 9. Scale down, and the claims stay

Go back to two replicas:

```bash
kubectl scale sts local-sts --replicas=2
```

The StatefulSet removes the highest ordinals first: `local-sts-3`, then `local-sts-2`, which takes about 30 seconds. Then:

```bash
kubectl get pods -l app=local-sts
kubectl get pvc
```

```text
NAME          READY   STATUS    RESTARTS   AGE
local-sts-0   1/1     Running   0          6m
local-sts-1   1/1     Running   0          3m
NAME                       STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-0   Bound     ss-1     128Mi      RWO            local-storage   <unset>                 6m
local-volume-local-sts-1   Bound     ss-0     128Mi      RWO            local-storage   <unset>                 6m
local-volume-local-sts-2   Bound     ss-2     128Mi      RWO            local-storage   <unset>                 2m
local-volume-local-sts-3   Pending                                      local-storage   <unset>                 1m
```

Two Pods, but four claims. As [Introduction to StatefulSets](introduction-to-statefulsets.md#4-what-stays-when-pods-go) said, scaling down doesn't delete claims. `local-volume-local-sts-2` is still bound to `ss-2`, so scaling back to 3 would give the new `local-sts-2` its old data back.

## Clean up

Delete the StatefulSet, which takes its Pods with it, but not its claims:

```bash
kubectl delete -f /tmp/statefulsets/stateful-set.yaml
kubectl get pvc
```

The four claims are still listed. Delete them by name, then the volumes, which are `Released` but kept by `Retain`, then the class and the directories:

```bash
kubectl delete pvc local-volume-local-sts-0 local-volume-local-sts-1 \
  local-volume-local-sts-2 local-volume-local-sts-3
kubectl delete -f /tmp/statefulsets/pvs.yaml
kubectl delete -f /tmp/statefulsets/local-storage-class.yaml
sudo rm -rf /mnt/disks/ss-0 /mnt/disks/ss-1 /mnt/disks/ss-2
rm -rf /tmp/statefulsets
```

## Best practices

- **Prepare a volume for every replica, before you scale**, when you provision by hand. A replica without one stays `Pending`.
- **Don't count on a claim getting a particular volume.** Matching volumes are interchangeable. If one must go to one Pod, reserve it with a `claimRef` naming that Pod's claim, or use dynamic provisioning.
- **Delete leftover claims yourself, on purpose.** Scaling down and deleting the StatefulSet both leave them behind, still holding their volumes.
- **Mount `volumeClaimTemplates` by name.** There's no `volumes` entry for them; the container's `volumeMounts` name the template.

---

[← Introduction to StatefulSets](introduction-to-statefulsets.md) · [↑ Contents](../../README.md) · [StatefulSets with Dynamic Provisioning →](statefulsets-dynamic-provisioning.md)
