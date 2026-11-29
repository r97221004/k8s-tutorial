# Mounting Volumes in Pods

> Mount a claim into a Pod, write to it, and see the data outlive the Pod.

---

[Creating PVs and PVCs](creating-pvs-pvcs.md) left a volume, `local-volume`, that's `Available`, and a claim, `local-volume-claim`, that's `Pending`, waiting for its first consumer. In this chapter you'll be that consumer: a Pod that mounts the claim. You'll watch the claim bind, write a file, and then do what deleted the data in [Working with emptyDir](emptydir.md#5-a-new-pod-gets-a-new-empty-one): delete the Pod, and create it again.

## Before you start

You need the StorageClass, the volume, and the claim from [Creating PVs and PVCs](creating-pvs-pvcs.md), still there:

```bash
kubectl get pv local-volume
kubectl get pvc local-volume-claim
```

```text
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      CLAIM   STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Available           local-storage   <unset>                          12m
NAME                 STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-claim   Pending                                      local-storage   <unset>                 10m
```

Copy this chapter's two manifests next to the others:

```bash
cp manifests/volumes/local-vol-pod.yaml manifests/volumes/local-vol-pod-2.yaml /tmp/volumes/
```

## 1. A Pod that names the claim

[`local-vol-pod.yaml`](../../manifests/volumes/local-vol-pod.yaml) is one busybox container, which runs as `root`, so it can write to the node directory from [Creating PVs and PVCs](creating-pvs-pvcs.md#before-you-start):

```yaml
spec:
  containers:
    - name: local-vol
      image: busybox:1.36
      command: ["sh", "-c", "sleep 3600"]
      ...
      volumeMounts:
        - name: local-volume
          mountPath: /mnt/local
  volumes:
    - name: local-volume
      persistentVolumeClaim:
        claimName: local-volume-claim   # from Creating PVs and PVCs
```

The two halves from [Introduction to Volumes](introduction-to-volumes.md#1-two-halves-volumes-and-volumemounts), as before. Only the type is new: `persistentVolumeClaim`, with the claim's name. Nothing here says `local`, `node-1`, or `/mnt/disks/local1`. The Pod doesn't know where its storage is; the claim and the volume do.

## 2. The claim binds

Create the Pod:

```bash
kubectl apply -f /tmp/volumes/local-vol-pod.yaml
kubectl wait --for=condition=Ready pod/local-volume-pod --timeout=60s
kubectl get pod local-volume-pod -o wide
```

`kubectl wait` returns once the Pod is ready. Before that, the claim has to bind and the volume has to be mounted, so for a few seconds the Pod is `Pending`, then `ContainerCreating`.

```text
pod/local-volume-pod created
pod/local-volume-pod condition met
NAME               READY   STATUS    RESTARTS   AGE   IP            NODE     NOMINATED NODE   READINESS GATES
local-volume-pod   1/1     Running   0          6s    10.244.0.41   node-1   <none>           <none>
```

The scheduler had to put it on `node-1`, the node the volume's `nodeAffinity` names. With one node there was no other choice, but on a bigger cluster this is where `WaitForFirstConsumer` matters: the node was picked with the Pod and the volume in mind together.

Now the claim, and the volume:

```bash
kubectl get pvc local-volume-claim
kubectl get pv local-volume
```

```text
NAME                 STATUS   VOLUME         CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-claim   Bound    local-volume   1Gi        RWO            local-storage   <unset>                 11m
NAME           CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS   CLAIM                        STORAGECLASS    VOLUMEATTRIBUTESCLASS   REASON   AGE
local-volume   1Gi        RWO            Retain           Bound    default/local-volume-claim   local-storage   <unset>                          13m
```

Both are `Bound`, to each other. The claim's `VOLUME` is `local-volume`; the volume's `CLAIM` is `default/local-volume-claim`, with the namespace, since the volume itself has none. From now on, no other claim can have this volume, [even after this Pod is gone](introduction-to-pvcs.md#2-one-claim-one-volume).

`kubectl describe` shows who's using the claim:

```bash
kubectl describe pvc local-volume-claim | grep 'Used By'
```

```text
Used By:       local-volume-pod
```

## 3. Write to it

Write a file from inside the Pod:

```bash
kubectl exec local-volume-pod -- sh -c 'echo "written by the first Pod" > /mnt/local/hello.txt'
```

On the node, it's in the directory you made, not somewhere under `/var/lib/kubelet` as with [`emptyDir`](emptydir.md#3-where-it-is-on-the-node):

```bash
ls -l /mnt/disks/local1
cat /mnt/disks/local1/hello.txt
```

```text
total 4
-rw-r--r-- 1 root root 25 Nov 29 10:20 hello.txt
written by the first Pod
```

`/mnt/local` in the container and `/mnt/disks/local1` on the node are the same directory. Anyone with a shell on the node can read it, and back it up.

## 4. Delete the Pod, keep the data

Delete the Pod:

```bash
kubectl delete pod local-volume-pod
```

It takes about 30 seconds, for the same reason as in [Working with emptyDir](emptydir.md#5-a-new-pod-gets-a-new-empty-one): the container's main process is PID 1, with no handler for `SIGTERM`, so it sits out the grace period. Then look at what's left:

```bash
kubectl get pvc local-volume-claim
cat /mnt/disks/local1/hello.txt
```

```text
NAME                 STATUS   VOLUME         CAPACITY   ACCESS MODES   STORAGECLASS    VOLUMEATTRIBUTESCLASS   AGE
local-volume-claim   Bound    local-volume   1Gi        RWO            local-storage   <unset>                 13m
written by the first Pod
```

The Pod is gone, but the claim is still `Bound` to the volume, and the file is still on the node. Deleting a Pod never touches its claim: the claim belongs to the namespace, not to the Pod. Nothing uses it now:

```bash
kubectl describe pvc local-volume-claim | grep 'Used By'
```

```text
Used By:       <none>
```

Create the Pod again, from the same file, wait for it, and read the file from the new one:

```bash
kubectl apply -f /tmp/volumes/local-vol-pod.yaml
kubectl wait --for=condition=Ready pod/local-volume-pod --timeout=60s
kubectl exec local-volume-pod -- cat /mnt/local/hello.txt
```

```text
pod/local-volume-pod created
pod/local-volume-pod condition met
written by the first Pod
```

A new Pod, with a new container, and the same data. Add to it, to see it's writable as before:

```bash
kubectl exec local-volume-pod -- sh -c 'echo "written by the recreated Pod" >> /mnt/local/hello.txt'
kubectl exec local-volume-pod -- cat /mnt/local/hello.txt
```

```text
written by the first Pod
written by the recreated Pod
```

That's the difference from `emptyDir`. Its data followed the Pod, and went with it. This data follows the claim: any Pod that mounts `local-volume-claim` gets it, as long as the claim exists.

## 5. Two Pods, one claim

A claim isn't reserved for one Pod. [`local-vol-pod-2.yaml`](../../manifests/volumes/local-vol-pod-2.yaml) is the same Pod, named `local-volume-pod-2`, and it names the same claim. Start it, while the first one is still running:

```bash
kubectl apply -f /tmp/volumes/local-vol-pod-2.yaml
kubectl wait --for=condition=Ready pod/local-volume-pod-2 --timeout=60s
kubectl get pod local-volume-pod local-volume-pod-2 -o wide
```

```text
pod/local-volume-pod-2 created
pod/local-volume-pod-2 condition met
NAME                 READY   STATUS    RESTARTS   AGE   IP            NODE     NOMINATED NODE   READINESS GATES
local-volume-pod     1/1     Running   0          2m    10.244.0.42   node-1   <none>           <none>
local-volume-pod-2   1/1     Running   0          5s    10.244.0.43   node-1   <none>           <none>
```

Both run, on the same node. The claim lists them both:

```bash
kubectl describe pvc local-volume-claim | grep -A 1 'Used By'
```

```text
Used By:       local-volume-pod
               local-volume-pod-2
```

Write from the second Pod, and read from the first:

```bash
kubectl exec local-volume-pod-2 -- sh -c 'echo "written by local-volume-pod-2" >> /mnt/local/hello.txt'
kubectl exec local-volume-pod -- cat /mnt/local/hello.txt
```

```text
written by the first Pod
written by the recreated Pod
written by local-volume-pod-2
```

It's one directory, mounted read-write in two Pods at once, as with the two containers in [Working with emptyDir](emptydir.md#2-write-in-one-container-read-in-the-other), but across Pods.

Why is that allowed, with `ReadWriteOnce`? Because, as [Introduction to Persistent Volume Claims](introduction-to-pvcs.md#4-access-modes) warned, it means one **node**, not one Pod. Both Pods are on `node-1`, so the volume is mounted on one node. On a bigger cluster:

- **With this `local` volume**, the second Pod would still go to `node-1`: its `nodeAffinity` leaves no other choice.
- **With a cloud disk that's `ReadWriteOnce`**, a second Pod scheduled to another node would stay in `ContainerCreating`, with a `Multi-Attach error` event: the disk is attached to the first node, and can't be attached to two.
- **With `ReadWriteOncePod`**, the second Pod wouldn't start at all, even on the same node.

Sharing works, but the Pods have to agree on who writes what: nothing stops two of them writing the same file at once. It's also what a Deployment with several replicas and one claim gets: every replica sees the same files. That's fine for files that are only read, but wrong for, say, a database, where each instance needs its own. Giving each Pod a claim of its own is what [StatefulSets](../statefulsets/introduction-to-statefulsets.md) are for.

## Clean up

Delete both Pods, but keep the claim and the volume:

```bash
kubectl delete -f /tmp/volumes/local-vol-pod.yaml -f /tmp/volumes/local-vol-pod-2.yaml
```

[Deleting PVs and PVCs](deleting-pvs-pvcs.md) deletes them, and shows what happens to `hello.txt` when it does.

## Best practices

- **Name the claim, not the storage.** A Pod that only knows a claim's name works the same whatever is behind it: a node directory here, a cloud disk elsewhere.
- **Expect the scheduler to follow the volume.** A Pod that mounts a `local` volume can only run on that volume's node; if that node can't take it, the Pod stays `Pending`.
- **Share a claim between Pods only for data they can share.** `ReadWriteOnce` lets every Pod on the node write; give each Pod its own claim when each needs its own data.
- **Check `Used By` before you change a claim.** `kubectl describe pvc` lists the Pods that depend on it.
- **Keep the data's owner in mind.** The files are written with the container's user ID; an app that runs as another user may not be able to read or write them.

---

[← Creating PVs and PVCs](creating-pvs-pvcs.md) · [↑ Contents](../../README.md) · [Deleting PVs and PVCs →](deleting-pvs-pvcs.md)
