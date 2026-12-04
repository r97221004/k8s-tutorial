# Generating Secrets

> Generate Secrets, and link them to the objects that use them.

---

[Generating ConfigMaps](generating-configmaps.md) built ConfigMaps from literals, files, and an `.env` file. `secretGenerator` does the same for **Secrets**: same sources, same options, and a Secret at the end instead of a ConfigMap. Then the question that matters: how does a Deployment refer to something whose final name, with a prefix, a suffix, and a hash, it can't know in advance? In this chapter, you'll move the `.env` file's values into a Secret, add credentials to it, and see Kustomize link a Deployment to the generated names.

## Before you start

As in the last chapter, nothing touches the cluster: everything is built with `kubectl kustomize`. This chapter has its own copy of the app, [`manifests/kustomize/nginx-app-secrets/`](../../manifests/kustomize/nginx-app-secrets/); `git pull` if your copy doesn't have it yet. Commands run from the repository's root.

## 1. Credentials in an `.env` file

The last chapter's `.env.local` held a host and an environment name. Add credentials to it, and it's no longer configuration, but a secret: it belongs in a Secret, not a ConfigMap, and **not in Git**.

So this chapter's `.env.local` isn't in the repository. The `.gitignore` ignores it, and you create it:

```bash
printf '%s\n' \
  ENVIRONMENT=local \
  DB_HOST=http://localhost \
  DB_USERNAME=local_db \
  DB_PASSWORD=local_password \
  > manifests/kustomize/nginx-app-secrets/overlays/dev/.env.local
```

These are lab values for a local database, printed on this page anyway. That's the usual role of an `.env` file: each developer keeps their own, with their own local credentials, and none of them is committed. For real passwords, generate them, as [Creating Database Credentials for MongoDB](../gke-project/database-credentials.md#4-the-passwords) does.

## 2. The secret generator

In the dev overlay, [`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app-secrets/overlays/dev/kustomization.yaml), the `local-config` entry moves from `configMapGenerator` to a new `secretGenerator`:

```yaml
configMapGenerator:
  - name: feature-flag-config      # from key=value pairs written here
    literals:
      - use_db=true
      - expose_metrics=true
      - some_other_feature=true
  - name: db-init-config           # from a file: one key, the file's contents
    files:
      - init.js=db-init.js

secretGenerator:
  - name: local-config             # from an env file, which stays out of Git
    envs:
      - .env.local
    type: Opaque                   # a generic Secret, the default
```

`secretGenerator` takes the same sources as `configMapGenerator`: `literals`, `files`, and `envs`. And one more field, **`type`**, the Secret's type, as in [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md#5-types-of-secrets). `Opaque`, a generic Secret, is the default, so the line only says so explicitly. A `kubernetes.io/tls` Secret, say, would need `type: kubernetes.io/tls`, and the two keys that type expects.

`generatorOptions`, which turned off the hash last chapter, is gone: this chapter keeps the hash, for section 4.

Build the overlay:

```bash
kubectl kustomize manifests/kustomize/nginx-app-secrets/overlays/dev
```

The Secret, with its labels and annotations trimmed:

```yaml
apiVersion: v1
data:
  DB_HOST: aHR0cDovL2xvY2FsaG9zdA==
  DB_PASSWORD: bG9jYWxfcGFzc3dvcmQ=
  DB_USERNAME: bG9jYWxfZGI=
  ENVIRONMENT: bG9jYWw=
kind: Secret
metadata:
  name: dev-local-config-alpha-t6tt68gttf
type: Opaque
```

One key per line of the file, as with the ConfigMap, but **base64-encoded**, as every Secret's `data` is. That's encoding, not encryption, as [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md#2-base64-isnt-encryption) said: anyone who sees the output can decode it. So the warning from [Creating Database Credentials for MongoDB](../gke-project/database-credentials.md#5-apply-them) applies here too: don't share the output of `kubectl kustomize` for a folder with secrets.

The name has the overlay's prefix and suffix, and a hash. Created with the `printf` above, your file is byte for byte the same, and so is the hash, `t6tt68gttf`: it's computed from the contents. Change a single character, even a trailing newline, and the hash changes.

## 3. Referring to a generated name

A generated Secret or ConfigMap is only useful if a Pod reads it. But its final name is `dev-local-config-alpha-t6tt68gttf`, and changes whenever the data does. No manifest can hard-code that.

It doesn't have to. To see how, the dev overlay has a small extra Deployment, [`nginx-dev-depl.yaml`](../../manifests/kustomize/nginx-app-secrets/overlays/dev/nginx-dev-depl.yaml), which reads both, by the names written in the generators:

```yaml
    spec:
      containers:
        - name: nginx
          image: nginx:1.27
          envFrom:
            - secretRef:
                name: local-config        # the generator's name, not the final one
          volumeMounts:
            - name: db-config
              mountPath: /db/config
      volumes:
        - name: db-config
          configMap:
            name: db-init-config          # the generator's name, not the final one
```

It's listed in the overlay's `resources`, next to the base:

```yaml
resources:
  - ../../base
  - nginx-dev-depl.yaml    # dev only, to show name references
```

In the build, its Pod spec reads:

```yaml
    spec:
      containers:
      - envFrom:
        - secretRef:
            name: dev-local-config-alpha-t6tt68gttf
        image: nginx:1.28
        name: nginx
        volumeMounts:
        - mountPath: /db/config
          name: db-config
      volumes:
      - configMap:
          name: dev-db-init-config-alpha-9c76hctbb5
        name: db-config
```

Kustomize replaced both names with the final ones: prefix, suffix, and hash. It finds every reference to a generated name, in `secretRef`, `configMapRef`, `secretKeyRef`, a volume's `configMap` or `secret`, and the like, and keeps it in step. Change `DB_PASSWORD` in `.env.local`, and the Secret gets a new hash, the Deployment's reference follows, and its Pods roll out with the new value.

One condition: the object that refers to the name must be **in the same build**, listed in `resources`, here or in the base. Kustomize can only rewrite what it reads. A Deployment applied from another folder would still say `local-config`, and find nothing by that name. That's when a fixed name, with `disableNameSuffixHash`, is the right choice, as in [Generating ConfigMaps](generating-configmaps.md#5-the-hash-suffix).

### Old versions stay behind

The hash has a cost. Each new hash is a new Secret, and `kubectl apply -k` creates it, but doesn't delete the old one: `apply` only creates and updates what's in the build, and the old name isn't in it anymore. Change the password three times, and the cluster holds four Secrets, three of them with old passwords, and nothing using them.

Delete them by hand, once the Pods have rolled out. The overlay's labels make them easy to find:

```bash
kubectl get secrets -l env=dev
```

Every generated Secret from this overlay is listed, with its hash; delete the ones whose names aren't in the current build. The same goes for generated ConfigMaps, with `kubectl get configmaps -l env=dev`, though an old ConfigMap only holds old settings, not old passwords.

### Transformations apply too

Notice, too, that the image became `nginx:1.28`. The overlay's `images` transformation applies to every object in the build, including this one. That's the same rule: what's in the build gets the overlay's changes, and what isn't, doesn't.

## Best practices

- **Generate Secrets from files Git ignores**, and keep only the `kustomization.yaml` in Git.
- **Refer to generated objects by their generator's name.** Kustomize fills in the final name.
- **Keep the referring objects in the same build** as the generator, so the references are rewritten, and the hash can trigger rollouts.
- **Don't share `kubectl kustomize` output** for a folder with secrets: it contains them, base64-encoded.
- **Set `type`** whenever the Secret isn't a generic one.
- **Delete old generated Secrets** after a change has rolled out: `apply` leaves them behind, with their old values.

---

[← Generating ConfigMaps](generating-configmaps.md) · [↑ Contents](../../README.md) · [Introduction to Patching →](introduction-to-patching.md)
