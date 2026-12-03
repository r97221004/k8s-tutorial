# Creating the Dev and Prod Overlays

> Create dev and prod overlays on one base.

---

[Bases and Overlays](bases-and-overlays.md) laid out the idea. This chapter builds it, with the nginx app from [Our First Kustomize Project](first-kustomize-project.md): its Deployment and Service move into a base, and two small overlays put them in `dev` and `prod`. Two environments, from one copy of the manifests. In this chapter, you'll build both overlays, apply them side by side, and see that the only thing each overlay holds is what makes its environment different.

## Before you start

You need the cluster on `node-1`. The files are in [`manifests/kustomize/`](../../manifests/kustomize/); `git pull` if your copy doesn't have [`nginx-app/`](../../manifests/kustomize/nginx-app/) yet. Commands run from the repository's root.

Neither namespace should exist: the last chapter deleted `dev`, and the earlier parts deleted theirs. Check:

```bash
kubectl get namespaces dev prod
```

```text
Error from server (NotFound): namespaces "dev" not found
Error from server (NotFound): namespaces "prod" not found
```

## 1. The layout

```text
manifests/kustomize/
├── first-project/            ← the last chapter's, unchanged
├── dev-ns.yaml
├── prod-ns.yaml
└── nginx-app/
    ├── base/
    │   ├── kustomization.yaml
    │   ├── nginx-depl.yaml
    │   └── nginx-svc.yaml
    └── overlays/
        ├── dev/
        │   └── kustomization.yaml
        └── prod/
            └── kustomization.yaml
```

The app gets a folder of its own, `nginx-app/`, with `base/` and `overlays/` inside, one subfolder per environment. That's one common layout, not a rule: Kustomize only follows the paths in each `kustomization.yaml`, so use whatever structure suits your project. The namespaces stay outside the app's folder, for the reason in section 4.

## 2. The base

[`base/nginx-depl.yaml`](../../manifests/kustomize/nginx-app/base/nginx-depl.yaml) and [`base/nginx-svc.yaml`](../../manifests/kustomize/nginx-app/base/nginx-svc.yaml) are the same files as in the last chapter, unchanged. The kustomization is the last chapter's too, with one line gone, [`base/kustomization.yaml`](../../manifests/kustomize/nginx-app/base/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

resources:        # no namespace here: the overlays choose it
  - nginx-depl.yaml
  - nginx-svc.yaml
```

`namespace: dev` is gone. A base that names a namespace is tied to one environment; this one is tied to none.

## 3. The overlays

[`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app/overlays/dev/kustomization.yaml) is the whole dev overlay:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev

resources:
  - ../../base    # the base folder, relative to this file
```

No Deployment, no Service: they come from the base. `../../base` goes up from `dev/` to `overlays/`, up again to `nginx-app/`, and into `base/`. Any folder with a valid `kustomization.yaml` can be listed like this, and used as a base.

[`overlays/prod/kustomization.yaml`](../../manifests/kustomize/nginx-app/overlays/prod/kustomization.yaml) is the same, with `namespace: prod`.

That's all the overlays change, for now: the namespace. Later chapters give them more to do, such as [patches](introduction-to-patching.md).

Build one, to see what it makes:

```bash
kubectl kustomize manifests/kustomize/nginx-app/overlays/prod | grep -E '^kind|namespace'
```

```text
kind: Service
  namespace: prod
kind: Deployment
  namespace: prod
```

The base's two objects, both in `prod`. The dev overlay gives the same two, in `dev`.

## 4. The namespaces, outside the app

[`dev-ns.yaml`](../../manifests/kustomize/dev-ns.yaml) and [`prod-ns.yaml`](../../manifests/kustomize/prod-ns.yaml) define the two namespaces. They're in `manifests/kustomize/`, not in `nginx-app/`, on purpose: as in [the last chapter](first-kustomize-project.md#4-the-namespace-separately), a namespace isn't the app's. Other apps can deploy into `dev` and `prod` too.

If, in your project, each environment's namespace does belong to one app, the file can go in the overlay instead, `overlays/dev/dev-ns.yaml`. Putting it in the folder isn't enough, though: only what's in `resources` is part of a kustomization. List it there, next to `../../base`, and the build includes the namespace, first, ahead of the rest. This project keeps them apart.

Create both:

```bash
kubectl apply -f manifests/kustomize/dev-ns.yaml -f manifests/kustomize/prod-ns.yaml
```

```text
namespace/dev created
namespace/prod created
```

## 5. Apply both overlays

```bash
kubectl apply -k manifests/kustomize/nginx-app/overlays/dev
kubectl apply -k manifests/kustomize/nginx-app/overlays/prod
```

```text
service/nginx-svc created
deployment.apps/nginx created
service/nginx-svc created
deployment.apps/nginx created
```

The same names twice, in two namespaces. Check them:

```bash
kubectl get pods -n dev
kubectl get pods -n prod
```

```text
NAME                     READY   STATUS    RESTARTS   AGE
nginx-7c79c4bf97-4xq2p   1/1     Running   0          20s
NAME                     READY   STATUS    RESTARTS   AGE
nginx-7c79c4bf97-m8hkd   1/1     Running   0          15s
```

One nginx in each environment, from one set of manifests. The base is the single source of truth: change it, and both environments get the change on their next `apply -k`. Each overlay is only what makes its environment different, and nothing else.

## Clean up

Delete both overlays' objects:

```bash
kubectl delete -k manifests/kustomize/nginx-app/overlays/dev
kubectl delete -k manifests/kustomize/nginx-app/overlays/prod
```

```text
service "nginx-svc" deleted
deployment.apps "nginx" deleted
service "nginx-svc" deleted
deployment.apps "nginx" deleted
```

**Keep the namespaces**: the next chapters of this part deploy into `dev` and `prod` again. To delete them, when you're done with this part:

```bash
kubectl delete -f manifests/kustomize/dev-ns.yaml -f manifests/kustomize/prod-ns.yaml
```

## Best practices

- **Give each app its own folder**, with `base/` and `overlays/<env>/` inside.
- **Keep the namespace out of the base**, and set it in each overlay.
- **Put only differences in an overlay.** If two overlays repeat the same change, it probably belongs in the base.
- **Keep shared namespaces outside the app's kustomizations**, and only put one in an overlay's `resources` if the app really owns it.
- **Build each overlay** after changing the base, to see what every environment will get.

---

[← Bases and Overlays](bases-and-overlays.md) · [↑ Contents](../../README.md) · [Transformations →](transformations.md)
