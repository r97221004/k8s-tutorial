# Introduction to Kustomize

> What Kustomize is, and the problem it solves.

---

Every app so far has run once, in one cluster, from one set of manifests. Real apps rarely do. The same app runs in **dev**, where you try changes, and in **prod**, where users are, and maybe in a staging environment in between. The manifests are almost the same in each: same Deployment, same Service, same probes. But not quite: a different namespace, fewer replicas in dev, a newer image there, different passwords. **Kustomize** is the tool for that "almost the same". This chapter is the idea; the next ones put it to use.

## Before you start

Nothing to set up: this chapter only explains. The hands-on chapters of this part run on `node-1`, as every part before. Kustomize is already there: it's built into `kubectl`.

```bash
kubectl version --client
```

```text
Client Version: v1.xx.x
Kustomize Version: v5.x.x
```

The second line is the Kustomize built into this `kubectl`. Any recent `kubectl` has one. It tends to lag behind the standalone `kustomize` tool, though, so an example you find online may use a feature yours doesn't have yet. If a `kustomization.yaml` from elsewhere fails with an unknown field, compare the versions first.

## 1. The problem: copies

Say color-api runs in dev and prod. Without a tool, the obvious way is two copies of its manifests:

```text
dev/                     prod/
├── deployment.yaml      ├── deployment.yaml     ← same, except replicas and image
└── service.yaml         └── service.yaml        ← identical
```

It works, until something changes. Add a readiness probe, and you add it twice. Forget one copy, and dev and prod quietly differ in a way nobody meant. With three environments, it's three copies; with ten apps, thirty. Most of every file is the same as its twins, and the few lines that differ, the ones that matter, are hidden among the ones that don't.

That's **configuration sprawl**: duplication, and the overhead of keeping the duplicates in step by hand.

## 2. The idea: one base, and the differences

Kustomize keeps **one copy** of what's shared, and, for each environment, **only what's different**:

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
---
flowchart LR
    base["📝 Base<br/>Deployment, Service<br/>what's shared"]
    dev["📝 Dev overlay<br/>namespace dev<br/>1 replica"]
    prod["📝 Prod overlay<br/>namespace prod<br/>3 replicas"]
    kz["⚙️ Kustomize"]
    devOut["📦 Dev manifests"]
    prodOut["📦 Prod manifests"]
    base --> dev --> kz
    base --> prod --> kz
    kz --> devOut
    kz --> prodOut

    classDef ctrl fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#FFFFFF
    classDef eng fill:#D97706,stroke:#92400E,stroke-width:3px,color:#FFFFFF
    classDef tgt fill:#0F172A,stroke:#16A34A,stroke-width:2px,color:#FFFFFF
    class base,dev,prod ctrl
    class kz eng
    class devOut,prodOut tgt
```

- A **base** is the shared manifests: plain Kubernetes YAML, the kind you've written all along.
- An **overlay** is one environment's changes on top of a base: its namespace, its replica count, its image tag.
- **Kustomize** reads an overlay, takes its base, applies the changes, and prints the finished manifests. `kubectl apply -k` does that and applies the result, in one step.

Change the base, and every environment gets the change. Look at an overlay, and you see exactly how that environment differs, and nothing else.

It's **declarative**, like Kubernetes itself. You don't write steps, like "open the file, find line 12, replace 2 with 3". You declare what the result should differ in, and Kustomize works out the final manifests. And the original files are never edited: the base stays as written, and Kustomize builds new output from it each time.

## 3. What it can do

The rest of this part takes these one at a time:

- **Bases and overlays**, as above: [Bases and Overlays](bases-and-overlays.md), and [Creating the Dev and Prod Overlays](dev-and-prod-overlays.md).
- **Transformations**: changes to every object at once, like a namespace, a name prefix, or labels and annotations that make all of an environment's objects easy to find. [Transformations](transformations.md).
- **Generators**: ConfigMaps and Secrets built from files or literal values, rather than written as YAML. [Generating ConfigMaps](generating-configmaps.md) and [Generating Secrets](generating-secrets.md).
- **Patches**: changes to specific parts of specific objects, like one container's image, or one Deployment's replicas. [Introduction to Patching](introduction-to-patching.md).

And what it doesn't do: **templating**. There are no placeholders like `{{ .Values.replicas }}`, no conditionals, no loops. Every file Kustomize reads is valid Kubernetes YAML on its own, and every change is YAML too. That keeps it simple to learn, and each file in a base is still a valid manifest, which you can read, and apply on its own.

## 4. Kustomize or Helm?

The other tool you'll hear of for this is **Helm**. They overlap, but aim at different things:

| | Kustomize | Helm |
|---|---|---|
| **What it is** | A way to customize existing manifests, with changes also written in YAML | A package manager for Kubernetes apps: templates, dependencies, and versioned releases |
| **How you customize** | Overlays, patches, transformations, and generators | A full templating language, Go templates, with conditionals, loops, and variables, filled from a values file |
| **Learning curve** | Low: only Kubernetes YAML, and a `kustomization.yaml` | Higher: the template language, and how a chart is laid out |
| **Built into `kubectl`** | Yes | No: a separate tool |
| **Best for** | Your own apps, in several environments | Packaging an app for others to install and configure, or installing someone else's |

They aren't rivals so much as neighbours. A common pattern is to install third-party software, a database or a monitoring stack, from its Helm chart, and to manage your own apps with Kustomize. This part covers Kustomize only.

## 5. Where it's used

After this part, [Part 14](../gke-project/project-overview.md) runs color-api on Google Kubernetes Engine, in a dev and a prod environment, side by side. That's exactly the "almost the same" case: Kustomize configures both from one set of manifests.

## Best practices

- **Keep one base per app**, and put every difference between environments in an overlay, not in a copy.
- **Keep overlays small.** If an overlay rewrites most of its base, the base probably holds things that aren't really shared.
- **Write the base as plain, working YAML**, so each file can still be read, and applied, on its own.
- **Reach for Kustomize for your own apps, and Helm for installing others'**, rather than forcing one to do the other's job.

---

[← Project Wrap-Up and Clean-Up](../project/wrap-up-and-clean-up.md) · [↑ Contents](../../README.md) · [Our First Kustomize Project →](first-kustomize-project.md)
