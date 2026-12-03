# Transformations

> Change every object in a kustomization at once.

---

The overlays in [Creating the Dev and Prod Overlays](dev-and-prod-overlays.md) changed one thing: `namespace`. That one line is a **transformation**, a field in `kustomization.yaml` that changes every object, or every matching one, in the same way. Kustomize has a handful of them, for the changes environments most often need: names, labels, annotations, and images. This chapter goes through each; [Working with Transformations](working-with-transformations.md) applies them to the nginx app.

## Before you start

Nothing to set up. The outputs below are from `kubectl kustomize`, which builds without touching the cluster; you can try any of them on a copy of [`nginx-app/base/`](../../manifests/kustomize/nginx-app/base/).

## 1. The transformations

| Field | Example | What it does |
|---|---|---|
| `namespace` | `namespace: dev` | Puts every object in that namespace, overriding what the files say |
| `namePrefix` / `nameSuffix` | `namePrefix: dev-`<br>`nameSuffix: "-01"` | Adds text before or after every object's name |
| `labels` | see section 3 | Adds labels to every object, and optionally to selectors and Pod templates |
| `commonAnnotations` | `commonAnnotations:`<br>`  team: finance` | Adds annotations to every object, and to Pod templates |
| `images` | see section 5 | Changes an image's name, tag, or digest, wherever it's used |
| `replicas` | see section 6 | Sets a Deployment's or StatefulSet's replica count |

They're all declarative: you say what every object should get, not where in each file to put it.

## 2. Names: `namePrefix` and `nameSuffix`

```yaml
namePrefix: dev-
nameSuffix: "-01"
```

The Deployment `nginx` becomes `dev-nginx-01`, and the Service `nginx-svc` becomes `dev-nginx-svc-01`. Useful when two copies of an app share a namespace, and their names would otherwise clash.

**Quote a suffix like `-01`.** Unquoted, YAML reads it as the number `-1`, and the build fails:

```text
error: invalid Kustomization: json: cannot unmarshal number into Go struct field Kustomization.nameSuffix of type string
```

Kustomize also updates **references** to the names it changes, where it knows the field holds a name: a Pod's `configMapRef` or `secretKeyRef`, a StatefulSet's `serviceName`. It doesn't look inside plain strings. A hostname in an environment variable, like Part 12's `DB_HOST: mongodb-ss-0.mongodb-svc...`, keeps the old name, and breaks. Rename with care, in anything that refers to Services by DNS name.

## 3. Labels: `labels`, and why not `commonLabels`

The older way to add labels is `commonLabels`, and you will see it in many examples:

```yaml
commonLabels:
  tier: frontend
```

It still works, but it's **deprecated**, and Kustomize says so on every build:

```text
# Warning: 'commonLabels' is deprecated. Please use 'labels' instead. Run 'kustomize edit fix' to update your Kustomization automatically.
```

The reason is what it does to **selectors**. `commonLabels` adds its labels to every object's labels, and also to every Service's `selector` and every Deployment's `spec.selector.matchLabels`. That's convenient the first time. But a Deployment's selector can't be changed once it exists. Add a label to `commonLabels` later, and the next `apply` fails on every Deployment it touches.

Its replacement, `labels`, asks you to choose:

```yaml
labels:
  - pairs:
      tier: frontend
```

By default, it adds the labels to each object's `metadata.labels` only. The Deployment and the Service get `tier: frontend`; their selectors, and the Pods, don't. That's safe to change at any time.

To label the Pods too, add `includeTemplates: true`. To also add the labels to selectors, the old behaviour, add `includeSelectors: true`:

```yaml
labels:
  - includeSelectors: true    # selectors and Pod templates too, like commonLabels
    pairs:
      tier: frontend
```

Use `includeSelectors` only for labels that will never change, and only when the selectors should include them, like a label set from the start of an app's life.

### Moving from `commonLabels` to `labels`

How to move depends on whether the app is already running.

**A new app**, or one whose labels have never been in its selectors: use `labels` with plain `pairs`, or with `includeTemplates: true` if the Pods should carry them. The selectors stay as the manifests wrote them.

**An app already deployed with `commonLabels`**: its Deployments' selectors already include those labels, and can't be changed. Dropping them from the selectors would make the next `apply` fail, so keep them, with `includeSelectors: true`:

```yaml
# before
commonLabels:
  tier: frontend

# after: the same output, without the warning
labels:
  - includeSelectors: true
    pairs:
      tier: frontend
```

The two build to exactly the same objects, so applying the change does nothing to the cluster. The `kustomize edit fix` the warning suggests rewrites the file for you, but it's part of the standalone `kustomize` tool, not `kubectl`. With only `kubectl`, edit the file by hand, as above. Either way, check with `kubectl kustomize` that the warning is gone and the output hasn't changed.

## 4. Annotations: `commonAnnotations`

```yaml
commonAnnotations:
  team: finance
```

Adds the annotations to every object's `metadata.annotations`, and to Pod templates. Annotations never take part in selectors, so `commonAnnotations` has none of `commonLabels`'s trouble, and isn't deprecated. It's a place for information about an environment's objects: who owns them, a link to their docs, as in [Annotations](../labels-namespaces/annotations.md).

Note one side effect: adding an annotation to a Pod template changes the template, so applying it rolls out new Pods, as any template change does.

## 5. Images: `images`

```yaml
images:
  - name: nginx            # matches the image's name, without the tag
    newName: nginxinc/nginx-unprivileged
    newTag: "1.27"
```

Every container whose image is `nginx`, with any tag, gets `nginxinc/nginx-unprivileged:1.27` instead. `newName` and `newTag` can each be used alone: a newer tag in dev, say, with the same image. `digest` pins an exact image by its digest, instead of a tag.

That's the most common difference between environments, "dev runs the new version, prod the tested one", in three lines, without a patch, and without touching the base. Quote tags that look like numbers, `"1.27"`, for the same reason as the suffix above.

## 6. Replicas: `replicas`

```yaml
replicas:
  - name: nginx    # the Deployment or StatefulSet, by name
    count: 3
```

Sets that object's `spec.replicas`, without a patch. Like `images`, it covers one of the most common differences between environments, one replica in dev and several in prod, in a few lines. For anything else in a Deployment, like resources or probes, you'll need a [patch](introduction-to-patching.md).

## 7. Where to put them

A transformation in the **base** applies to every environment. One in an **overlay** applies to that environment only. Most belong in overlays: the namespace, a name prefix, the image tag, the replica count. The exceptions are things every environment should share, like a `commonAnnotations` entry naming the team that owns the app, which the base can set once.

## Best practices

- **Use `labels`, not `commonLabels`.** Add `includeSelectors: true` only for labels that will never change, or when migrating an app that's already deployed with `commonLabels`.
- **Quote values YAML might read as numbers**, like `"-01"` or `"1.27"`.
- **Use `images` and `replicas` for per-environment versions and sizes**, rather than a patch, or a copy of the Deployment.
- **Check name references after a `namePrefix` or `nameSuffix`.** Kustomize updates fields it knows; hostnames in strings it doesn't.
- **Build before applying** after adding a transformation, to see every object it touched.

---

[← Creating the Dev and Prod Overlays](dev-and-prod-overlays.md) · [↑ Contents](../../README.md) · [Working with Transformations →](working-with-transformations.md)
