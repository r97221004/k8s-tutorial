# Introduction to Patching

> Change parts of objects with patches.

---

So far, the overlays have changed the base with transformations and generators: a name prefix and suffix, labels, annotations, a newer image, a replica count, generated ConfigMaps and Secrets. Transformations are broad: each one applies to every object it matches, across the whole build. Sometimes that's too broad, and you need to change **one object**, or a field no transformation covers, like a container's resources. That's what **patches** are for. In this chapter, you'll see where `images` reaches too far, write a first patch, and see how Kustomize merges it into the base's object.

## Before you start

Nothing touches the cluster: everything is built with `kubectl kustomize`. This chapter has its own copy of the app, [`manifests/kustomize/nginx-app-patches/`](../../manifests/kustomize/nginx-app-patches/); `git pull` if your copy doesn't have it yet. Commands run from the repository's root.

The base has two changes from the last chapters:

- A second Deployment, [`reverse-proxy-depl.yaml`](../../manifests/kustomize/nginx-app-patches/base/reverse-proxy-depl.yaml), a reverse proxy that **also runs `nginx:1.27`**, in a container also called `nginx`. It's listed in the base's `resources`.
- The nginx Deployment's container has resource **limits**, `memory: 128Mi` and `cpu: 500m`, for section 4.

The generators are gone from the dev overlay, to keep its output short.

## 1. Where `images` reaches too far

The last chapters' dev overlay moved nginx to a newer tag with `images`:

```yaml
images:
  - name: nginx       # every image called nginx, whatever its tag
    newTag: "1.28"
```

With the reverse proxy in the base, that changes both Deployments. To see it, put those lines in this chapter's dev overlay, [`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app-patches/overlays/dev/kustomization.yaml), replacing everything from the `# No images transformation` comment to the end of the file, and list the Deployments' names and images:

```bash
kubectl kustomize manifests/kustomize/nginx-app-patches/overlays/dev | grep -E 'image:|^  name: dev-(nginx|reverse-proxy)-alpha$'
```

Both get the new tag:

```text
  name: dev-nginx-alpha
      - image: nginx:1.28
  name: dev-reverse-proxy-alpha
      - image: nginx:1.28
```

Undo the edit with `git restore manifests/kustomize/nginx-app-patches/overlays/dev/kustomization.yaml` before moving on.

`images` matches by **image name**, not by object: every container running `nginx`, in every object in the build, gets the new tag. If the plan was to try 1.28 on the website only, and leave the reverse proxy alone, `images` can't say so. The same goes for the other transformations: they choose what to change by kind, name, or image, across the build, and only for the fields they know.

## 2. The `patches` field

A patch like the ones in this chapter names **one object**, and says what to change in it. Patches go in the kustomization's `patches` field.

You'll also see two older fields in many examples, `patchesStrategicMerge` and `patchesJson6902`. Like `commonLabels`, they still work, but they're **deprecated**, and Kustomize says so on every build:

```text
# Warning: 'patchesStrategicMerge' is deprecated. Please use 'patches' instead. Run 'kustomize edit fix' to update your Kustomization automatically.
```

`patches` takes both kinds of patch those fields took, so use it for everything.

## 3. A first patch

The dev overlay, [`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app-patches/overlays/dev/kustomization.yaml), drops `images`, and has one patch instead. Here's how it begins; section 4 shows the rest:

```yaml
patches:
  - patch: |-
      apiVersion: apps/v1
      kind: Deployment
      metadata:
        name: nginx                 # the object to patch, by its name in the base
      spec:
        template:
          spec:
            containers:
              - name: nginx         # matches the base's container: merged into it
                image: nginx:1.28
```

This patch is written **inline**: the `|-` makes the rest a block of text, which Kustomize reads as YAML. And that YAML looks like a Deployment, because it is one, **a partial one**. It has three parts:

- **`apiVersion` and `kind`**: which kind of object, so Kustomize knows its schema.
- **`metadata.name`**: which object of that kind. It's the name **in the base**, `nginx`, not the final `dev-nginx-alpha`: the overlay's prefix and suffix don't change how you refer to the base's objects, just as with `replicas`.
- **Only the fields to change**, at their full path. Everything left out, the selector, the labels, the ports, stays as the base has it.

Build the overlay, and list the names and images again:

```bash
kubectl kustomize manifests/kustomize/nginx-app-patches/overlays/dev | grep -E 'image:|^  name: dev-(nginx|reverse-proxy)-alpha$'
```

```text
  name: dev-nginx-alpha
      - image: nginx:1.28
        image: busybox:1.36.1
  name: dev-reverse-proxy-alpha
      - image: nginx:1.27
```

The nginx Deployment's `nginx` container has `nginx:1.28`, and the reverse proxy's still has `nginx:1.27`. The `busybox` image comes from the rest of the patch, in section 4.

If the name matches nothing, the build fails, rather than doing nothing. The usual mistake is the final name, `dev-nginx-alpha`, instead of the base's:

```text
error: no matches for Id Deployment.v1.apps/dev-nginx-alpha.[noNs]; failed to find unique target for patch Deployment.v1.apps/dev-nginx-alpha.[noNs]
```

## 4. How a patch is merged

A partial Deployment, laid over a full one, raises a question: what happens to the fields the patch doesn't mention, and to lists like `containers`? Kustomize **merges** the two, by these rules:

| In the patch | In the base | Result |
| --- | --- | --- |
| A key, like `image` | The same key | The patch's value **replaces** the base's |
| A key | No such key | The key is **added** |
| Nothing | A key | The base's key is **kept** |
| A container `name: nginx` | A container `name: nginx` | The two are **merged**, by the rules above |
| A container `name: busybox` | No such container | The container is **appended** to the list |
| A plain list, like `command` or `args` | A plain list | The patch's list **replaces** the base's, whole |

The two container rows are the interesting ones. A plain YAML merge would replace the whole `containers` list with the patch's, and the base's ports would be lost. Kustomize knows that, in a Pod spec, containers are identified by their `name`, so it merges the list item by item. That's why the patch repeats `name: nginx`: it's the key that picks the container, not a field to change.

Two consequences are easy to miss:

- **A wrong `name` doesn't fail.** Write `name: ngnix`, and no container matches, so the patch's container is appended: a second, half-written container, next to the untouched `nginx`. The build succeeds, and only reading the output shows it.
- **Lists without a key are replaced, not merged.** Items in `command` or `args` are plain strings, with no `name` to match them by. If the base has `args: ["--port", "80", "--verbose"]` and the patch `args: ["--port", "8080"]`, the result is `["--port", "8080"]`: `--verbose` is gone. To change one argument, the patch repeats the whole list.

The full patch in the dev overlay uses the first five rows:

```yaml
            containers:
              - name: nginx         # matches the base's container: merged into it
                image: nginx:1.28
                resources:
                  requests:         # new keys: added
                    memory: 128Mi
                    cpu: 100m
                  limits:
                    memory: 256Mi   # an existing key: replaced; cpu is kept
              - name: busybox       # no container by this name: appended
                image: busybox:1.36.1
                command: ["sleep", "3600"]
```

In the build, the nginx Deployment's containers read:

```yaml
      containers:
      - image: nginx:1.28
        name: nginx
        ports:
        - containerPort: 80
        resources:
          limits:
            cpu: 500m
            memory: 256Mi
          requests:
            cpu: 100m
            memory: 128Mi
      - command:
        - sleep
        - "3600"
        image: busybox:1.36.1
        name: busybox
```

- `image` was replaced, and `ports`, which the patch didn't mention, was kept.
- In `resources`, `requests` was added, `limits.memory` went from `128Mi` to `256Mi`, and `limits.cpu`, `500m`, was kept. The merge goes key by key, down to the last level.
- `busybox` didn't exist, so it was appended: a second container, in dev only. That's how an overlay adds a sidecar, a debugging tool, say, without touching the base. (Its `sleep 3600` only keeps it running, for an hour at a time: BusyBox has no long-running process of its own, and without a command would exit straight away.)

This kind of patch, a partial object merged with these rules, is a **strategic merge patch**. The "strategic" part is the knowledge of each field, like containers being keyed by `name`. The next chapter looks at it more closely, with patches in their own files, and patches that remove a field instead of setting one.

## 5. Transformation or patch?

Both change the base from an overlay. Use the narrowest tool that does the job:

- **A transformation**, when the change applies across the build, or the field has one: the namespace, names, labels, annotations, an image used everywhere, a replica count. It's shorter, and says what it means.
- **A patch**, when the change is for one object, or for a field no transformation covers: resources, probes, environment variables, an extra container.

## Best practices

- **Use `patches`**, not the deprecated `patchesStrategicMerge` and `patchesJson6902`.
- **Prefer a transformation** when one covers the change; patch only what it can't reach.
- **Refer to the base's names** in a patch, not the final ones with the prefix and suffix.
- **Write only what changes.** The patch's other fields are only there to locate them: `apiVersion`, `kind`, `metadata.name`, and the `name` of each list item.
- **Check the build** after writing a patch: a wrong container name appends a new container without an error, and a plain list like `args` replaces the base's whole.

---

[← Generating Secrets](generating-secrets.md) · [↑ Contents](../../README.md) · [Working with Strategic Merge Patches →](strategic-merge-patches.md)
