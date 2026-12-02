# Exploring API Resources in GKE

> The API resources available on GKE.

---

[Manifest Files](../object-management/manifest-files.md#apiversion-which-api-defines-the-object) used `kubectl api-resources` to list every kind of object a cluster knows: Pods, Deployments, Services, and the rest. That list isn't fixed. A cluster can learn new kinds, and GKE comes with many: kinds for Google Cloud's load balancers, certificates, monitoring, and more. This chapter looks at the extra ones, and where they come from. Like the last chapter, it only looks.

## Before you start

You need `kubectl` pointed at `demo-cluster`, from [Connecting kubectl and GKE](connecting-kubectl.md):

```bash
kubectl config current-context
```

```text
gke_color-api-gke-482910_asia-east1_demo-cluster
```

## 1. A longer list

Count the kinds on GKE. If you still have `node-1`, count them there too, over SSH:

```bash
kubectl api-resources --no-headers | wc -l
```

On `node-1`, a plain kubeadm cluster, it's a few dozen, and only the built-in kinds. Neither flannel nor `local-path` adds any kinds of its own. On GKE, it's two or three times as many. The exact numbers depend on the versions.

The built-in kinds are all still there, in the same groups: `v1` for Pods and Services, `apps/v1` for Deployments and StatefulSets, `networking.k8s.io/v1` for Ingresses. Everything from the earlier parts works the same. What's new is groups that end in **`gke.io`**, or another Google domain. List them:

```bash
kubectl api-versions | grep -E 'gke\.io|googleapis\.com|cloud\.google\.com'
```

```text
auto.gke.io/v1
cloud.google.com/v1
monitoring.googleapis.com/v1
networking.gke.io/v1
networking.gke.io/v1beta1
...
```

Your list will be longer, and differ a little: GKE adds groups as it adds features.

## 2. One group up close

`--api-group` shows the kinds in one group. `networking.gke.io` holds the ones for Google Cloud's networking:

```bash
kubectl api-resources --api-group=networking.gke.io
```

```text
NAME                  SHORTNAMES   APIVERSION                  NAMESPACED   KIND
frontendconfigs                    networking.gke.io/v1beta1   true         FrontendConfig
managedcertificates   mcrt         networking.gke.io/v1        true         ManagedCertificate
...
```

**`ManagedCertificate`** is one this project expects to use, in [Creating Managed TLS Certificates](managed-tls-certificates.md): an object that asks Google to issue a TLS certificate for a domain, and keep it renewed. You write it like any other manifest, with `apiVersion: networking.gke.io/v1` and `kind: ManagedCertificate`, and apply it with `kubectl`.

`kubectl explain` works for these kinds too, so you can see their fields without leaving the terminal:

```bash
kubectl explain managedcertificate.spec
```

## 3. Where they come from

Each new kind is defined by a **CustomResourceDefinition**, or CRD: an object that teaches the API server a new kind, with its group, its name, and its fields. GKE installs them when it creates the cluster. List them:

```bash
kubectl get crd | grep -E 'gke\.io|googleapis\.com|cloud\.google\.com'
```

```text
frontendconfigs.networking.gke.io            2026-11-30T09:12:44Z
managedcertificates.networking.gke.io        2026-11-30T09:12:45Z
...
```

A CRD only lets the API server store objects of that kind. Something has to act on them, as the Deployment controller acts on Deployments. For GKE's kinds, that's a **controller** GKE runs, often in the control plane, where you don't see it. It watches for objects of its kind, and calls Google Cloud. Create a `ManagedCertificate`, and its controller asks Google for the certificate, then writes its progress to the object's `status`.

That's the same pattern as [the load balancer](nginx-website.md#6-what-gke-created-in-google-cloud), and the [disks](storage-classes.md#4-where-the-disks-show-up): you write a Kubernetes object, and GKE turns it into Google Cloud resources. The CRDs just extend it to things Kubernetes has no built-in kind for.

When you meet an unfamiliar kind, in this project or elsewhere, `kubectl explain` and a search for its group and kind, like `networking.gke.io ManagedCertificate`, find its documentation.

## Best practices

- **Check `kubectl api-resources`** for what a cluster supports, before writing a manifest for a kind you haven't used there.
- **Read a kind's group**: a `gke.io` group means the manifest only works on GKE.
- **Use `kubectl explain`** for any kind's fields, built-in or custom.
- **Keep GKE-specific objects separate** from the rest of an app's manifests, so the app stays easy to run elsewhere.

---

[← Exploring Storage Classes in GKE](storage-classes.md) · [↑ Contents](../../README.md) · [Creating Database Credentials for MongoDB →](database-credentials.md)
