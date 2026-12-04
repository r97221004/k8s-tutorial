# Deploying the MongoDB StatefulSet, Part 1

> Deploy MongoDB on GKE, part 1.

---

The namespaces and the credentials are in place. Next is the database itself: the same MongoDB as in [Part 12](../project/project-overview.md), a StatefulSet behind a headless Service, with a script that creates color-api's user. This time it's a Kustomize project, with a base shared by dev and prod. This chapter sets up the folder, and the first two pieces of the base: the script and the Service. [Part 2](mongodb-statefulset-2.md) adds the StatefulSet.

## Before you start

You need the namespaces and Secrets from [Creating Database Credentials for MongoDB](database-credentials.md). Nothing in this chapter touches the cluster: it ends with a build, not an `apply`. Commands run from the repository's root.

## 1. The layout

The database gets a folder of its own, [`color-db/`](../../manifests/gke-project/color-db/):

```text
manifests/gke-project/
├── namespaces/
├── shared-config/
└── color-db/
    ├── _base/
    │   ├── kustomization.yaml
    │   ├── mongo-init.js
    │   └── mongodb-svc.yaml
    ├── dev/                    ← not created yet:
    └── prod/                     later chapters add them
```

It's the base-and-overlays idea from [Bases and Overlays](../kustomize/bases-and-overlays.md), laid out a little differently:

- **`_base`, with an underscore.** Folders sort alphabetically, so `_base` always comes first, above the environments that build on it.
- **`dev/` and `prod/` right next to it**, without an `overlays/` folder around them. One level less of nesting.

Both are conventions, not rules: Kustomize only follows the paths in each `kustomization.yaml`. Part 16 used `base/` and `overlays/<env>/`; this project uses the flatter layout. Pick one per project, and keep to it.

## 2. The init script

[`_base/mongo-init.js`](../../manifests/gke-project/color-db/_base/mongo-init.js) is Part 12's script, unchanged:

```javascript
const dbName = process.env.DB_NAME;
const dbUser = process.env.DB_USER;
const dbPassword = process.env.DB_PASSWORD;

db = db.getSiblingDB(dbName);

console.log(`INITIALIZING : ${dbName}`);
console.log(`INITIALIZING : Creating user ${dbUser}`);

db.createUser({
  user: dbUser,
  pwd: dbPassword,
  roles: [
    {
      role: 'readWrite',
      db: dbName
    }
  ]
});

console.log(`INITIALIZING : Success`);
```

On MongoDB's first start, it creates color-api's user, from three environment variables the StatefulSet will set, with read and write access to its own database only, as [Part 12](../project/headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user) explained.

What's changed is where it lives. In Part 12, it was written inside a ConfigMap's YAML, under `data`, indented. Here it's a plain `.js` file, and Kustomize builds the ConfigMap from it, as in [Generating ConfigMaps](../kustomize/generating-configmaps.md#3-from-a-file). Your editor treats it as JavaScript, and nothing about YAML indentation can break it.

## 3. The Service

[`_base/mongodb-svc.yaml`](../../manifests/gke-project/color-db/_base/mongodb-svc.yaml) is Part 12's too:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: mongodb-svc
  labels:
    app: mongodb
spec:
  clusterIP: None                   # headless: DNS answers with the Pods' own IPs
  selector:
    app: mongodb
  ports:
    - port: 27017                   # MongoDB's port
      targetPort: 27017
```

Headless, `clusterIP: None`, so each MongoDB Pod gets a stable DNS name of its own, like `mongodb-ss-0.mongodb-svc`, as in [Creating the Headless Service and ConfigMaps](../project/headless-service-and-configmaps.md#1-the-headless-service). No namespace: the environment folders set it.

## 4. The base's kustomization

[`_base/kustomization.yaml`](../../manifests/gke-project/color-db/_base/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

# No namespace here: the dev and prod folders choose it.

resources:
  - mongodb-svc.yaml

labels:
  - includeTemplates: true    # on every object and its Pods, but not in selectors
    pairs:
      app: mongodb
      project: proj-gke

configMapGenerator:
  - name: mongodb-init-colordb    # keeps its hash: only this folder refers to it
    files:
      - mongo-init.js
```

- **`resources`** has only the Service, for now. The StatefulSet joins it in Part 2.
- **`labels`** puts `app: mongodb` and `project: proj-gke` on every object, and, with `includeTemplates`, on the Pods the StatefulSet will create. Not in the selectors: the Service already selects `app: mongodb`, as written. That's the `labels` field from [Transformations](../kustomize/transformations.md#3-labels-labels-and-why-not-commonlabels), rather than the deprecated `commonLabels`, which would have put both labels in every selector.
- **`configMapGenerator`** builds `mongodb-init-colordb` from the script, with the key `mongo-init.js`, the file's name. The same ConfigMap name as Part 12's.

**Settle these labels now.** `includeTemplates` reaches further than the Pod template: on a StatefulSet, it also labels the `volumeClaimTemplates`, the template for each Pod's claim. And a StatefulSet's `volumeClaimTemplates` can't be changed once it exists. So once Part 2's StatefulSet is deployed, changing `project`, or adding a label here, makes the next `apply` fail, until the StatefulSet is deleted and created again. It's the same trap as `commonLabels` and selectors, in a different field. Choose the labels before the StatefulSet joins the base, and leave them.

The ConfigMap **keeps its hash suffix**, unlike the credentials. Its only reader will be the StatefulSet, in this same base, so Kustomize rewrites the reference, as [Generating Secrets](../kustomize/generating-secrets.md#3-referring-to-a-generated-name) showed. And if the script ever changes, the hash changes, and so does the StatefulSet's Pod template.

## 5. Build it

The base isn't applied on its own, but it builds, to check what's there so far:

```bash
kubectl kustomize manifests/gke-project/color-db/_base
```

```yaml
apiVersion: v1
data:
  mongo-init.js: |
    const dbName = process.env.DB_NAME;
    ...
    console.log(`INITIALIZING : Success`);
kind: ConfigMap
metadata:
  labels:
    app: mongodb
    project: proj-gke
  name: mongodb-init-colordb-bbmk7d66fh
---
apiVersion: v1
kind: Service
metadata:
  labels:
    app: mongodb
    project: proj-gke
  name: mongodb-svc
spec:
  clusterIP: None
  ports:
  - port: 27017
    targetPort: 27017
  selector:
    app: mongodb
```

The ConfigMap, with the script, both labels, and a hash. The Service, with both labels on it, and only `app: mongodb` in its selector. The script is cut short above; the build has all of it.

## Best practices

- **Give each app of a project its own folder**, with a base and one folder per environment.
- **Keep scripts and config files as files**, and let Kustomize turn them into ConfigMaps.
- **Keep the hash on ConfigMaps only read inside the same build.** Turn it off only for names read from outside.
- **Use `labels`, not `commonLabels`**, and keep selectors to the labels they already had.
- **Settle a StatefulSet's labels before deploying it**: `includeTemplates` puts them in its `volumeClaimTemplates`, which can't change later.
- **Pick one folder convention per project**, `_base/` beside the environments, or `base/` and `overlays/`, and stick to it.

---

[← Creating Database Credentials for MongoDB](database-credentials.md) · [↑ Contents](../../README.md) · [Deploying the MongoDB StatefulSet, Part 2 →](mongodb-statefulset-2.md)
