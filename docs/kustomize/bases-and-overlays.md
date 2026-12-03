# Bases and Overlays

> One base, and a set of changes per environment.

---

[Our First Kustomize Project](first-kustomize-project.md) had one kustomization, for one environment: `namespace: dev`, written straight into it. For a second environment, you'd need a second kustomization, and a way to share the manifests between the two without copying them. That's what **bases** and **overlays** are. This chapter is the layout and the idea; [Creating the Dev and Prod Overlays](dev-and-prod-overlays.md) builds it.

## Before you start

Nothing to set up: this chapter explains, and the next one puts it to use.

## 1. Base and overlay

- **A base** is the set of resources every environment shares: Deployments, Services, ConfigMaps, as plain manifests, with a `kustomization.yaml` that lists them. It's the foundation, and it's reusable: any number of environments can build on it.
- **An overlay** is one environment's changes, layered on top of a base: its namespace, a different replica count, a newer image tag, a feature switched on or off. An overlay is a kustomization too, but instead of listing manifests, it lists the base, and then what to change.

When Kustomize builds an overlay, it takes the base's objects, applies the overlay's changes to them, and prints the result. The base's files are never edited. Each overlay gets its own result, from the same base.

## 2. The layout

The usual layout is one folder for the base, and one per overlay:

```text
proj/
├── base/
│   ├── kustomization.yaml
│   ├── nginx-depl.yaml
│   └── nginx-svc.yaml
└── overlays/
    ├── dev/
    │   ├── kustomization.yaml
    │   └── dev-replicas.yaml
    └── prod/
        ├── kustomization.yaml
        └── prod-replicas.yaml
```

`proj/` is an example: the base holds the nginx Deployment and Service from the last chapter, and [the next chapter](dev-and-prod-overlays.md) builds a real layout like it in the repository. The names are a convention, not a rule: Kustomize only cares about the paths inside each `kustomization.yaml`. But `base/` and `overlays/` are what you'll see in most projects, and what this part uses.

## 3. The base's kustomization

`proj/base/kustomization.yaml` looks like the one from the last chapter, minus the namespace:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

resources:
  - nginx-depl.yaml
  - nginx-svc.yaml
```

The base says nothing about environments. No namespace, and only sensible defaults, like one replica. Anything that differs between dev and prod belongs in the overlays.

## 4. An overlay's kustomization

`proj/overlays/prod/kustomization.yaml`:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: prod

resources:
  - ../../base          # the base folder, relative to this file

patches:
  - path: prod-replicas.yaml
```

Three parts:

- **`resources: - ../../base`** points at a **folder**, not at files. The folder must have a `kustomization.yaml` of its own: Kustomize builds it first, and uses its objects as the starting point. The path is relative to the overlay's `kustomization.yaml`, two levels up from `overlays/prod/`.
- **`namespace: prod`** puts every object, including the base's, in `prod`. As in the last chapter, it overrides whatever the base's files say.
- **`patches`** lists changes to specific objects. `prod-replicas.yaml` is a small, partial manifest, just enough to say which object, and what to change in it:

  ```yaml
  apiVersion: apps/v1
  kind: Deployment
  metadata:
    name: nginx      # which Deployment, from the base
  spec:
    replicas: 3      # the only thing prod changes
  ```

  Kustomize finds the base's Deployment with that name, and merges this into it. Everything not mentioned stays as the base had it. [Introduction to Patching](introduction-to-patching.md) covers patches properly.

Older examples, online and in older tutorials, write `bases:` instead of listing the base under `resources:`, and `patchesStrategicMerge:` instead of `patches:`. Both still work in many versions, but they're deprecated, and newer Kustomize warns about them. Use `resources:` and `patches:`. If an example from elsewhere doesn't build, check its fields, and your Kustomize version, as [Introduction to Kustomize](introduction-to-kustomize.md#before-you-start) suggested.

The dev overlay is the same shape, with `namespace: dev` and its own `dev-replicas.yaml`.

## 5. Building an overlay

You build, and apply, the **overlay's** folder, never the base's, when deploying an environment:

```bash
kubectl kustomize proj/overlays/prod
kubectl apply -k proj/overlays/prod
```

The prod build has the base's Service and Deployment. The Deployment part of it is in `prod`, with three replicas:

```yaml
...
apiVersion: apps/v1
kind: Deployment
metadata:
  labels:
    app: nginx
  name: nginx
  namespace: prod
spec:
  replicas: 3
  ...
```

Build `proj/overlays/dev` instead, and you get the same Deployment, in `dev`, with dev's replica count. Change something in the base, like adding a probe, and both get it on their next build.

## 6. What goes where

| In the base | In an overlay |
|---|---|
| What every environment has: the app's Deployment, Service, ConfigMaps | What differs: namespace, replicas, image tag, resources, extra objects only one environment needs |
| Sensible defaults | Values for this environment |
| No namespace | The namespace |

An overlay can add objects as well as change them: list extra files in its `resources`, alongside the base. And an overlay can itself be used as a base by another overlay, though one level, base and overlays, is enough for most projects, and for this one.

## Best practices

- **Keep the base free of anything environment-specific**, so every overlay starts from the same place.
- **Apply overlays, not the base.** The base is a building block, not an environment.
- **Keep each overlay small**, and only about what makes that environment different.
- **Use the `base/` and `overlays/<env>/` layout**, so anyone can find their way around a project.
- **Build an overlay with `kubectl kustomize`** after changing the base, to see what each environment will get.

---

[← Our First Kustomize Project](first-kustomize-project.md) · [↑ Contents](../../README.md) · [Creating the Dev and Prod Overlays →](dev-and-prod-overlays.md)
