# Deleting PVs and PVCs

> What happens to the data when a claim or a volume is deleted, and how the reclaim policy decides.

---

[Mounting Volumes in Pods](mounting-volumes.md) showed that deleting a Pod leaves its claim, its volume, and its files alone. This chapter deletes the next two layers down: first the claim, then the volume. Along the way you'll see:

- that Kubernetes won't delete a claim, or a volume, while something still uses it;
- what [the reclaim policy](introduction-to-pvcs.md#5-when-the-claim-is-deleted-the-reclaim-policy) `Retain` does when the claim goes;
- why a `Released` volume can't simply be claimed again, and how to hand it over by hand.

## Before you start

You need the claim and the volume from [Mounting Volumes in Pods](mounting-volumes.md), bound to each other, with no Pods using them, and the three lines in `hello.txt`:

```bash
kubectl get pvc local-volume-claim
cat /mnt/disks/local1/hello.txt
```

```text
NAME                 STATUS   VOLUME         CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-claim   Bound    local-volume   1Gi        RWO            local-storage   <unset>                 30m
written by the first Pod
written by the recreated Pod
written by local-volume-pod-2
```

The manifests are in `/tmp/volumes`, from [Creating PVs and PVCs](creating-pvs-pvcs.md#before-you-start).

## 1. A claim in use isn't deleted

Start a Pod on the claim again, then try to delete the claim from under it:

```bash
kubectl apply -f /tmp/volumes/local-vol-pod.yaml
kubectl wait --for=condition=Ready pod/local-volume-pod --timeout=60s
kubectl delete pvc local-volume-claim --wait=false
kubectl get pvc local-volume-claim
```

```text
pod/local-volume-pod created
pod/local-volume-pod condition met
persistentvolumeclaim "local-volume-claim" deleted
NAME                 STATUS        VOLUME         CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-claim   Terminating   local-volume   1Gi        RWO            local-storage   <unset>                 31m
```

`deleted`, says `kubectl`, but the claim is still there, `Terminating`. Without `--wait=false`, `kubectl delete` would have sat there waiting for it. A **finalizer** holds it back:

```bash
kubectl describe pvc local-volume-claim | grep Finalizers
```

```text
Finalizers:    [kubernetes.io/pvc-protection]
```

A finalizer is a note on an object that says "don't remove this yet". Kubernetes puts `pvc-protection` on every claim, and only takes it off when no Pod uses the claim. Until then, the claim is marked for deletion, but it stays, and it stays bound. The Pod doesn't notice; it can still write:

```bash
kubectl exec local-volume-pod -- sh -c 'echo "written while the claim was Terminating" >> /mnt/local/hello.txt'
```

Delete the Pod, which takes about 30 seconds, as before. Then the claim goes too:

```bash
kubectl delete -f /tmp/volumes/local-vol-pod.yaml
kubectl get pvc
```

```text
pod "local-volume-pod" deleted
No resources found in default namespace.
```

Without this protection, deleting a claim could pull the storage out from under a running app.

## 2. `Retain`: the volume is `Released`

The claim is gone. The volume isn't:

```bash
kubectl get pv local-volume
```

```text
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS     CLAIM                        STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Released   default/local-volume-claim   local-storage   <unset>                          35m
```

`RECLAIM POLICY` is `Retain`, so when the claim was deleted, Kubernetes kept the volume, and its data:

```bash
cat /mnt/disks/local1/hello.txt
```

```text
written by the first Pod
written by the recreated Pod
written by local-volume-pod-2
written while the claim was Terminating
```

`STATUS` is `Released`, and `CLAIM` still names the claim that's gone. Released isn't the same as `Available`, as the next section shows.

## 3. A `Released` volume isn't claimed again

Create the claim again, with the same name and the same spec, and a Pod that uses it:

```bash
kubectl apply -f /tmp/volumes/local-vol-claim.yaml -f /tmp/volumes/local-vol-pod.yaml
sleep 5
kubectl get pod local-volume-pod
kubectl describe pod local-volume-pod | grep -o "didn't find available persistent volumes to bind"
```

```text
persistentvolumeclaim/local-volume-claim created
pod/local-volume-pod created
NAME               READY   STATUS    RESTARTS   AGE
local-volume-pod   0/1     Pending   0          5s
didn't find available persistent volumes to bind
```

The Pod is `Pending`. The `grep` picks out the part of its `FailedScheduling` event that matters; the whole message is longer, and its wording varies between versions. The scheduler found no volume for the Pod's claim. The only one there is `Released`, and a `Released` volume isn't offered to anyone. It still holds a reference to the claim it belonged to, in `spec.claimRef`, and that reference includes the old claim's UID:

```bash
kubectl get pv local-volume -o jsonpath='{.spec.claimRef.name}  {.spec.claimRef.uid}{"\n"}'
kubectl get pvc local-volume-claim -o jsonpath='{.metadata.name}  {.metadata.uid}{"\n"}'
```

```text
local-volume-claim  0b8e5c1a-3f2d-4e6b-9a7c-5d1e2f3a4b5c
local-volume-claim  7d4f2a9e-1c3b-4a5d-8e6f-9b0c1d2e3f4a
```

Same name, different UID: to Kubernetes, the new claim is a different object, which happens to have the same name. That's the point of `Retain`: the old claim's data could belong to someone else, so Kubernetes won't hand it to whoever asks next. An admin has to decide.

## 4. Hand it over by hand

An admin has two choices for a `Released` volume:

- **Clean it up**: wipe the data, and delete the volume, or create it again.
- **Reuse it, data and all**: remove the old `claimRef`, so the volume is `Available` again.

Here the data is ours, so reuse it. Remove the reference:

```bash
kubectl patch pv local-volume --type json -p '[{"op": "remove", "path": "/spec/claimRef"}]'
kubectl wait --for=condition=Ready pod/local-volume-pod --timeout=60s
kubectl get pv local-volume
```

```text
persistentvolume/local-volume patched
pod/local-volume-pod condition met
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS   CLAIM                        STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Bound    default/local-volume-claim   local-storage   <unset>                          38m
```

The volume was `Available` for a moment, then the waiting claim got it, and the Pod was scheduled. The new Pod, on the new claim, finds the old data:

```bash
kubectl exec local-volume-pod -- cat /mnt/local/hello.txt
```

```text
written by the first Pod
written by the recreated Pod
written by local-volume-pod-2
written while the claim was Terminating
```

That's how data in a `Retain` volume moves from one claim to another. Don't do it with a volume you didn't write: you'd be handing one app's data to another.

## 5. Deleting the volume

A volume has a finalizer too, `kubernetes.io/pv-protection`, which keeps it while a claim is bound to it. Try to delete the volume first:

```bash
kubectl delete pv local-volume --wait=false
kubectl get pv local-volume
```

```text
persistentvolume "local-volume" deleted
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS        CLAIM                        STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Terminating   default/local-volume-claim   local-storage   <unset>                          39m
```

`Terminating`, and still bound. Delete the Pod and the claim, and it goes:

```bash
kubectl delete -f /tmp/volumes/local-vol-pod.yaml -f /tmp/volumes/local-vol-claim.yaml
kubectl get pv
```

```text
pod "local-volume-pod" deleted
persistentvolumeclaim "local-volume-claim" deleted
No resources found
```

The volume object is gone. The files aren't:

```bash
cat /mnt/disks/local1/hello.txt
```

```text
written by the first Pod
written by the recreated Pod
written by local-volume-pod-2
written while the claim was Terminating
```

Deleting a PersistentVolume deletes the Kubernetes object that describes the storage, not the storage itself. With `Retain`, nothing ever touches the directory: it's yours to clean up.

The order matters, in real use: Pods first, then claims, then volumes. Each protection holds the next layer down until the one above is gone.

## 6. The other policies

This chapter only used `Retain`, the default for a volume made by hand. The others:

- **`Delete`** removes the volume, and the storage behind it, as soon as its claim is deleted: the cloud disk, say, with its data. It's the default for volumes a provisioner creates, and you'll see it in [Dynamic Provisioning](dynamic-provisioning.md). It needs something that knows how to delete the storage. On this cluster, a `local` volume has nothing like that: with `Delete`, it would most likely be left `Failed` when its claim went, and you'd still clean up by hand. Clusters that run a provisioner for local disks are different, since it does the cleanup.
- **`Recycle`** is deprecated. It wiped the files and offered the volume again. Dynamic provisioning replaces it.

A volume's policy can be changed while it exists. Before deleting a claim whose volume has `Delete`, if you want to keep the data, switch the volume to `Retain` first:

```bash
kubectl patch pv <volume> -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
```

## Clean up

Delete the StorageClass, the directory on the node, and the copies of the manifests:

```bash
kubectl delete -f /tmp/volumes/local-storage-class.yaml
sudo rm -rf /mnt/disks/local1
rm -rf /tmp/volumes
```

## Best practices

- **Delete in order: Pods, then claims, then volumes.** The finalizers enforce it anyway; deleting in order means nothing sits in `Terminating`.
- **Read `RECLAIM POLICY` before you delete a claim.** With `Delete`, the data goes with it. Switch the volume to `Retain` first if you need it.
- **Treat a `Released` volume as someone else's data.** Wipe it before you reuse it, unless you know whose it is.
- **Clean up `Retain` storage yourself.** Deleting the PersistentVolume leaves the disk or directory behind.

---

[← Mounting Volumes in Pods](mounting-volumes.md) · [↑ Contents](../../README.md) · [Dynamic Provisioning →](dynamic-provisioning.md)
