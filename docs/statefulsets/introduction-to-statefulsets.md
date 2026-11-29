# Introduction to StatefulSets

> Stable names, stable storage, and ordered startup, for apps whose Pods aren't interchangeable.

---

A [Deployment](../replicasets-deployments/introduction-to-deployments.md) treats its Pods as interchangeable. They get random names, any one can be replaced by a new one, and it doesn't matter which is which. That's right for color-api: every Pod answers the same way, and none of them keeps anything.

A database is different. Say it runs as three Pods: one primary, which takes writes, and two replicas, which copy from it. Each one has its own data on disk, the replicas need to find the primary by name, and the primary should be up before the replicas start copying. Pods like that aren't interchangeable, and a **StatefulSet** is the workload for them. It gives each Pod:

- **a stable name**, which a replacement Pod keeps;
- **its own storage**, which a replacement Pod gets back;
- **a stable network identity**, a DNS name of its own;
- **a place in an order**, for creating, updating, and removing Pods.

This chapter explains each of those. The next ones create StatefulSets.

## Before you start

You only need a running cluster. This chapter only looks; it doesn't create anything.

## 1. What a Deployment can't do

Three things go wrong when a database runs in a Deployment:

- **Names change.** A Deployment's Pods are called something like `db-7c9d8f6b5-x2kqp`. When one is replaced, the new one has a new name. Nothing can find "the primary" by name, because there's no name that lasts.
- **Storage is shared, or missing.** A Deployment has one Pod template, and every Pod made from it names the same claim. As [Mounting Volumes in Pods](../volumes/mounting-volumes.md#5-two-pods-one-claim) showed, they all then read and write the same files, which is exactly wrong for three database instances. Without a claim, each has its own data, but it's an `emptyDir` that goes with the Pod.
- **Order is random.** A Deployment starts all its Pods at once, and in a rollout, removes old ones in no particular order. A replica can start before the primary it copies from.

## 2. What a StatefulSet gives each Pod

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
flowchart TB
    sts["🗂️ StatefulSet<br/>mysts, replicas: 3"]
    subgraph s0["ordinal 0"]
        p0["📦 Pod<br/>mysts-0"]
        c0["📝 PVC<br/>data-mysts-0"]
        v0["💾 PV"]
        p0 --> c0 --> v0
    end
    subgraph s1["ordinal 1"]
        p1["📦 Pod<br/>mysts-1"]
        c1["📝 PVC<br/>data-mysts-1"]
        v1["💾 PV"]
        p1 --> c1 --> v1
    end
    subgraph s2["ordinal 2"]
        p2["📦 Pod<br/>mysts-2"]
        c2["📝 PVC<br/>data-mysts-2"]
        v2["💾 PV"]
        p2 --> c2 --> v2
    end
    sts --> p0
    sts --> p1
    sts --> p2

    classDef ctrl fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#FFFFFF
    classDef eng fill:#D97706,stroke:#92400E,stroke-width:3px,color:#FFFFFF
    classDef tgt fill:#0F172A,stroke:#16A34A,stroke-width:2px,color:#FFFFFF
    class sts ctrl
    class p0,p1,p2 eng
    class c0,c1,c2,v0,v1,v2 tgt

    style s0 fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
    style s1 fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
    style s2 fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
```

Each Pod gets an **ordinal**, a number from `0` up, and everything else hangs on it.

**A stable name.** Pods are named `<statefulset name>-<ordinal>`: `mysts-0`, `mysts-1`, `mysts-2`. If `mysts-1` is deleted, the StatefulSet creates a new Pod with the same name, `mysts-1`. It's a new Pod, with a new UID and maybe a new IP, but the same identity.

That identity comes with a promise: there's never more than one `mysts-1` at a time. It shows when a node stops answering. A Deployment would start a replacement elsewhere straight away. A StatefulSet doesn't: the old `mysts-1` might still be running on that node, cut off but writing to its data, and a second one could corrupt it. So the old Pod stays, `Terminating` or `Unknown`, and no new `mysts-1` is made until Kubernetes knows the old one is gone: the node comes back, or an admin deletes the Pod by force, or marks the node as out of service. That's slower to recover, on purpose.

**Its own storage.** Instead of naming one claim, a StatefulSet has a **claim template**, `volumeClaimTemplates`. For each Pod, it creates a claim from the template, named `<template name>-<pod name>`: with a template called `data`, that's `data-mysts-0`, `data-mysts-1`, `data-mysts-2`. Each claim is bound to its own volume, so no data is shared between replicas. When `mysts-1` is replaced, the new `mysts-1` mounts `data-mysts-1` again, and finds its data where it left it.

**A stable network identity.** A StatefulSet works with a **headless Service**, one with no ClusterIP of its own, which it names in its `serviceName` field. Through it, each Pod gets its own DNS name, `<pod name>.<service name>.<namespace>.svc.cluster.local`. With a Service also called `mysts`, in `default`, that's `mysts-0.mysts.default.svc.cluster.local`: the first `mysts-0` is the Pod, the second `mysts` the Service. The name follows the Pod's name, not its IP. So a replica can always reach the primary as `mysts-0`, whatever its IP is today. [DNS](../networking/dns.md) touched on this; [Headless Services](headless-services.md) sets one up.

## 3. Pods in order

By default, a StatefulSet handles its Pods one at a time, in order:

- **Creating:** `mysts-0` first. `mysts-1` is only created once `mysts-0` is running and ready, `mysts-2` once `mysts-1` is.
- **Scaling down:** from the highest ordinal: `mysts-2` goes first, and `mysts-0` last.
- **Updating:** a rollout replaces Pods from the highest ordinal down, one at a time, each waiting for the one before to be ready again.

So `mysts-0` is always the first to exist and the last to go, which is why apps make it the primary. If your app doesn't need the order, `podManagementPolicy: Parallel` creates and removes Pods all at once when the StatefulSet is created or scaled, and keeps the names and storage. It doesn't change updates: a rollout still replaces one Pod at a time, from the highest ordinal down.

## 4. What stays when Pods go

A StatefulSet is careful with data. By default, **its claims aren't deleted**, not when a Pod is deleted, not when the StatefulSet is scaled down, and not when the StatefulSet itself is deleted:

- **Scale from 3 to 2**, and `mysts-2` goes, but `data-mysts-2` stays, still bound to its volume. Scale back to 3, and the new `mysts-2` gets it back, data and all.
- **Delete the StatefulSet**, and all its Pods go, but every claim stays. You delete them yourself when you're sure.

That's the safe default: losing a Pod should never lose data. The StatefulSet's `persistentVolumeClaimRetentionPolicy` can change it, to delete claims when the StatefulSet is deleted or scaled down. What happens to the volumes then depends on their [reclaim policy](../volumes/deleting-pvs-pvcs.md#6-the-other-policies).

## 5. What it doesn't do

A StatefulSet gives each Pod an identity. It doesn't make your app a cluster. It won't copy data from the primary to the replicas, decide which Pod is the primary, or fail over when the primary dies. The database does that, configured to use the names and the order that the StatefulSet guarantees. That's why databases are usually installed with a ready-made package, which knows how to set them up, rather than with a StatefulSet written from scratch.

## 6. Deployment or StatefulSet?

| | Deployment | StatefulSet |
|---|---|---|
| Pod names | Random, new on every replacement | `<name>-0`, `<name>-1`, …, kept on replacement |
| Storage | One claim for all Pods, or none | One claim per Pod, from a template, kept on replacement |
| DNS | One name for the Service; Pods have none | One name per Pod, through a headless Service |
| Order | All at once | One at a time, `0` first up and last down |
| Use it for | Stateless apps: web servers, APIs | Databases, message queues, anything whose Pods have their own data or role |

StatefulSet is a built-in type, in the same `apps` API group as Deployment:

```bash
kubectl api-resources | grep -E '^NAME|statefulsets'
```

```text
NAME           SHORTNAMES   APIVERSION   NAMESPACED   KIND
statefulsets   sts          apps/v1      true         StatefulSet
```

`sts` is its short name: `kubectl get sts`.

## Best practices

- **Use a Deployment unless the Pods really aren't interchangeable.** A StatefulSet's order makes startup and rollouts slower.
- **Use `volumeClaimTemplates`, not a shared claim, for per-Pod data.** That's the point of a StatefulSet.
- **Delete leftover claims on purpose.** Scaling down or deleting a StatefulSet leaves them, and their volumes, behind.
- **Don't expect the StatefulSet to replicate data.** Configure the app to do it, or install it with a package that does.

---

[← Dynamic Provisioning](../volumes/dynamic-provisioning.md) · [↑ Contents](../../README.md) · [Creating a StatefulSet →](creating-statefulsets.md)
