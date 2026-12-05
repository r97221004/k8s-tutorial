# Working with JSON Patches

> Patch objects with JSON patches.

---

A strategic merge patch says what the object should look like, and leaves the rest to the merge. [Working with Strategic Merge Patches](strategic-merge-patches.md) showed where that gets awkward: removals need `null` or `$patch: delete`, easy to miss in a long file. A **JSON patch** works the other way round: it's a list of **operations**, each at an explicit **path**, "remove this", "replace that". In this chapter, you'll remove the resources from every Deployment with one JSON patch, see why its paths are brittle and how to guard them, and choose which objects a patch applies to, by kind or by label.

## Before you start

Nothing touches the cluster: everything is built with `kubectl kustomize`. This chapter has its own copy of the app, [`manifests/kustomize/nginx-app-json/`](../../manifests/kustomize/nginx-app-json/); `git pull` if your copy doesn't have it yet. Commands run from the repository's root.

The base has the last chapter's two Deployments, both with **limits**, and one addition: [`reverse-proxy-pod.yaml`](../../manifests/kustomize/nginx-app-json/base/reverse-proxy-pod.yaml), a standalone **Pod**, labeled `app: reverse-proxy-standalone`, with limits too. It's listed in the base's `resources`, and it's there to be left alone, in section 2.

## 1. Operations at a path

The dev overlay's only patch, [`overlays/dev/remove-resources.patch.yaml`](../../manifests/kustomize/nginx-app-json/overlays/dev/remove-resources.patch.yaml), does its work with this operation:

```yaml
- op: remove
  path: /spec/template/spec/containers/0/resources
```

The file has one more operation before it, a `test`, which section 4 explains. No `apiVersion`, no `kind`, no partial object: just what to do, and where. The format is a standard, **RFC 6902**, which is where the deprecated field `patchesJson6902` got its name. Each operation has an `op`, and a `path` to the field it acts on:

| `op` | Does | Also needs |
| --- | --- | --- |
| `add` | Sets a field, or inserts a list item | `value` |
| `remove` | Removes a field or a list item | |
| `replace` | Changes a field's value | `value` |
| `move`, `copy` | Moves or copies a field to `path` | `from` |
| `test` | Checks a field's value, and fails the whole patch if it's different | `value` |

The `path` is the field's full address, from the object's top, written with `/`:

- It **starts with `/`**, for the top of the object; `spec` is `/spec`.
- **List items are numbered from 0**: `containers/0` is the first container. There's no "the container named nginx", only "the first one".
- In `add`, **`-` means the end of a list**: `/spec/template/spec/containers/-` appends a container.
- A `/` inside a key is written **`~1`**, since `/` separates the parts: the annotation `app.kubernetes.io/name` is `/metadata/annotations/app.kubernetes.io~1name`.

The operations run in order. A `remove` on a path that doesn't exist fails the build, rather than doing nothing. `replace` is more lenient in Kustomize than the standard says: if only the last key is missing, it adds it, like `add`; it fails only when a parent is missing too. So don't rely on `replace` to check that a field exists; that's `test`'s job, in section 4.

## 2. The target

A JSON patch doesn't say which object it's for, so the kustomization does, with **`target`**. In [`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app-json/overlays/dev/kustomization.yaml):

```yaml
patches:
  - path: remove-resources.patch.yaml
    target:                   # every apps/v1 Deployment: no name, so not just one
      group: apps
      version: v1
      kind: Deployment
```

`group` and `version` are the two halves of `apiVersion: apps/v1`. With a `name` too, `name: nginx`, the target is one object, like the last chapters' patches. Without one, it's **every** object that matches: here, every Deployment in the build, so one patch removes the resources from both.

Build the overlay:

```bash
kubectl kustomize manifests/kustomize/nginx-app-json/overlays/dev
```

The containers of the two Deployments, and of the Pod, with the lines in between cut to `...`:

```yaml
  name: dev-nginx-alpha
...
      containers:
      - image: nginx:1.27
        name: nginx
        ports:
        - containerPort: 80
---
  name: dev-reverse-proxy-alpha
...
      containers:
      - image: nginx:1.27
        name: nginx
        ports:
        - containerPort: 80
---
  name: dev-reverse-proxy-pod-alpha
...
  containers:
  - image: nginx:1.27
    name: nginx
    ports:
    - containerPort: 80
    resources:
      limits:
        cpu: 250m
        memory: 128Mi
```

Both Deployments lost their `resources`; the Pod, which isn't a Deployment, kept its own. Leaving it out matters for more than the result: a Pod's containers are at `/spec/containers`, not `/spec/template/spec/containers`, so on the Pod the same path would fail the build. A target covering several kinds needs a patch whose paths exist in all of them.

`target` isn't only for JSON patches. A strategic merge patch with a `target` applies to every match too, and its own `metadata.name` is then ignored.

## 3. YAML or JSON

The patch file can be YAML, as here, or JSON. Only the syntax differs. The same file as `remove-resources.patch.json`:

```json
[
  {"op": "test", "path": "/spec/template/spec/containers/0/name", "value": "nginx"},
  {"op": "remove", "path": "/spec/template/spec/containers/0/resources"}
]
```

Listed with `path: remove-resources.patch.json`, it builds the same output. Use whichever your team writes; YAML allows comments, which a patch full of paths often needs.

That file has a `test` operation, and so does the YAML one. Section 4 is why.

## 4. Paths are brittle

`containers/0` means "whatever container is first", and that's decided by the base, not the patch. Suppose someone adds a BusyBox sidecar to the base's nginx Deployment, **first** in the list, with limits of its own. To try it, add the `busybox` item to [`base/nginx-depl.yaml`](../../manifests/kustomize/nginx-app-json/base/nginx-depl.yaml), before `nginx`:

```yaml
      containers:
        - name: busybox
          image: busybox:1.36.1
          command: ["sleep", "3600"]
          resources:
            limits:
              cpu: 50m
        - name: nginx
          ...
```

Then delete the `- op: test` item from the patch file, its three lines, `op`, `path`, and `value`, so only the `remove` is left, and build again. The build succeeds, and the nginx Deployment's containers read:

```yaml
      containers:
      - command:
        - sleep
        - "3600"
        image: busybox:1.36.1
        name: busybox
      - image: nginx:1.27
        name: nginx
        ports:
        - containerPort: 80
        resources:
          limits:
            cpu: 500m
            memory: 128Mi
```

The patch removed the **sidecar's** resources, and left nginx's. No error, and nothing in the patch looks wrong. A strategic merge patch picks a container by `name`, and wouldn't have been fooled.

That's what the `test` operation in the overlay's file is for:

```yaml
# A JSON patch: a list of operations, each at an explicit path.
# No resources in dev, for the first container of each targeted object.
- op: test                    # stop if container 0 isn't the one we mean
  path: /spec/template/spec/containers/0/name
  value: nginx
- op: remove
  path: /spec/template/spec/containers/0/resources
```

`test` checks that container 0 is `nginx` before anything is removed. Put it back with `git restore manifests/kustomize/nginx-app-json/overlays/dev/remove-resources.patch.yaml`, and build again. With the sidecar still first, the build fails instead of doing the wrong thing:

```text
error: testing value /spec/template/spec/containers/0/name failed: test failed
```

A failed build is the better outcome: someone reads the error, and fixes the path. Put a `test` before any operation on a list index.

Undo the sidecar with `git restore manifests/kustomize/nginx-app-json/base/nginx-depl.yaml`.

## 5. Targeting by label

Besides group, version, kind, and name, a target can select by **`labelSelector`** or **`annotationSelector`**, in the same syntax as `kubectl get -l`: `app=nginx`, `tier in (frontend,backend)`, and so on. That's how one patch reaches "every object of this app", whatever its kind or name.

But "whatever its kind" includes the ones the patch doesn't fit. With `labelSelector: app=nginx` alone, the target matches the nginx Deployment **and** the Service, which has the same label, and no containers:

```text
error: test operation does not apply: is missing path: /spec/template/spec/containers/0/name: missing value
```

Every object a target matches must have the patch's paths. Combine the selector with a kind:

```yaml
    target:
      kind: Deployment
      labelSelector: app=nginx
```

and only the nginx Deployment is patched.

Two more things about matching:

- **The selector sees the base's labels**, not the ones this overlay adds. `labelSelector: env=dev` matches nothing here, even though every object in the build ends up with `env: dev`.
- **A target that matches nothing is skipped, without an error.** Unlike a misspelled name in a patch's `metadata.name`, which fails the build, as in [Introduction to Patching](introduction-to-patching.md#3-a-first-patch), a target that selects nothing does nothing, silently. Check the build.

## 6. Strategic merge or JSON patch?

| | Strategic merge patch | JSON patch |
| --- | --- | --- |
| Written as | A partial object | A list of operations |
| Picks list items by | Key, like a container's `name` | Index, like `containers/0` |
| Removing | `null`, `$patch: delete` | `remove`, explicitly |
| Needs a `target` | No; the object names itself | Yes |
| Fails the build when | The named object doesn't exist | A `remove` path doesn't exist, or a `test` fails |
| Silently does the wrong thing when | A list item's key is misspelled: it's appended | An index points at another item, without a `test` |
| With a `target` that matches nothing | Skipped, silently | Skipped, silently |

Use a **strategic merge patch** by default: it reads like the object, and survives a reordered list. Use a **JSON patch** for what it says better: a removal, a change to one item of a plain list like `args`, or an edit at a path you know won't move, guarded with `test`.

## The Kustomize toolbox

That's the last of Kustomize's main tools. Together, they cover most of what changes between environments, and each has its place:

- **Transformations** for changes across the build: the namespace, names, labels, annotations, images, replica counts.
- **Generators** for ConfigMaps and Secrets, built from files and literals, with names that follow their contents.
- **Strategic merge patches** for any other change to one object, or to a few, by `target`.
- **JSON patches** for removals, and edits at a precise path, guarded with `test`.

Generators make objects; the other three change them. For a change, try transformations, then strategic merge patches, then JSON patches: the first one that can express it is usually the clearest way to write it. [Part 14](../gke-project/project-overview.md) puts them to work, on a real project on GKE.

## Best practices

- **Prefer strategic merge patches**, and reach for JSON patches for removals and precise edits.
- **Guard list indexes with `test`**, so a reordered list fails the build instead of patching the wrong item.
- **Give every `target` a `kind`**, even when selecting by label, so it only matches objects the patch fits.
- **Select by the base's labels**, not labels the same overlay adds.
- **Check the build** after changing a target: one that matches nothing is skipped silently.

---

[← Working with Strategic Merge Patches](strategic-merge-patches.md) · [↑ Contents](../../README.md) · [GKE Project Overview →](../gke-project/project-overview.md)
