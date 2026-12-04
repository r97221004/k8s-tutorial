# Generating ConfigMaps

> Generate ConfigMaps from files and literals.

---

[Part 11](../configmaps-secrets/introduction-to-configmaps.md) wrote ConfigMaps as YAML, or created them with `kubectl create configmap`. Kustomize has a third way: **generators**. You say where the data is, a few values written in place, a script, or an `.env` file, and Kustomize builds the ConfigMap at build time. The data stays in files that are easy to edit, and each environment's overlay can generate its own. In this chapter, you'll add three ConfigMaps to the dev overlay, one from each kind of source, and see what Kustomize makes of them.

## Before you start

Nothing touches the cluster: everything here is built with `kubectl kustomize`. This chapter has its own copy of the app, [`manifests/kustomize/nginx-app-generators/`](../../manifests/kustomize/nginx-app-generators/), the last chapter's with a generator added to the dev overlay. `git pull` if your copy doesn't have it yet. Commands run from the repository's root.

nginx doesn't read any of these ConfigMaps. They're examples of the three sources, on an overlay you already know; [Part 17](../gke-project/project-overview.md) generates ones an app really uses.

## 1. The generator

The dev overlay, [`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app-generators/overlays/dev/kustomization.yaml), is the last chapter's, with `resources` moved to the top, to see at a glance what's included, and two new fields at the bottom:

```yaml
configMapGenerator:
  - name: feature-flag-config      # from key=value pairs written here
    literals:
      - use_db=true
      - expose_metrics=true
      - some_other_feature=true
  - name: db-init-config           # from a file: one key, the file's contents
    files:
      - init.js=db-init.js         # key init.js; without "init.js=", the key is the file's name
  - name: local-config             # from an env file: one key per line
    envs:
      - .env.local

generatorOptions:
  disableNameSuffixHash: true      # for every generator here; only for readability, see section 5
```

`configMapGenerator` is a list: each entry is one ConfigMap, with its own name, and its own source. Section 5 comes back to `generatorOptions`. Build the overlay:

```bash
kubectl kustomize manifests/kustomize/nginx-app-generators/overlays/dev
```

The three ConfigMaps come first, ahead of the Service and the Deployment. Their labels and annotations are trimmed here; the rest is as built.

## 2. From literals

```yaml
apiVersion: v1
data:
  expose_metrics: "true"
  some_other_feature: "true"
  use_db: "true"
kind: ConfigMap
metadata:
  labels:
    env: dev
  name: dev-feature-flag-config-alpha
```

Each `key=value` under `literals` became a key of `data`, like `kubectl create configmap --from-literal`. The values are quoted: a ConfigMap holds strings only, so `true` is the text `"true"`, and the app reading it decides what it means.

Literals suit a few short values, like these feature flags, that belong right in the overlay.

The name, too, went through the overlay's transformations: `dev-` before it, `-alpha` after it, and the overlay's labels and annotations on it. Generated objects are treated like any other in the kustomization.

## 3. From a file

[`db-init.js`](../../manifests/kustomize/nginx-app-generators/overlays/dev/db-init.js) is an ordinary script, in the overlay's folder:

```javascript
// An example script, as a ConfigMap might deliver it to a database container.
console.log('Initializing db');
console.log('Performing some operations');
console.log('Successfully initialized');
```

```yaml
apiVersion: v1
data:
  init.js: |
    // An example script, as a ConfigMap might deliver it to a database container.
    console.log('Initializing db');
    console.log('Performing some operations');
    console.log('Successfully initialized');
kind: ConfigMap
metadata:
  labels:
    env: dev
  name: dev-db-init-config-alpha
```

One key, holding the whole file, as a multi-line string. That's what [Part 12's](../project/headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user) `mongo-init.js` needed, written by hand there, inside the YAML. Here, the script stays a `.js` file: your editor highlights it, and it can be linted and tested like any other script, with no YAML around it to get wrong.

The key is `init.js` because the entry says `init.js=db-init.js`. Without the `init.js=` part, the key is the file's name, `db-init.js`. Name the key for what reads it: a Pod mounting this ConfigMap as a volume gets a file named after the key.

## 4. From an env file

[`.env.local`](../../manifests/kustomize/nginx-app-generators/overlays/dev/.env.local):

```text
ENVIRONMENT=local
DB_HOST=http://localhost
```

```yaml
apiVersion: v1
data:
  DB_HOST: http://localhost
  ENVIRONMENT: local
kind: ConfigMap
metadata:
  labels:
    env: dev
  name: dev-local-config-alpha
```

`envs` reads the file line by line, and each `KEY=value` line becomes its own key, like `kubectl create configmap --from-env-file`. That's the format a Pod's `envFrom` wants, as in [Passing ConfigMaps as Environment Variables](../configmaps-secrets/configmaps-as-env-vars.md).

### `envs` or `files`?

The same `.env.local` under `files` instead would build to something else:

```yaml
data:
  .env.local: |
    ENVIRONMENT=local
    DB_HOST=http://localhost
```

One key, named after the file, holding the whole file, unparsed. Both are right, for different uses:

| | `envs` | `files` |
|---|---|---|
| **Expects** | `KEY=value` lines | Any content |
| **Makes** | One key per line | One key for the whole file |
| **For** | Environment variables | A file the app reads, like a script or a config file |

## 5. The hash suffix

Without `generatorOptions`, the names would end differently:

```text
name: dev-db-init-config-alpha-9c76hctbb5
name: dev-feature-flag-config-alpha-22kc56b95m
name: dev-local-config-alpha-m9tgt264fd
```

By default, Kustomize adds a **hash of the contents** to every generated name. Change the data, and the hash changes: removing `some_other_feature` from the literals turns `22kc56b95m` into `mbb4hmfg2k`. A changed ConfigMap is a new ConfigMap, with a new name.

That's useful. Kustomize also rewrites references to the name, in the same build: a Deployment that reads `feature-flag-config` with `configMapRef` gets the hashed name. So when the data changes, the Deployment's Pod template changes too, and its Pods roll out with the new values. A ConfigMap edited in place, under the same name, doesn't do that. Environment variables keep the values from start-up. Mounted files do update, as [Mounting ConfigMaps as Volumes](../configmaps-secrets/configmaps-as-volumes.md) showed, but only an app that rereads them notices. With the hash, every Pod restarts, and all of them get the same new values.

There are two ways to turn the hash off:

- **For one generator**, with an `options` field on its entry:

  ```yaml
  - name: feature-flag-config
    options:
      disableNameSuffixHash: true
    literals:
      ...
  ```

- **For every generator in the file**, with `generatorOptions`, as this overlay does. `generatorOptions` can also give every generated object the same `labels` and `annotations`.

Turn it off when something outside the kustomization refers to the name, and can't follow a changing hash: another folder's manifests, as in [Creating Database Credentials for MongoDB](../gke-project/database-credentials.md#3-the-kustomization). Otherwise, keep it, for the automatic rollouts. This overlay turns it off only to keep the names above short to read.

## Best practices

- **Keep configuration in files**, scripts as scripts and env files as env files, and let Kustomize turn them into ConfigMaps.
- **Use `literals` for a few short values**, `envs` for environment variables, and `files` for files an app reads.
- **Name keys for what reads them**, with `key=file` when the file's name isn't the right key.
- **Keep the hash suffix** unless something outside the kustomization needs a fixed name. It makes a changed ConfigMap roll out its Pods.
- **Build before applying**, to check that every key ended up where you meant.

---

[← Working with Transformations](working-with-transformations.md) · [↑ Contents](../../README.md) · [Generating Secrets →](generating-secrets.md)
