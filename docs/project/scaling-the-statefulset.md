# Testing Scaling the StatefulSet

> Scale the database's StatefulSet, and see what happens.

---

[Deploying and Validating the StatefulSet](deploying-the-statefulset.md) left one MongoDB, checked and working. One is a single point of failure, and a StatefulSet scales with one command. So, does `--replicas=2` give you two copies of the database? In this chapter you'll try it, and find out what you actually get. It's [What it doesn't do](../statefulsets/introduction-to-statefulsets.md#5-what-it-doesnt-do) from Introduction to StatefulSets, seen on a real database.

## Before you start

You need `mongodb-ss` from the last chapter, with one Pod:

```bash
kubectl get statefulset,pods -l app=mongodb
```

```text
NAME                          READY   AGE
statefulset.apps/mongodb-ss   1/1     20m

NAME               READY   STATUS    RESTARTS   AGE
pod/mongodb-ss-0   1/1     Running   0          20m
```

Everything runs in `default`.

## 1. Something to look for

The last chapter cleaned up its test data, so put a document back in `colordb` on `mongodb-ss-0`, as color-api's user:

```bash
kubectl exec -it mongodb-ss-0 -- mongosh
```

```text
test> use colordb
switched to db colordb
colordb> db.auth('colordb_user', 'colordb_password')
{ ok: 1 }
colordb> db.testCollection.insertOne({hello: 'world'})
{
  acknowledged: true,
  insertedId: ObjectId('66ef1aa9f27527a6eb1681ed')
}
colordb> exit
```

If the replicas were copies, this document would show up on all of them.

## 2. Scale to two

```bash
kubectl scale statefulset mongodb-ss --replicas=2
kubectl rollout status statefulset/mongodb-ss --timeout=180s
kubectl get pods -l app=mongodb
```

```text
statefulset.apps/mongodb-ss scaled
Waiting for 1 pods to be ready...
statefulset rolling update complete 2 pods at revision mongodb-ss-7b9c6d5f4c...
NAME           READY   STATUS    RESTARTS   AGE
mongodb-ss-0   1/1     Running   0          22m
mongodb-ss-1   1/1     Running   0          40s
```

A second Pod, `mongodb-ss-1`, next in line, as in [Pods in order](../statefulsets/introduction-to-statefulsets.md#3-pods-in-order). Two are enough to see what scaling gives you.

## 3. What did `mongodb-ss-1` get?

`mongodb-ss-1` got everything `mongodb-ss-0` got, from the same template. Its own claim, made by the claim template:

```bash
kubectl get pvc -l app=mongodb
```

```text
NAME                        STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
mongodb-data-mongodb-ss-0   Bound    pvc-3f6c2a1e-8d4b-4c7a-9e21-5b0d7f9a8c34   1Gi        RWO            local-path     <unset>                 22m
mongodb-data-mongodb-ss-1   Bound    pvc-a71e4b2c-0d9f-4e6a-8b3c-2f5d7e1a9c08   1Gi        RWO            local-path     <unset>                 40s
```

`mongodb-ss-1`'s volume is new, so it's empty. And an empty `/data/db` is exactly what makes the image run its init scripts:

```bash
kubectl logs mongodb-ss-1 | grep INITIALIZING
```

```text
INITIALIZING : colordb
INITIALIZING : Creating user colordb_user
INITIALIZING : Success
```

So `mongodb-ss-1` has its own administrator and its own `colordb_user`, with the same passwords, from the same Secrets. Wait for that `Success` line before connecting to it.

## 4. Look for the document

Connect to `mongodb-ss-0` first, to see the document is still there:

```bash
kubectl exec -it mongodb-ss-0 -- mongosh
```

```text
test> use colordb
switched to db colordb
colordb> db.testCollection.find()
MongoServerError[Unauthorized]: Command find requires authentication
colordb> db.auth('colordb_user', 'colordb_password')
{ ok: 1 }
colordb> db.testCollection.find()
[ { _id: ObjectId('66ef1aa9f27527a6eb1681ed'), hello: 'world' } ]
colordb> exit
```

There. Now the same on `mongodb-ss-1`:

```bash
kubectl exec -it mongodb-ss-1 -- mongosh
```

```text
test> use colordb
switched to db colordb
colordb> db.auth('colordb_user', 'colordb_password')
{ ok: 1 }
colordb> db.testCollection.find()
colordb> exit
```

The login works, because the init script ran here too. But `find()` prints nothing at all: the document isn't there. `mongodb-ss-1` isn't a copy of `mongodb-ss-0`. It's a second, separate MongoDB, with its own empty volume, that has never heard of the first.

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
    svc["🔀 mongodb-svc<br/>headless"]
    subgraph ss["mongodb-ss"]
        p0["📦 mongodb-ss-0<br/>hello: world"]
        p1["📦 mongodb-ss-1<br/>empty"]
    end
    v0["💾 mongodb-data-<br/>mongodb-ss-0"]
    v1["💾 mongodb-data-<br/>mongodb-ss-1"]
    svc --> p0
    svc --> p1
    p0 --> v0
    p1 --> v1
    p0 -. "no replication" .- p1

    classDef ctrl fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#FFFFFF
    classDef eng fill:#D97706,stroke:#92400E,stroke-width:3px,color:#FFFFFF
    classDef tgt fill:#0F172A,stroke:#16A34A,stroke-width:2px,color:#FFFFFF
    class svc ctrl
    class p0,p1 eng
    class v0,v1 tgt

    style ss fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
```

## 5. Why that's dangerous

Two databases that don't know about each other would be harmless if nobody could reach the second. But `mongodb-svc` selects `app: mongodb`, and both Pods have it, so the Service's own name now answers with both:

```bash
kubectl run dns-check --image=busybox:1.36 --rm -it --restart=Never -- \
  nslookup mongodb-svc.default.svc.cluster.local
```

```text
Server:		10.96.0.10
Address:	10.96.0.10:53

Name:	mongodb-svc.default.svc.cluster.local
Address: 10.244.0.71
Name:	mongodb-svc.default.svc.cluster.local
Address: 10.244.0.72

pod "dns-check" deleted
```

An app that connected to `mongodb-svc` would get either Pod, as in [Headless Services](../statefulsets/headless-services.md#4-the-services-name-every-pods-ip). It would save a color to one database, and look for it, the next time, in the other: colors that come and go, with no error anywhere. That's why color-api will connect to `mongodb-ss-0.mongodb-svc`, one Pod by name, not to the Service.

## 6. What replication would take

Real MongoDB replication is a **replica set**: one primary that takes the writes, and secondaries that copy them and take over if it fails. MongoDB does the copying and the failover, not Kubernetes. Each member has to be started with a replica set's name, the members need a shared key to trust each other, and someone has to run `rs.initiate()` once, with the members' addresses.

The StatefulSet is the right foundation for that: the addresses would be exactly the stable names it gives, `mongodb-ss-0.mongodb-svc`, `mongodb-ss-1.mongodb-svc`, and so on. But all of the setup above is MongoDB's, and outside this project. In practice, it's what a Helm chart or a MongoDB operator does for you, as [Introduction to StatefulSets](../statefulsets/introduction-to-statefulsets.md#5-what-it-doesnt-do) said. This project stays with one MongoDB.

## 7. Back to one

```bash
kubectl scale statefulset mongodb-ss --replicas=1
kubectl rollout status statefulset/mongodb-ss --timeout=120s
kubectl get pods,pvc -l app=mongodb
```

```text
statefulset.apps/mongodb-ss scaled
statefulset rolling update complete 1 pods at revision mongodb-ss-7b9c6d5f4c...
NAME               READY   STATUS    RESTARTS   AGE
pod/mongodb-ss-0   1/1     Running   0          30m

NAME                                              STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
persistentvolumeclaim/mongodb-data-mongodb-ss-0   Bound    pvc-3f6c2a1e-8d4b-4c7a-9e21-5b0d7f9a8c34   1Gi        RWO            local-path     <unset>                 30m
persistentvolumeclaim/mongodb-data-mongodb-ss-1   Bound    pvc-a71e4b2c-0d9f-4e6a-8b3c-2f5d7e1a9c08   1Gi        RWO            local-path     <unset>                 8m
```

`mongodb-ss-1` goes, but its claim stays, as [StatefulSets with Dynamic Provisioning](../statefulsets/statefulsets-dynamic-provisioning.md#5-scale-down-delete-but-nothing-is-deleted) showed. Here, keeping it is a trap: scale to two again some day, and `mongodb-ss-1` comes back with its old volume, the separate database from section 4, initialized and out of date. Delete its claim:

```bash
kubectl delete pvc mongodb-data-mongodb-ss-1
```

```text
persistentvolumeclaim "mongodb-data-mongodb-ss-1" deleted
```

Its volume's policy is `Delete`, so `local-path` removes `mongodb-ss-1`'s volume and its files with it. Leave `mongodb-data-mongodb-ss-0` alone: that's the real database.

Finally, remove the test document, so `colordb` holds only what color-api will write:

```bash
kubectl exec -it mongodb-ss-0 -- mongosh
```

```text
test> use colordb
switched to db colordb
colordb> db.auth('colordb_user', 'colordb_password')
{ ok: 1 }
colordb> db.testCollection.drop()
true
colordb> exit
```

## Keep it running

`mongodb-ss` is back to one Pod, with its own claim. Don't delete it: color-api `2.0.0` connects to it in [Deploying the New Color API Version](deploying-color-api-v2.md). [Project Wrap-Up and Clean-Up](wrap-up-and-clean-up.md) removes it.

## Best practices

- **Don't scale a database's StatefulSet unless the database is set up to replicate.** More replicas of a single-node database are more separate databases, not more copies.
- **Connect to a single-instance database by its Pod's name**, not the headless Service's, so a second Pod can never answer by accident.
- **Delete the claims of replicas you don't want back.** Scaling down keeps them, and scaling up reuses them.
- **Use a Helm chart or an operator for a replicated database.** The replication setup is the database's, and they know it.

---

[← Deploying and Validating the StatefulSet](deploying-the-statefulset.md) · [↑ Contents](../../README.md) · [Color API v2.0: Refactoring the Code →](color-api-v2-refactoring.md)
