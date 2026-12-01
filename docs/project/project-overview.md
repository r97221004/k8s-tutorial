# Project Overview

> What the project builds, and how the pieces fit together.

---

color-api has come a long way since [From Dockerfile to Pod](../pods/from-dockerfile-to-pod.md): a text format, health endpoints, a color from a ConfigMap. But it still remembers nothing. Every color it knows comes from its environment or a file, and a restart starts it from scratch.

This project gives it a memory. You'll run **MongoDB** in the cluster, as a StatefulSet, and teach color-api to store colors in it and read them back. The result is color-api `2.0.0`, an app with a database behind it, built from the pieces of the last three parts.

This chapter is the plan. The next ones carry it out.

## Before you start

Nothing to set up yet; this chapter only looks. But the project needs the provisioner from [Dynamic Provisioning](../volumes/dynamic-provisioning.md#leave-it-installed), still installed, and still the default class. Check:

```bash
kubectl get storageclass
```

```text
NAME                   PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE
local-path (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   false                  2d
```

If `local-path` is missing, or isn't `(default)`, go back to [Dynamic Provisioning](../volumes/dynamic-provisioning.md) and redo its install and default-class steps. For the color-api part, you also need what [Color API v1.4](../configmaps-secrets/color-api-color-from-config.md#before-you-start) needed: Docker Desktop on your laptop, logged in to Docker Hub.

## 1. The goal

Deploy a MongoDB StatefulSet, and update color-api to store its color information in the database.

```mermaid
---
config:
  look: handDrawn
  theme: default
  themeVariables:
    fontFamily: '"Comic Sans MS", "Comic Sans", "Segoe Print", "Bradley Hand", cursive'
    lineColor: '#94A3B8'
    edgeLabelBackground: '#475569'
  themeCSS: |
    .edgeLabel, .edgeLabel p, .edgeLabel span { color: #FFFFFF !important; }
  flowchart:
    wrappingWidth: 400
---
flowchart LR
    user["👥 Users"]
    subgraph ns["default namespace"]
        svc1["🔀 Service"]
        api["📦 color-api<br/>Pods"]
        svc2["🔀 headless Service"]
        db["🗂️ mongodb<br/>StatefulSet"]
        cfg["📝 ConfigMaps<br/>config"]
        sec["🔐 Secrets<br/>credentials"]
        pvc["💾 PVC<br/>local-path"]
        svc1 --> api --> svc2 --> db
        api --> cfg
        api --> sec
        db --> cfg
        db --> sec
        db --> pvc
    end
    disk["💽 node-1's disk<br/>/opt/local-path-provisioner"]
    user -.-> svc1
    pvc --> disk

    classDef ctrl fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#FFFFFF
    classDef eng fill:#D97706,stroke:#92400E,stroke-width:3px,color:#FFFFFF
    classDef tgt fill:#0F172A,stroke:#16A34A,stroke-width:2px,color:#FFFFFF
    class user,svc1,svc2 ctrl
    class api,db eng
    class cfg,sec,pvc,disk tgt

    style ns fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
```

Reading it from the left:

- **Users reach color-api through a Service**, as in [Services](../services/what-are-services.md). color-api itself keeps nothing: the data is in the database, not in the app.
- **color-api reaches MongoDB through a headless Service**, by name, as in [Headless Services](../statefulsets/headless-services.md).
- **MongoDB runs as a StatefulSet**, with a claim from `volumeClaimTemplates`. The `local-path` provisioner makes its volume, a directory on `node-1`'s disk, as in [StatefulSets with Dynamic Provisioning](../statefulsets/statefulsets-dynamic-provisioning.md).
- **Both read ConfigMaps and Secrets**: MongoDB to set itself up, and color-api to connect to it.

## 2. What it uses

Nearly everything since Part 9 comes back:

| Concept | Where you met it | What it's for here |
|---|---|---|
| StatefulSet | [Introduction to StatefulSets](../statefulsets/introduction-to-statefulsets.md) | Run MongoDB, with a stable name and its own storage |
| Headless Service | [Headless Services](../statefulsets/headless-services.md) | Give MongoDB's Pod a DNS name color-api can use |
| PersistentVolumeClaim, from a StorageClass | [Dynamic Provisioning](../volumes/dynamic-provisioning.md) | Keep the database's files when its Pod is replaced |
| ConfigMap | [Introduction to ConfigMaps](../configmaps-secrets/introduction-to-configmaps.md) | Settings for initializing the database and connecting to it |
| Secret | [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md) | The database credentials |
| Environment variables from Secrets | [Passing Secrets as Environment Variables](../configmaps-secrets/secrets-as-env-vars.md) | Hand the connection details to color-api |

And on the app's side, two libraries: **Express**, which color-api already uses, for the routes, and **Mongoose**, for talking to MongoDB.

## 3. The API

color-api `2.0.0` keeps `GET /api`, and adds four routes under `/api/color` for storing colors by a **key**: a name you choose, like `primary`.

| Method and path | What it does |
|---|---|
| `GET /api` | Returns a message with the color and the hostname, as before. Accepts a `colorKey` query parameter, to answer with a stored color |
| `GET /api/color` | Returns all stored colors |
| `GET /api/color/:key` | Returns the color stored under `key`, or `404` if there isn't one |
| `POST /api/color/:key` | Saves a color under `key`: creates it if it's new, updates it if it exists |
| `DELETE /api/color/:key` | Deletes the color stored under `key` |

`:key` is part of the path: `GET /api/color/primary` asks for the color stored as `primary`.

## 4. The plan

The project has two halves. First the database, on its own:

1. [Creating Database Credentials](database-credentials.md): the Secrets.
2. [Creating the Headless Service and ConfigMaps](headless-service-and-configmaps.md): MongoDB's Service and settings.
3. [Creating the StatefulSet](creating-the-statefulset.md): MongoDB itself.
4. [Deploying and Validating the StatefulSet](deploying-the-statefulset.md): run it, and check it works.
5. [Testing Scaling the StatefulSet](scaling-the-statefulset.md): more replicas, and what they do and don't give you.

Then the app, and the two together:

6. [Refactoring the Code](color-api-v2-refactoring.md): reorganize color-api, ready for a database.
7. [Persisting Data in MongoDB](color-api-v2-persisting-data.md): describe what's stored.
8. [Database Connection Logic](color-api-v2-database-connection.md): connect to MongoDB.
9. [Routes for Business Logic](color-api-v2-routes.md): the new routes.
10. [Deploying the New Color API Version](deploying-color-api-v2.md): run `2.0.0` against the database.
11. [Project Wrap-Up and Clean-Up](wrap-up-and-clean-up.md): look back, and remove it all.

## Best practices

These are the ideas the project puts into practice:

- **Keep the app stateless, and the state in a database.** Then only the database needs a StatefulSet and its own storage.
- **Reach the database by its Service name, never an IP.** Its Pod's IP changes when it's replaced; the name doesn't.
- **Keep credentials in a Secret, and settings in a ConfigMap**, not in the image or the code.
- **Plan the API before the code.** A table like the one above is what the routes, and their tests, are written from.

---

[← Mounting Secrets as Volumes](../configmaps-secrets/secrets-as-volumes.md) · [↑ Contents](../../README.md) · [Creating Database Credentials →](database-credentials.md)
