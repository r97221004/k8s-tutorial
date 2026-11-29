# StatefulSets with Dynamic Provisioning

> Let volumeClaimTemplates create a claim, and a volume, for every Pod.

---

[Creating a StatefulSet](creating-statefulsets.md) ended with `local-sts-3` stuck in `Pending`: the StatefulSet made its claim, but nobody had made a volume for it. With static provisioning, every replica needs a volume prepared first.

[Dynamic Provisioning](../volumes/dynamic-provisioning.md) installed a provisioner that makes volumes for claims. Put the two together, and a StatefulSet can grow without anyone preparing anything: each new Pod gets a claim from the template, and each claim gets a volume from the provisioner. In this chapter you'll change one line of the last chapter's StatefulSet, and see it scale to four replicas with no volumes made by hand.

## Before you start

You need the provisioner from [Dynamic Provisioning](../volumes/dynamic-provisioning.md#1-install-a-provisioner), still installed, and nothing left over from [Creating a StatefulSet](creating-statefulsets.md#clean-up):

```bash
kubectl get storageclass
kubectl get pv
kubectl get pvc
```

```text
NAME                   PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE
local-path (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   false                  2d
No resources found
No resources found in default namespace.
```

There are no node directories to make, and no hostnames to fill in: this chapter applies its manifest straight from the repo.

## 1. One line changes

[`stateful-set-dynamic.yaml`](../../manifests/statefulsets/stateful-set-dynamic.yaml) is the StatefulSet from the last chapter, with one difference, in the claim template:

```yaml
  volumeClaimTemplates:
    - metadata:
        name: local-volume
      spec:
        accessModes:
          - ReadWriteOnce
        storageClassName: local-path     # the provisioner from Dynamic Provisioning
        resources:
          requests:
            storage: 128Mi
```

`local-storage` had no provisioner, so its claims waited for volumes made by hand. `local-path` has one, so each claim gets a volume made for it.

`local-path` is the default class, so leaving `storageClassName` out would work too. Naming it is still better, as [Dynamic Provisioning](../volumes/dynamic-provisioning.md#best-practices) said: the template then gets the same class on any cluster, whatever its default is.

## 2. Two Pods, two volumes, nothing prepared

```bash
kubectl apply -f manifests/statefulsets/stateful-set-dynamic.yaml
kubectl rollout status sts/local-sts --timeout=120s
kubectl get pvc
kubectl get pv
```

```text
statefulset.apps/local-sts created
Waiting for 2 pods to be ready...
Waiting for 1 pods to be ready...
statefulset rolling update complete 2 pods at revision local-sts-5d9c7b8f6a...
NAME                       STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-0   Bound    pvc-8a1d4e2f-6b3c-4d5e-9f0a-1b2c3d4e5f60   128Mi      RWO            local-path     <unset>                 20s
local-volume-local-sts-1   Bound    pvc-2f7e9c1b-5a4d-4e3f-8b6c-7d8e9f0a1b2c   128Mi      RWO            local-path     <unset>                 12s
NAME                                       CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS   CLAIM                              STORAGECLASS   VOLUMEATTRIBUTESCLASS   REASON   AGE
pvc-2f7e9c1b-5a4d-4e3f-8b6c-7d8e9f0a1b2c   128Mi      RWO            Delete           Bound    default/local-volume-local-sts-1   local-path     <unset>                          10s
pvc-8a1d4e2f-6b3c-4d5e-9f0a-1b2c3d4e5f60   128Mi      RWO            Delete           Bound    default/local-volume-local-sts-0   local-path     <unset>                          18s
```

The same claims as last time, `local-volume-local-sts-0` and `local-volume-local-sts-1`, from the same template. But the volumes are new: `pvc-…`, made by the provisioner, one for each claim, at the size the template asked for. Their `RECLAIM POLICY` is `Delete`, from the class. It takes a little longer than with prepared volumes, because each Pod waits for its volume to be made before it starts, and the next Pod waits for that.

## 3. Scale past where static provisioning stopped

Last chapter, a fourth replica was stuck. Ask for four:

```bash
kubectl scale sts local-sts --replicas=4
kubectl rollout status sts/local-sts --timeout=120s
kubectl get pods -l app=local-sts
kubectl get pvc
```

```text
statefulset.apps/local-sts scaled
Waiting for 2 pods to be ready...
Waiting for 1 pods to be ready...
statefulset rolling update complete 4 pods at revision local-sts-5d9c7b8f6a...
NAME          READY   STATUS    RESTARTS   AGE
local-sts-0   1/1     Running   0          2m
local-sts-1   1/1     Running   0          2m
local-sts-2   1/1     Running   0          15s
local-sts-3   1/1     Running   0          7s
NAME                       STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-0   Bound    pvc-8a1d4e2f-6b3c-4d5e-9f0a-1b2c3d4e5f60   128Mi      RWO            local-path     <unset>                 2m
local-volume-local-sts-1   Bound    pvc-2f7e9c1b-5a4d-4e3f-8b6c-7d8e9f0a1b2c   128Mi      RWO            local-path     <unset>                 2m
local-volume-local-sts-2   Bound    pvc-5c3b2a1d-9e8f-4a7b-6c5d-4e3f2a1b0c9d   128Mi      RWO            local-path     <unset>                 15s
local-volume-local-sts-3   Bound    pvc-9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a   128Mi      RWO            local-path     <unset>                 7s
```

All four running, each with its own volume. On the node, the provisioner made a directory for each:

```bash
sudo ls /opt/local-path-provisioner
```

```text
pvc-2f7e9c1b-5a4d-4e3f-8b6c-7d8e9f0a1b2c_default_local-volume-local-sts-1
pvc-5c3b2a1d-9e8f-4a7b-6c5d-4e3f2a1b0c9d_default_local-volume-local-sts-2
pvc-8a1d4e2f-6b3c-4d5e-9f0a-1b2c3d4e5f60_default_local-volume-local-sts-0
pvc-9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a_default_local-volume-local-sts-3
```

Each directory name ends with its claim, so you can tell which Pod's data is where.

## 4. Each Pod still keeps its own data

Nothing about names or data changes with dynamic provisioning. Write a line from `local-sts-2`, delete it, and read the line from its replacement:

```bash
kubectl exec local-sts-2 -- sh -c 'echo "$(hostname) wrote this at $(date +%T)" > /mnt/local/whoami.txt'
kubectl delete pod local-sts-2
kubectl rollout status sts/local-sts --timeout=90s
kubectl exec local-sts-2 -- cat /mnt/local/whoami.txt
```

```text
pod "local-sts-2" deleted
statefulset rolling update complete 4 pods at revision local-sts-5d9c7b8f6a...
local-sts-2 wrote this at 14:05:31
```

The new `local-sts-2` mounted `local-volume-local-sts-2` again, and with it, the volume the provisioner made for it the first time. The provisioner only makes a volume for a new claim; a Pod that comes back to its claim gets the same one.

## 5. Scale down: `Delete`, but nothing is deleted

The volumes have `Delete` as their policy. Scale back to two, and see what that means:

```bash
kubectl scale sts local-sts --replicas=2
kubectl rollout status sts/local-sts --timeout=120s
kubectl get pvc
kubectl get pv
```

```text
statefulset.apps/local-sts scaled
statefulset rolling update complete 2 pods at revision local-sts-5d9c7b8f6a...
NAME                       STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-0   Bound    pvc-8a1d4e2f-6b3c-4d5e-9f0a-1b2c3d4e5f60   128Mi      RWO            local-path     <unset>                 5m
local-volume-local-sts-1   Bound    pvc-2f7e9c1b-5a4d-4e3f-8b6c-7d8e9f0a1b2c   128Mi      RWO            local-path     <unset>                 5m
local-volume-local-sts-2   Bound    pvc-5c3b2a1d-9e8f-4a7b-6c5d-4e3f2a1b0c9d   128Mi      RWO            local-path     <unset>                 3m
local-volume-local-sts-3   Bound    pvc-9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a   128Mi      RWO            local-path     <unset>                 3m
NAME                                       CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS   CLAIM                              STORAGECLASS   VOLUMEATTRIBUTESCLASS   REASON   AGE
pvc-2f7e9c1b-5a4d-4e3f-8b6c-7d8e9f0a1b2c   128Mi      RWO            Delete           Bound    default/local-volume-local-sts-1   local-path     <unset>                          5m
pvc-5c3b2a1d-9e8f-4a7b-6c5d-4e3f2a1b0c9d   128Mi      RWO            Delete           Bound    default/local-volume-local-sts-2   local-path     <unset>                          3m
pvc-8a1d4e2f-6b3c-4d5e-9f0a-1b2c3d4e5f60   128Mi      RWO            Delete           Bound    default/local-volume-local-sts-0   local-path     <unset>                          5m
pvc-9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a   128Mi      RWO            Delete           Bound    default/local-volume-local-sts-3   local-path     <unset>                          3m
```

Two Pods, four claims, four volumes, all still `Bound`. A reclaim policy decides what happens when a **claim** is deleted, and scaling down doesn't delete claims, as [Introduction to StatefulSets](introduction-to-statefulsets.md#4-what-stays-when-pods-go) said. So `Delete` hasn't done anything yet, and `local-sts-2`'s line is still on the node, ready for the next time the StatefulSet scales to three.

## 6. Delete the claims, and the data goes

Delete the StatefulSet. Its Pods go; its claims stay:

```bash
kubectl delete -f manifests/statefulsets/stateful-set-dynamic.yaml
kubectl get pvc -l app=local-sts
```

```text
statefulset.apps "local-sts" deleted
NAME                       STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
local-volume-local-sts-0   Bound    pvc-8a1d4e2f-6b3c-4d5e-9f0a-1b2c3d4e5f60   128Mi      RWO            local-path     <unset>                 6m
local-volume-local-sts-1   Bound    pvc-2f7e9c1b-5a4d-4e3f-8b6c-7d8e9f0a1b2c   128Mi      RWO            local-path     <unset>                 6m
local-volume-local-sts-2   Bound    pvc-5c3b2a1d-9e8f-4a7b-6c5d-4e3f2a1b0c9d   128Mi      RWO            local-path     <unset>                 4m
local-volume-local-sts-3   Bound    pvc-9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a   128Mi      RWO            local-path     <unset>                 4m
```

The claims carry the StatefulSet's selector labels, `app: local-sts`, so `-l` finds them all. That's also the easy way to delete them. This time, `Delete` acts:

```bash
kubectl delete pvc -l app=local-sts
until [ -z "$(kubectl get pv -o name)" ]; do sleep 2; done   # wait until no volumes are left
kubectl get pv
sudo ls /opt/local-path-provisioner
```

```text
persistentvolumeclaim "local-volume-local-sts-0" deleted
persistentvolumeclaim "local-volume-local-sts-1" deleted
persistentvolumeclaim "local-volume-local-sts-2" deleted
persistentvolumeclaim "local-volume-local-sts-3" deleted
No resources found
```

The loop checks every 2 seconds until `kubectl get pv` lists nothing: the provisioner deletes each directory with a short-lived Pod first, which takes a few seconds. Then the volumes and their directories are gone, and `ls` prints nothing. Compare [Creating a StatefulSet](creating-statefulsets.md#clean-up), where the hand-made volumes had `Retain`, and deleting the claims left them `Released`, with their files.

So with dynamic provisioning, the claim is what holds the data. Scaling down and deleting the StatefulSet are safe; deleting a claim is not.

## 7. Letting the StatefulSet delete its claims

You deleted the claims yourself. A StatefulSet can do it instead, with `persistentVolumeClaimRetentionPolicy`:

```yaml
spec:
  persistentVolumeClaimRetentionPolicy:
    whenDeleted: Delete   # delete all the claims when the StatefulSet is deleted
    whenScaled: Retain    # keep the claims of Pods removed by scaling down
```

Each field is `Retain`, the default, or `Delete`. The field is beta in Kubernetes 1.27 to 1.31, and on by default, so it works on this 1.30 cluster; it's stable from 1.32. On a cluster older than 1.27, it's ignored, and claims are always kept. With a class whose policy is `Delete`, as here, a `Delete` in either field deletes data too: the claim goes, so the volume goes. It's useful for test environments, where data shouldn't outlive the app. For anything you care about, leave both at `Retain`, and delete claims by hand, on purpose.

## Clean up

Section 6 deleted everything this chapter made. Keep the provisioner, and `local-path` as the default, for any chapter that needs storage later.

## Best practices

- **Use dynamic provisioning for StatefulSets that scale.** Each new replica gets a volume without anyone preparing one.
- **Name the class in the claim template.** The StatefulSet then gets the same storage on any cluster, whatever its default is.
- **Know that scaling down keeps data, and deleting claims doesn't.** With `Delete` as the class's policy, deleting a claim is deleting its data.
- **Find a StatefulSet's claims by its labels.** `kubectl get pvc -l <selector>` lists them, including ones whose Pods are gone.
- **Leave `persistentVolumeClaimRetentionPolicy` at `Retain` for real data.** Set `Delete` only where losing the data is the point.

---

[← Creating a StatefulSet](creating-statefulsets.md) · [↑ Contents](../../README.md) · [Headless Services →](headless-services.md)
