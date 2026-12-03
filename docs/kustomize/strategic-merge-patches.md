# Working with Strategic Merge Patches

> Patch objects with strategic merge patches.

---

[Introduction to Patching](introduction-to-patching.md) wrote one inline patch, and called it a **strategic merge patch**: a partial object, merged into the base's by field-aware rules. One patch inline is fine. Several, each a few dozen lines, would bury the kustomization. In this chapter, you'll move patches into their own files, one change per file, see what happens when several patches touch the same object, and remove fields as well as set them.

## Before you start

Nothing is created on the cluster: everything is built with `kubectl kustomize`. One step in section 4 asks the API server to check a build, with a dry run, so you need the cluster on `node-1` for that one. This chapter has its own copy of the app, [`manifests/kustomize/nginx-app-smp/`](../../manifests/kustomize/nginx-app-smp/); `git pull` if your copy doesn't have it yet. Commands run from the repository's root.

The base is the last chapter's, with one change: the reverse proxy's container now has **limits** too, `memory: 128Mi` and `cpu: 250m`, for section 4. The dev overlay brings back the `db-init-config` generator from [Generating ConfigMaps](generating-configmaps.md#3-from-a-file), for one of the patches to mount.

## 1. Patches in their own files

The dev overlay's folder:

```text
overlays/dev/
├── kustomization.yaml
├── db-init.js
├── use-newer-tag.patch.yaml
├── update-resources.patch.yaml
├── mount-db-init.patch.yaml
└── remove-proxy-limits.patch.yaml
```

And its `patches` field, in [`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app-smp/overlays/dev/kustomization.yaml):

```yaml
configMapGenerator:
  - name: db-init-config           # mounted into nginx by mount-db-init.patch.yaml
    files:
      - init.js=db-init.js

patches:                           # applied in this order, each to the result of the last
  - path: use-newer-tag.patch.yaml
  - path: update-resources.patch.yaml
  - path: mount-db-init.patch.yaml
  - path: remove-proxy-limits.patch.yaml
```

`path` instead of `patch`: the entry names a file, relative to the kustomization, and the file holds what the inline block held. Nothing else changes; Kustomize reads the file and merges it the same way.

Files have two advantages over inline patches:

- **One change per file, named for what it does.** The `patches` list reads like a summary of how dev differs from the base, and a reviewer sees in the file list what a change touches.
- **Real YAML.** An inline patch is a block of text inside YAML; a file is YAML your editor can check, and indent, on its own.

The `.patch.yaml` ending isn't required; it's a common convention, so a patch isn't mistaken for a full manifest. That matters because a patch **isn't** a valid object on its own: it has no selector, no labels, no ports. An editor that checks files against the Kubernetes schema will flag it, and `kubectl apply -f` on it fails, with `spec.selector: Required value` among other errors. It's only meaningful as a patch.

One thing files don't give you: sharing one between overlays. A `path` must be in the kustomization's folder or below it, and `../use-newer-tag.patch.yaml`, listed in the prod overlay, fails by design. The error, with the paths shortened:

```text
Error: trouble configuring builtin PatchTransformer with config: `
path: ../use-newer-tag.patch.yaml
`: security; file '.../overlays/use-newer-tag.patch.yaml' is not in or below '.../overlays/prod'
```

Kustomize only reads files inside the folder it's building, so a kustomization can't pull in arbitrary files from elsewhere on disk. A change that every environment needs belongs in the base.

## 2. The patches

Each file is a partial Deployment, as in the last chapter: `apiVersion`, `kind`, `metadata.name`, and only the fields to change. [`use-newer-tag.patch.yaml`](../../manifests/kustomize/nginx-app-smp/overlays/dev/use-newer-tag.patch.yaml) is the last chapter's image change:

```yaml
# Try the next nginx release on the website only; the reverse proxy keeps the base's.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx
spec:
  template:
    spec:
      containers:
        - name: nginx
          image: nginx:1.28
```

[`update-resources.patch.yaml`](../../manifests/kustomize/nginx-app-smp/overlays/dev/update-resources.patch.yaml) is its `resources` part, unchanged: requests added, `limits.memory` raised to `256Mi`.

[`mount-db-init.patch.yaml`](../../manifests/kustomize/nginx-app-smp/overlays/dev/mount-db-init.patch.yaml) adds a volume, and mounts it:

```yaml
# Mount the generated ConfigMap into the website's container.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx
spec:
  template:
    spec:
      containers:
        - name: nginx
          volumeMounts:
            - name: db-init
              mountPath: /db/config
      volumes:
        - name: db-init
          configMap:
            name: db-init-config   # the generator's name: Kustomize fills in the final one
```

Two lists this time, `volumeMounts` and `volumes`. Both are keyed like `containers`: volume mounts by `mountPath`, volumes by `name`. The base has neither, so both items are added.

The fourth file patches a different object, the `reverse-proxy` Deployment: each patch names its own object, and one overlay can patch as many objects as it needs, one file each. It also removes a field instead of setting one, which gets its own section, section 4.

## 3. Build it

```bash
kubectl kustomize manifests/kustomize/nginx-app-smp/overlays/dev
```

The nginx Deployment's Pod spec:

```yaml
    spec:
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
        volumeMounts:
        - mountPath: /db/config
          name: db-init
      volumes:
      - configMap:
          name: dev-db-init-config-alpha-9c76hctbb5
        name: db-init
```

Three patches, one container: the image from the first, the resources from the second, the mount from the third. None of them repeats the others' fields, and none needs to.

And the ConfigMap's name: the patch said `db-init-config`, and the build says `dev-db-init-config-alpha-9c76hctbb5`, with the prefix, suffix, and hash. A reference written in a patch is rewritten like one in the base, as [Generating Secrets](generating-secrets.md#3-referring-to-a-generated-name) showed: patches can refer to generated objects by the generator's name too.

### Order

The patches are applied in the order listed, each to the result of the last. Here they touch different fields, so the order doesn't show. When two patches set the **same** field, it does: the later one wins. Add a fifth patch setting `image: nginx:1.29` at the end of the list, and the build has `nginx:1.29`; put it first, and `use-newer-tag.patch.yaml` overwrites it with `nginx:1.28`.

That's rarely what you want. Keep each field in one patch, and the order stops mattering.

## 4. Removing a field

A patch sets what it lists, and keeps everything else, so a plain partial object can't remove anything. Strategic merge patches have two ways to say "remove".

**A key: set it to `null`.** [`remove-proxy-limits.patch.yaml`](../../manifests/kustomize/nginx-app-smp/overlays/dev/remove-proxy-limits.patch.yaml) takes the reverse proxy's limits away in dev:

```yaml
# No limits on the reverse proxy in dev: null removes the key, and only that key.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: reverse-proxy
spec:
  template:
    spec:
      containers:
        - name: nginx
          resources:
            limits: null
```

In the build, the reverse proxy's container has no limits:

```yaml
      containers:
      - image: nginx:1.27
        name: nginx
        ports:
        - containerPort: 80
        resources: {}
```

`null` removes exactly the key it's set on, `limits`, and the merge keeps the rest of `resources`. Here there's no rest, so an empty `resources: {}` is left, which means the same as none. Had the base set requests too, they'd still be there. `resources: null` would remove the whole map, requests included: put the `null` as deep as what you mean to remove.

**A list item: `$patch: delete`.** A key inside a list item doesn't remove the item; for that, the item gets a directive. The `name` picks the item, and `$patch: delete` removes it, with all its fields. That's how an overlay takes away a sidecar the base adds.

Kustomize doesn't check what's left. To see it, save this patch in `overlays/dev/` as `delete-nginx-container.patch.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx
spec:
  template:
    spec:
      containers:
        - name: nginx        # the item to remove, by its key
          $patch: delete
```

and add it to the end of the overlay's `patches`:

```yaml
  - path: delete-nginx-container.patch.yaml
```

The build succeeds, and the nginx Deployment has `containers: []`. Only the API server notices. A server-side dry run, which sends the objects for validation without creating them, shows it. Its output ends with:

```bash
kubectl apply -k manifests/kustomize/nginx-app-smp/overlays/dev --dry-run=server
```

```text
The Deployment "dev-nginx-alpha" is invalid: spec.template.spec.containers: Required value
```

Delete the file and its line in `patches` afterwards.

Both work, but both are easy to miss in a long file. And a plain list like `args` has no key, so neither picks one item out of it: to drop the second argument, the patch rewrites the whole list without it, as [Introduction to Patching](introduction-to-patching.md#4-how-a-patch-is-merged) showed. For removals, the [next chapter](json-patches.md)'s JSON patches are often clearer: an explicit `remove`, at an explicit path.

## Best practices

- **Put patches in files**, one change each, named for what it does, and list them with `path`.
- **Keep each field in one patch.** Then the order of `patches` doesn't matter, and nothing is silently overwritten.
- **Refer to generated names by the generator's name** in patches too; Kustomize fills in the final one.
- **Remove with `null` or `$patch: delete`**, and check the result with `--dry-run=server`: Kustomize won't tell you if what's left is invalid.
- **Don't `apply -f` a patch file.** It's only meaningful through the kustomization.

---

[← Introduction to Patching](introduction-to-patching.md) · [↑ Contents](../../README.md) · [Working with JSON Patches →](json-patches.md)
