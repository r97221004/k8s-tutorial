# Dynamic Provisioning

> Install a StorageClass, and let claims create their own PersistentVolumes.

---

In the last three chapters, every volume was made by hand: a directory on the node, then a PersistentVolume for it, then a claim. That's [static provisioning](introduction-to-pvcs.md#3-where-the-volumes-come-from-static-and-dynamic). With **dynamic provisioning**, you only write the claim. A **provisioner** sees it, creates storage of the right size, and a PersistentVolume for it, and the claim is bound to that.

Cloud clusters come with a provisioner, which creates cloud disks. This kubeadm cluster has none, so in this chapter you'll install one, and watch it work:

1. Install the provisioner, and the StorageClass that goes with it.
2. Write a claim, and see a volume made for it.
3. Delete the claim, and see the volume and its data go too: the `Delete` policy.
4. Make the class the cluster's default, and see a claim with no class get it.

## Before you start

You need a running cluster, a shell on the node, and access to GitHub from the node, to download the provisioner. The node also pulls images from Docker Hub, as for every chapter so far: the provisioner creates and deletes each volume's directory with a short-lived busybox Pod. If a claim never binds, or a deleted volume never goes, check that those Pods could pull their image. [Deleting PVs and PVCs](deleting-pvs-pvcs.md#clean-up) should have left no volumes or claims:

```bash
kubectl get pv
kubectl get pvc
kubectl get storageclass
```

```text
No resources found
No resources found in default namespace.
No resources found
```

## 1. Install a provisioner

The provisioner here is Rancher's [local-path-provisioner](https://github.com/rancher/local-path-provisioner). It creates each volume as a new directory on the node, under `/opt/local-path-provisioner`. That's not network storage: the data still lives on one node, with all that [EmptyDir and Local Volumes](emptydir-and-local-volumes.md#2-local-data-follows-the-node) said about it. But it's dynamic, and it's what single-node and lab clusters commonly use.

It's installed from one manifest. Pin the version, so you get the same thing this chapter shows:

```bash
kubectl apply -f https://raw.githubusercontent.com/rancher/local-path-provisioner/v0.0.30/deploy/local-path-storage.yaml
```

```text
namespace/local-path-storage created
serviceaccount/local-path-provisioner-service-account created
role.rbac.authorization.k8s.io/local-path-provisioner-role created
clusterrole.rbac.authorization.k8s.io/local-path-provisioner-role created
rolebinding.rbac.authorization.k8s.io/local-path-provisioner-bind created
clusterrolebinding.rbac.authorization.k8s.io/local-path-provisioner-bind created
deployment.apps/local-path-provisioner created
storageclass.storage.k8s.io/local-path created
configmap/local-path-config created
```

As with anything you apply from the internet, you can read it first: open the URL in a browser.

Two of those objects matter here:

- **A Deployment**, `local-path-provisioner`, in its own namespace. The provisioner is just a Pod. It watches the API for claims of its class, and creates a volume for each.
- **A StorageClass**, `local-path`, which ties claims to it.

```bash
kubectl get pods -n local-path-storage
kubectl get storageclass
```

```text
NAME                                      READY   STATUS    RESTARTS   AGE
local-path-provisioner-7b6c5d8f9-x2kqp    1/1     Running   0          20s
NAME         PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE
local-path   rancher.io/local-path   Delete          WaitForFirstConsumer   false                  20s
```

Compare with the `local-storage` class from [Creating PVs and PVCs](creating-pvs-pvcs.md#1-the-storageclass):

- **`PROVISIONER`** is `rancher.io/local-path`, not `kubernetes.io/no-provisioner`. Something now creates volumes for this class.
- **`RECLAIMPOLICY`** is `Delete`. Every volume the provisioner creates gets it, so deleting a claim deletes its data.
- **`VOLUMEBINDINGMODE`** is `WaitForFirstConsumer`, as before, for the same reason: storage on a node should be made on the node the Pod lands on.

## 2. A claim, and nothing else

[`dynamic-pvc.yaml`](../../manifests/volumes/dynamic-pvc.yaml) is a claim, and that's all:

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: dynamic-pv-example
spec:
  resources:
    requests:
      storage: 1Gi
  volumeMode: Filesystem
  storageClassName: local-path   # the provisioner's class; nobody creates a volume by hand
  accessModes:
    - ReadWriteOnce
```

No directory to make on the node, and no PersistentVolume to write. Apply it:

```bash
kubectl apply -f manifests/volumes/dynamic-pvc.yaml
kubectl get pvc dynamic-pv-example
kubectl get pv
```

```text
persistentvolumeclaim/dynamic-pv-example created
NAME                 STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
dynamic-pv-example   Pending                                      local-path     <unset>                 2s
No resources found
```

`Pending`, and no volume yet: `WaitForFirstConsumer` again. The provisioner won't create anything until a Pod that uses the claim is scheduled, because only then does it know which node to create it on.

## 3. A Pod, and a volume made for it

[`dynamic-pv-pod.yaml`](../../manifests/volumes/dynamic-pv-pod.yaml) is the busybox Pod from [Mounting Volumes in Pods](mounting-volumes.md#1-a-pod-that-names-the-claim), on this claim, mounted at `/mnt/data`:

```bash
kubectl apply -f manifests/volumes/dynamic-pv-pod.yaml
kubectl wait --for=condition=Ready pod/dynamic-pv-pod --timeout=60s
kubectl get pvc dynamic-pv-example
kubectl get pv
```

```text
pod/dynamic-pv-pod created
pod/dynamic-pv-pod condition met
NAME                 STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
dynamic-pv-example   Bound    pvc-3c9f2b1e-7a4d-4f8e-b6c2-1d5e9a0f7b3c   1Gi        RWO            local-path     <unset>                 40s
NAME                                       CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS   CLAIM                        STORAGECLASS   VOLUMEATTRIBUTESCLASS   REASON   AGE
pvc-3c9f2b1e-7a4d-4f8e-b6c2-1d5e9a0f7b3c   1Gi        RWO            Delete           Bound    default/dynamic-pv-example   local-path     <unset>                          8s
```

A PersistentVolume appeared that nobody wrote. Its name is `pvc-` and the claim's UID; yours will differ. Its size, access mode and class come from the claim, and its `RECLAIM POLICY` from the class. The provisioner made it, and Kubernetes bound the claim to it, all within a few seconds.

Keep the volume's name in a variable, since you'll need it a few times:

```bash
PV=$(kubectl get pvc dynamic-pv-example -o jsonpath='{.spec.volumeName}')
echo $PV
```

```text
pvc-3c9f2b1e-7a4d-4f8e-b6c2-1d5e9a0f7b3c
```

Write a file, and find it on the node:

```bash
kubectl exec dynamic-pv-pod -- sh -c 'echo "on a volume nobody wrote by hand" > /mnt/data/hello.txt'
sudo ls /opt/local-path-provisioner
```

```text
pvc-3c9f2b1e-7a4d-4f8e-b6c2-1d5e9a0f7b3c_default_dynamic-pv-example
```

One directory per volume, named after the volume, the claim's namespace, and the claim:

```bash
sudo cat /opt/local-path-provisioner/${PV}_default_dynamic-pv-example/hello.txt
```

```text
on a volume nobody wrote by hand
```

How does the volume point at that directory? Look at what the provisioner wrote:

```bash
kubectl get pv $PV -o jsonpath='{.spec.hostPath.path}{"\n"}{.spec.nodeAffinity.required.nodeSelectorTerms[0].matchExpressions[0].values[0]}{"\n"}'
```

```text
/opt/local-path-provisioner/pvc-3c9f2b1e-7a4d-4f8e-b6c2-1d5e9a0f7b3c_default_dynamic-pv-example
node-1
```

It's a `hostPath` volume, with a `nodeAffinity`. [EmptyDir and Local Volumes](emptydir-and-local-volumes.md#3-why-local-and-not-hostpath) warned against `hostPath`, for two reasons, and neither applies here. The path was chosen by the provisioner, inside its own directory, not by the Pod. And the `nodeAffinity` names the node, so a Pod using the claim always lands where its data is. It's still on one node's disk, though: as with `local`, `capacity` isn't enforced, and the data is only as safe as the node.

## 4. `Delete`: the claim takes its data with it

In [Deleting PVs and PVCs](deleting-pvs-pvcs.md#2-retain-the-volume-is-released), deleting the claim left the volume `Released`, and its files on the node. This volume's policy is `Delete`. Delete the Pod, then the claim:

```bash
kubectl delete -f manifests/volumes/dynamic-pv-pod.yaml
kubectl delete -f manifests/volumes/dynamic-pvc.yaml
kubectl wait --for=delete pv/$PV --timeout=60s
kubectl get pv
sudo ls /opt/local-path-provisioner
```

```text
pod "dynamic-pv-pod" deleted
persistentvolumeclaim "dynamic-pv-example" deleted
persistentvolume/pvc-3c9f2b1e-7a4d-4f8e-b6c2-1d5e9a0f7b3c condition met
No resources found
```

`kubectl wait --for=delete` returns once the volume is gone, which can take a few seconds: the provisioner first runs a Pod to delete the directory, and the first time, that Pod pulls its image. Then the volume is gone, and so is its directory: `ls` prints nothing. The provisioner saw the claim go, deleted the directory on the node, and then the PersistentVolume. `hello.txt` is gone for good.

That's the trade dynamic provisioning makes. Volumes come and go with their claims, with nobody to clean up after them. But deleting a claim is deleting data. If you need to keep it, change the volume's policy to `Retain` before you delete the claim, as [Deleting PVs and PVCs](deleting-pvs-pvcs.md#6-the-other-policies) showed.

## 5. The default class

So far the claim named its class. [Introduction to Persistent Volume Claims](introduction-to-pvcs.md#2-one-claim-one-volume) said a claim with no `storageClassName` gets the cluster's **default** class, if there is one. There isn't yet: `kubectl get storageclass` showed no `(default)`. A class becomes the default with an annotation:

```bash
kubectl patch storageclass local-path \
  -p '{"metadata": {"annotations": {"storageclass.kubernetes.io/is-default-class": "true"}}}'
kubectl get storageclass
```

```text
storageclass.storage.k8s.io/local-path patched
NAME                   PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE
local-path (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   false                  5m
```

Now a claim with no class. [`no-class-pvc.yaml`](../../manifests/volumes/no-class-pvc.yaml) leaves `storageClassName` out:

```bash
kubectl apply -f manifests/volumes/no-class-pvc.yaml
kubectl get pvc no-class-claim -o jsonpath='{.spec.storageClassName}{"\n"}'
```

```text
persistentvolumeclaim/no-class-claim created
local-path
```

The file didn't say `local-path`, but the claim does: Kubernetes filled it in when the claim was created. This is the trap from the introduction. Every claim that leaves out its class now gets a volume from the provisioner, including one meant for a volume you'd make by hand. Those must say `storageClassName: ""`, or the class of that volume.

Delete the claim. No Pod used it, so no volume was made for it:

```bash
kubectl delete -f manifests/volumes/no-class-pvc.yaml
```

## Leave it installed

Keep the provisioner, and `local-path` as the default: [StatefulSets with Dynamic Provisioning](../statefulsets/statefulsets-dynamic-provisioning.md) creates a claim for every Pod, and relies on it. To remove it later:

```bash
kubectl delete -f https://raw.githubusercontent.com/rancher/local-path-provisioner/v0.0.30/deploy/local-path-storage.yaml
```

Delete any claims of class `local-path` before that, so the provisioner can still clean up their directories.

## Best practices

- **Prefer dynamic provisioning.** Claims get volumes of the right size, when they need them, and nobody has to create or clean up storage by hand.
- **Remember that `Delete` is the default for provisioned volumes.** Deleting the claim deletes the data. Switch important volumes to `Retain`, or back them up.
- **Have exactly one default class, or none on purpose.** It decides where every claim without a class goes.
- **Name the class in claims that care.** A claim that relies on the default gets whatever the default is when it's created.
- **Pin the version of anything you install from a URL.** The same manifest then installs the same thing every time.

---

[← Deleting PVs and PVCs](deleting-pvs-pvcs.md) · [↑ Contents](../../README.md) · [Introduction to StatefulSets →](../statefulsets/introduction-to-statefulsets.md)
