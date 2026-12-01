# Creating the StatefulSet

> Write the StatefulSet that runs the database.

---

Everything MongoDB needs is in place: the [Secrets](database-credentials.md) with the passwords, the [headless Service](headless-service-and-configmaps.md#1-the-headless-service) that will name its Pods, and the [ConfigMap](headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user) with the script that creates color-api's user. In this chapter you'll write the StatefulSet that ties them together, and read it piece by piece. [Deploying and Validating the StatefulSet](deploying-the-statefulset.md) runs it.

## Before you start

You need the objects from the last two chapters:

```bash
kubectl get service,configmap,secret -l app=mongodb
```

```text
NAME                  TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)     AGE
service/mongodb-svc   ClusterIP   None         <none>        27017/TCP   5m

NAME                             DATA   AGE
configmap/mongodb-init-colordb   1      5m

NAME                           TYPE     DATA   AGE
secret/mongodb-colordb-creds   Opaque   2      10m
secret/mongodb-root-creds      Opaque   2      10m
```

And the `local-path` StorageClass, which [Project Overview](project-overview.md#before-you-start) checked. Everything runs in `default`.

## 1. The frame

[`mongodb-ss.yaml`](../../manifests/project/mongodb-ss.yaml) starts like the StatefulSets in [Creating a StatefulSet](../statefulsets/creating-statefulsets.md):

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: mongodb-ss
  labels:
    app: mongodb
spec:
  serviceName: mongodb-svc                  # the headless Service
  replicas: 1
  selector:
    matchLabels:
      app: mongodb
  template:
    metadata:
      labels:
        app: mongodb                        # what mongodb-svc selects
    spec:
      ...
```

Three names have to line up with what's already there:

- **`serviceName: mongodb-svc`** is the headless Service. With it, the one Pod, `mongodb-ss-0`, gets the DNS name `mongodb-ss-0.mongodb-svc`. That's the address color-api will use.
- **The template's label, `app: mongodb`**, is what `mongodb-svc` selects, and what the StatefulSet's own `selector` matches. One label, three uses.
- **`replicas: 1`**: one MongoDB. [Testing Scaling the StatefulSet](scaling-the-statefulset.md) tries more, and shows what that does and doesn't give you.

## 2. The container

```yaml
      containers:
        - name: mongo
          image: mongo:8.0.0
          ports:
            - containerPort: 27017
          env:
            - name: MONGO_INITDB_ROOT_USERNAME    # the image creates this administrator
              valueFrom:
                secretKeyRef:
                  name: mongodb-root-creds
                  key: username
            - name: MONGO_INITDB_ROOT_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-root-creds
                  key: password
            - name: DB_NAME                       # read by mongo-init.js
              value: colordb
            - name: DB_USER
              valueFrom:
                secretKeyRef:
                  name: mongodb-colordb-creds
                  key: username
            - name: DB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-colordb-creds
                  key: password
```

**`mongo:8.0.0`** is the official MongoDB image, with an exact version, as for any image you run. MongoDB 5.0 and later need a CPU with AVX instructions; any recent Azure VM has them, but some older or emulated CPUs don't, and MongoDB then exits at once.

**The five variables** serve the two ways the image creates users, from [the last chapter](headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user):

| Variable | From | Read by |
|---|---|---|
| `MONGO_INITDB_ROOT_USERNAME` | `mongodb-root-creds`, `username` | The image: it creates the administrator |
| `MONGO_INITDB_ROOT_PASSWORD` | `mongodb-root-creds`, `password` | The image |
| `DB_NAME` | A plain value, `colordb` | `mongo-init.js` |
| `DB_USER` | `mongodb-colordb-creds`, `username` | `mongo-init.js`: it creates color-api's user |
| `DB_PASSWORD` | `mongodb-colordb-creds`, `password` | `mongo-init.js` |

Every password comes from a Secret, through `secretKeyRef`, as in [Passing Secrets as Environment Variables](../configmaps-secrets/secrets-as-env-vars.md#3-pass-it-to-a-pod); none is written in the manifest. `DB_NAME` isn't secret, so it's a plain `value`. Because both Secrets use the keys `username` and `password`, the two pairs of entries differ only in the Secret's name.

That's what [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md#4-using-a-secret) warned about, though: the passwords are now environment variables, and anyone who can `exec` into the Pod can print them. The image only needs them on the first start, but they stay for the container's life. The official image also accepts `MONGO_INITDB_ROOT_PASSWORD_FILE`, a path to a file, for a mounted Secret instead. This project keeps environment variables, which are simpler to follow; a production setup would use the files.

## 3. Two volumes

```yaml
          volumeMounts:
            - name: mongodb-data
              mountPath: /data/db                       # MongoDB's data directory
            - name: mongodb-init-config
              mountPath: /docker-entrypoint-initdb.d    # scripts run on the first start
          resources:
            limits:
              memory: 1Gi
              cpu: 500m
      volumes:
        - name: mongodb-init-config
          configMap:
            name: mongodb-init-colordb
```

Two mounts, from two kinds of volume:

- **`/data/db`** is where MongoDB keeps its databases. It's mounted from `mongodb-data`, which isn't in `volumes` at all: it comes from the claim template in the next section. That's what makes the data outlive the Pod.
- **`/docker-entrypoint-initdb.d`** is where the image looks for scripts. It's mounted from `mongodb-init-config`, a `configMap` volume of `mongodb-init-colordb`, so its one key becomes the file `/docker-entrypoint-initdb.d/mongo-init.js`, as in [Mounting ConfigMaps as Volumes](../configmaps-secrets/configmaps-as-volumes.md).

The two work together on the first start. The image finds `/data/db` empty, creates the administrator, runs `mongo-init.js`, and then starts MongoDB for real. On every later start, `/data/db` has data, and the scripts are skipped.

**The limits** aren't in every MongoDB example, but this cluster is one node with 4 GB, shared with everything else. MongoDB sizes its main cache from the memory it's given: half of the limit minus 1 GB, but at least 256 MB. With a limit of `1Gi`, that's 256 MB, plenty for a few colors. Without a limit, it would size the cache from the whole node, and could take over 1 GB of it.

There are no `requests`, so, as [Setting Requests and Limits](../resources-probes/requests-limits.md) showed, they default to the limits. The scheduler reserves 1Gi of memory and half a CPU for this Pod, on a node with 4 GB in all. That's a real share, and worth knowing when other Pods won't schedule.

## 4. The claim template

```yaml
  volumeClaimTemplates:
    - metadata:
        name: mongodb-data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: local-path        # the provisioner from Dynamic Provisioning
        resources:
          requests:
            storage: 1Gi
```

The same template as in [StatefulSets with Dynamic Provisioning](../statefulsets/statefulsets-dynamic-provisioning.md): for each Pod, a claim named `<template>-<pod>`, here `mongodb-data-mongodb-ss-0`, and `local-path` makes a volume for it, a directory on `node-1`.

`storageClassName` names `local-path`, though it's the default class and could be left out. That's the advice from [Introduction to Persistent Volume Claims](../volumes/introduction-to-pvcs.md): say which class you mean, so the manifest means the same thing on a cluster whose default is different. On Minikube, for example, the default is called `standard`.

`ReadWriteOnce` is enough: only the one Pod, on the one node, uses the volume. `1Gi` is far more than a few colors need, and `local-path` doesn't enforce it anyway: the directory can grow until the node's disk is full.

## 5. Check it without creating it

The StatefulSet runs in the next chapter. But the API server can check the manifest now, without creating anything:

```bash
kubectl apply --dry-run=server -f manifests/project/mongodb-ss.yaml
kubectl get statefulsets
```

```text
statefulset.apps/mongodb-ss created (server dry run)
No resources found in default namespace.
```

`--dry-run=server` sends the manifest to the API server, which handles it exactly as for a real `apply`, with its own validation, defaults, and admission checks, like a namespace's [ResourceQuota](../resources-probes/resource-quotas.md), and then doesn't save it. [Generating Manifests](../object-management/generating-manifests.md) used `--dry-run=client`, which never sends the manifest to the cluster, so none of those checks run. `get statefulsets` confirms nothing was made.

It doesn't check that the Secrets and ConfigMap exist: those are only looked up when the Pod starts. If one were missing, you'd find out then, with `CreateContainerConfigError`.

## Best practices

- **Pin the database image to an exact version.** A database upgrade is a migration, not something to happen on a Pod restart.
- **Take every password from a Secret**, and keep plain values, like the database name, as plain `value`s.
- **Set a memory limit on the database.** MongoDB sizes its cache from it.
- **Name the StorageClass** in `volumeClaimTemplates`, even when it's the default.
- **Check a manifest with `--dry-run=server`** before applying it for real.

---

[← Creating the Headless Service and ConfigMaps](headless-service-and-configmaps.md) · [↑ Contents](../../README.md) · [Deploying and Validating the StatefulSet →](deploying-the-statefulset.md)
