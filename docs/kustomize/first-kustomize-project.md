# Our First Kustomize Project

> Build and apply a first kustomization.

---

[Introduction to Kustomize](introduction-to-kustomize.md) was the idea. This chapter is the smallest version of it: an nginx Deployment and a Service, plain manifests like the ones in [Part 5](../replicasets-deployments/creating-deployments.md) and [Part 6](../services/what-are-services.md), and a `kustomization.yaml` that groups them. Then one feature, to start with: putting both in the `dev` namespace without writing `namespace` into either file. In this chapter, you'll build the kustomization, see what Kustomize makes of it, apply it with `-k`, and delete it the same way.

## Before you start

You need the cluster on `node-1`. The project's files are in [`manifests/kustomize/first-project/`](../../manifests/kustomize/first-project/), and commands run from the repository's root. If your copy of the repository doesn't have that folder yet, `git pull` first.

The chapter creates a `dev` namespace, and deletes it at the end. Check there isn't one left from an earlier part:

```bash
kubectl get namespace dev
```

```text
Error from server (NotFound): namespaces "dev" not found
```

If it exists, delete it first, as the earlier parts' clean-up sections did.

## 1. Two plain manifests

[`nginx-depl.yaml`](../../manifests/kustomize/first-project/nginx-depl.yaml):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx
  labels:
    app: nginx
spec:
  replicas: 1
  selector:
    matchLabels:
      app: nginx
  template:
    metadata:
      labels:
        app: nginx
    spec:
      containers:
        - name: nginx
          image: nginx:1.27
          ports:
            - containerPort: 80
```

[`nginx-svc.yaml`](../../manifests/kustomize/first-project/nginx-svc.yaml):

```yaml
apiVersion: v1
kind: Service
metadata:
  name: nginx-svc
  labels:
    app: nginx
spec:
  selector:
    app: nginx
  ports:
    - port: 80
      targetPort: 80
```

Nothing new: the Service selects the Deployment's Pods by `app: nginx`, and passes port 80 on to theirs. And neither file says which namespace it's for.

## 2. The kustomization

What makes a folder a Kustomize project is one file, named exactly `kustomization.yaml`. [This one](../../manifests/kustomize/first-project/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev    # set on every object listed below

resources:        # the files that make up this kustomization
  - nginx-depl.yaml
  - nginx-svc.yaml
```

- **`apiVersion` and `kind`** are fixed: `kustomize.config.k8s.io/v1beta1`, `Kustomization`. It looks like a Kubernetes object, but it never goes to the cluster. It's instructions for Kustomize.
- **`resources`** lists what's in the project: here, two files in the same folder. Only what's listed counts. Entries can also be paths to files elsewhere, or to other folders with a `kustomization.yaml` of their own, which is how [Bases and Overlays](bases-and-overlays.md) will build on this.
- **`namespace: dev`** sets `metadata.namespace` on every object in `resources`. It overrides, too: if a file said `namespace: prod`, the kustomization's `dev` would win. That's what will let one set of manifests go to different environments.

That last line is the point of the example. Without Kustomize, putting both objects in `dev` means writing `namespace: dev` into each file. With two files, that's easy. With twenty, it's twenty edits, and a second environment would mean a second copy of every file, differing in one line. Here, it's one line, in one place, and the manifests themselves stay environment-free.

## 3. Build it

`kubectl kustomize` builds a kustomization and prints the result, without sending anything to the cluster. Give it the folder:

```bash
kubectl kustomize manifests/kustomize/first-project
```

```yaml
apiVersion: v1
kind: Service
metadata:
  labels:
    app: nginx
  name: nginx-svc
  namespace: dev
spec:
  ports:
  - port: 80
    targetPort: 80
  selector:
    app: nginx
---
apiVersion: apps/v1
kind: Deployment
metadata:
  labels:
    app: nginx
  name: nginx
  namespace: dev
spec:
  replicas: 1
  selector:
    matchLabels:
      app: nginx
  template:
    metadata:
      labels:
        app: nginx
    spec:
      containers:
      - image: nginx:1.27
        name: nginx
        ports:
        - containerPort: 80
```

Both objects, in one stream, separated by `---`, and both with `namespace: dev`. Three things look different from the files, and none of them matters:

- **The Service comes first.** Kustomize sorts its output by kind, so things that others depend on, like namespaces and Services, come before Deployments.
- **The keys are in alphabetical order**, `image` before `name`.
- **List items aren't indented** under their key. That's another, equally valid, way of writing YAML.

Build before you apply, whenever you change a kustomization: it shows exactly what will reach the cluster. The folder can be anywhere: here it's a path from the repository's root, and with bases and overlays you'll build one overlay's folder at a time.

## 4. The namespace, separately

The objects now go to `dev`, but `dev` doesn't exist yet, and applying would fail. The namespace is in [`dev-ns.yaml`](../../manifests/kustomize/first-project/dev-ns.yaml):

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: dev
```

It could go in `resources` too, and Kustomize would create it with the rest. It's deliberately left out. A namespace usually holds more than one app: other kustomizations may deploy into `dev` as well. If this one owned it, deleting this app would delete the namespace, and everything else in it. So namespaces are created on their own, and kustomizations only deploy into them.

```bash
kubectl apply -f manifests/kustomize/first-project/dev-ns.yaml
```

```text
namespace/dev created
```

## 5. Apply it with `-k`

`kubectl apply -k` does what `kubectl kustomize` did, and applies the result:

```bash
kubectl apply -k manifests/kustomize/first-project
kubectl get deployments,services -n dev
```

```text
service/nginx-svc created
deployment.apps/nginx created
NAME                    READY   UP-TO-DATE   AVAILABLE   AGE
deployment.apps/nginx   1/1     1            1           10s

NAME                TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)   AGE
service/nginx-svc   ClusterIP   10.105.38.142   <none>        80/TCP    10s
```

Both in `dev`, as the kustomization said, and nothing in `default`.

### `-k` isn't `-f` on a folder

`kubectl apply -f` also takes a folder, and it's tempting to think the two do the same. They don't:

| | `kubectl apply -f <folder>` | `kubectl apply -k <folder>` |
|---|---|---|
| **What it reads** | Every YAML file in the folder | Only `kustomization.yaml`, and what it lists |
| **Here, it would apply** | The namespace, the Deployment, and the Service, all as written, so the last two in `default` | The Deployment and the Service, in `dev` |
| **And `kustomization.yaml`** | Sent too, and rejected: the cluster has no kind called `Kustomization`. The other files are still applied, and kubectl reports the error at the end | Read, not sent |

`-f` takes files as they are. `-k` takes what the kustomization makes of them. In a Kustomize folder, use `-k`.

## Clean up

`delete -k` deletes what `apply -k` created, and only that:

```bash
kubectl delete -k manifests/kustomize/first-project
```

```text
service "nginx-svc" deleted
deployment.apps "nginx" deleted
```

The namespace stays, because the kustomization doesn't own it. Delete it on its own:

```bash
kubectl delete -f manifests/kustomize/first-project/dev-ns.yaml
```

```text
namespace "dev" deleted
```

## Best practices

- **Name the file `kustomization.yaml`**, exactly: that's what `-k` and `kubectl kustomize` look for.
- **List every object in `resources`.** A file in the folder that isn't listed isn't part of the project.
- **Set the namespace in the kustomization**, not in each manifest, so the manifests can be reused anywhere.
- **Create namespaces separately**, rather than in an app's kustomization, so deleting one app doesn't delete what else lives there.
- **Build with `kubectl kustomize` before applying**, to see exactly what will reach the cluster.
- **Use `-k`, not `-f`, on a Kustomize folder.**

---

[← Introduction to Kustomize](introduction-to-kustomize.md) · [↑ Contents](../../README.md) · [Bases and Overlays →](bases-and-overlays.md)
