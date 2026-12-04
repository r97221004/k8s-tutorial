# GKE Project Overview

> What the project builds on Google Cloud, and how it differs from the earlier labs.

---

Every part so far has run on one cluster: a single node, `node-1`, that you set up yourself with kubeadm, and reached over SSH. [Part 12](../project/project-overview.md) put color-api and MongoDB on it, together. This project runs the same app somewhere else: on **Google Kubernetes Engine (GKE)**, Google Cloud's managed Kubernetes. And not once, but twice: a **dev** environment and a **prod** environment, side by side in one cluster.

This chapter is the plan. The next ones carry it out.

## Before you start

Nothing to set up yet; this chapter only looks. The project builds on [Part 12](../project/project-overview.md): the same MongoDB StatefulSet, and color-api `2.0.0`, which you pushed to Docker Hub in [Deploying the New Color API Version](../project/deploying-color-api-v2.md#1-push-200).

It doesn't use `node-1` at all. The cluster is a new one, in Google Cloud, and it costs real money while it runs. [Overview of Project Costs](project-costs.md) says how much, and [Project Cleanup](project-cleanup.md) removes it all at the end. Don't skip either.

## 1. The goal

Deploy two environments of color-api in a managed GKE cluster. Along the way:

- **Bring together what the earlier parts taught**: namespaces, Deployments, StatefulSets, persistent volumes, network policies, and more, in one application.
- **See what a managed cluster adds.** GKE is wired into the rest of Google Cloud: disks, load balancers, IP addresses, certificates. Things that took setup on `node-1`, or weren't possible at all, come down to a field in a manifest, or a few `gcloud` commands.
- **Configure the two environments with Kustomize**, from one set of manifests, instead of keeping two copies in step by hand.

The two environments run different versions:

| Environment | Namespace | Image |
|---|---|---|
| Dev | `dev` | `<YOUR_DOCKERHUB_USER>/color-api:2.1.0-dev` |
| Prod | `prod` | `<YOUR_DOCKERHUB_USER>/color-api:2.0.0` |

Prod runs `2.0.0`, the version from Part 12. Dev runs `2.1.0-dev`, a newer one, which [Color API v2.1.0-dev](color-api-v2-1-metrics.md) builds. That's the usual reason to have a dev environment: a new version runs there first, while prod keeps the one that's known to work. The `-dev` suffix says it isn't a release yet.

## 2. The picture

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
    devUsers["👥 Users"]
    prodUsers["👥 Users"]
    subgraph cluster["GKE cluster"]
        subgraph dev["dev namespace"]
            dIng["🔀 Ingress<br/>+ certificate"]
            dSvc1["🔀 Service"]
            dApi["📦 color-api<br/>2.1.0-dev"]
            dSvc2["🔀 Service"]
            dDb["🗂️ mongodb<br/>StatefulSet"]
            dCfg["📝 ConfigMaps<br/>🔐 Secrets"]
            dPvc["💾 PVC<br/>standard"]
            dIng --> dSvc1 --> dApi --> dSvc2 --> dDb
            dApi --> dCfg
            dDb --> dCfg
            dDb --> dPvc
        end
        subgraph prod["prod namespace"]
            pIng["🔀 Ingress<br/>+ certificate"]
            pSvc1["🔀 Service"]
            pApi["📦 color-api<br/>2.0.0"]
            pSvc2["🔀 Service"]
            pDb["🗂️ mongodb<br/>StatefulSet"]
            pCfg["📝 ConfigMaps<br/>🔐 Secrets"]
            pPvc["💾 PVC<br/>premium"]
            pIng --> pSvc1 --> pApi --> pSvc2 --> pDb
            pApi --> pCfg
            pDb --> pCfg
            pDb --> pPvc
        end
    end
    dDisk["💽 Standard<br/>Persistent Disk"]
    pDisk["💽 Premium<br/>Persistent Disk"]
    devUsers -.-> dIng
    prodUsers -.-> pIng
    dPvc --> dDisk
    pPvc --> pDisk

    classDef ctrl fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#FFFFFF
    classDef eng fill:#D97706,stroke:#92400E,stroke-width:3px,color:#FFFFFF
    classDef tgt fill:#0F172A,stroke:#16A34A,stroke-width:2px,color:#FFFFFF
    class devUsers,prodUsers,dIng,dSvc1,dSvc2,pIng,pSvc1,pSvc2 ctrl
    class dApi,dDb,pApi,pDb eng
    class dCfg,dPvc,pCfg,pPvc,dDisk,pDisk tgt

    style cluster fill:#0B1220,stroke:#334155,color:#F1F5F9,fillStyle:solid
    style dev fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
    style prod fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
```

Each namespace holds a complete copy of Part 12's app, and reading one from the left:

- **Users come in through an Ingress**, with a TLS certificate, so the site is reached by a domain name, over HTTPS. Each environment has its own Ingress and its own certificate.
- **The Ingress sends them to color-api's Service**, and color-api reaches MongoDB through its own Service, as in Part 12.
- **ConfigMaps and Secrets** hold the settings and the credentials, for both color-api and MongoDB.
- **MongoDB's claim gets a Google Cloud Persistent Disk.** Dev's is a standard disk; prod's is a premium one, faster and more expensive. Same StatefulSet, different StorageClass: that's one of the differences Kustomize will manage.

Not in the picture, but in every namespace: **NetworkPolicies** around both color-api and MongoDB. They make sure only the traffic that's needed gets through, so that, for instance, nothing but color-api can reach MongoDB.

## 3. What it uses

Most of it, you've met:

| Concept | Where you met it | What it's for here |
|---|---|---|
| Namespace | [Namespaces](../labels-namespaces/namespaces.md) | Keep dev and prod apart, in one cluster |
| Deployment | [Introduction to Deployments](../replicasets-deployments/introduction-to-deployments.md) | Run color-api |
| StatefulSet | [Part 12](../project/creating-the-statefulset.md) | Run MongoDB |
| StorageClass and PVC | [Dynamic Provisioning](../volumes/dynamic-provisioning.md) | Give MongoDB a Persistent Disk, standard or premium |
| ConfigMap and Secret | [Part 11](../configmaps-secrets/introduction-to-configmaps.md) | Settings and credentials |
| NetworkPolicy | [Security Basics](../running-and-operating/security-basics.md#networkpolicy-namespaces-are-not-firewalls) | Allow only the traffic that's needed |
| Ingress | [Ingress](../networking/ingress.md) | Route web traffic to each environment |

Three things are new:

- **GKE and Google Cloud themselves**: an account, the console, the `gcloud` command-line tool, and a cluster you create rather than install.
- **Google Cloud's integrations**: load balancers for `LoadBalancer` Services and Ingresses, static IP addresses, and **Google-managed TLS certificates**, which Google issues and renews for you.
- **Kustomize**, built into `kubectl`, for one set of base manifests with a small set of changes per environment.

## 4. What's different from `node-1`

A few habits from the earlier parts change:

- **You run `kubectl` on your laptop.** There's no `node-1` to SSH into: GKE runs the control plane and manages the nodes, and day-to-day work goes through `kubectl` and `gcloud`, without logging in to any of them. [Connecting kubectl and GKE](connecting-kubectl.md) sets it up.
- **Storage is a cloud disk, not a directory.** `local-path` made directories on `node-1`; on GKE, a claim gets a Persistent Disk that exists apart from any node.
- **"Outside" means the internet.** A `LoadBalancer` Service gets a real public IP address, and an Ingress gets a real Google load balancer, with no firewall rule to open by hand, unlike the [NodePort](../services/nodeport-services.md#3-why-your-laptop-cant-use-that-address) on `node-1`.
- **Everything costs money while it exists**: the cluster, the disks, the load balancers, the IP addresses. Clean up as you go, and completely at the end.

## 5. The plan

First Google Cloud and the cluster:

1. [Creating a Google Cloud Platform (GCP) Account](gcp-account.md)
2. [Overview of Project Costs](project-costs.md)
3. [Overview of GCP's UI Console](gcp-console.md)
4. [Installing the gcloud CLI](gcloud-cli.md)
5. [Exploring the GKE UI Console](gke-console.md)
6. [Creating a GKE Cluster](creating-gke-cluster.md)
7. [Connecting kubectl and GKE](connecting-kubectl.md)

A first look at the cluster:

8. [Deploying an Nginx-based Website](nginx-website.md)
9. [Exploring Storage Classes in GKE](storage-classes.md)
10. [Exploring API Resources in GKE](api-resources.md)

The app:

11. [Creating Database Credentials for MongoDB](database-credentials.md)
12. [Deploying the MongoDB StatefulSet, Part 1](mongodb-statefulset-1.md), [Part 2](mongodb-statefulset-2.md), and [Part 3](mongodb-statefulset-3.md)
13. [Deploying the Color API Application](deploying-color-api.md)
14. [Creating a LoadBalancer Service for External Access](loadbalancer-service.md)

Two environments:

15. [Color API v2.1.0-dev: Exposing Prometheus Metrics](color-api-v2-1-metrics.md)
16. [Customizing Database Deployments](customizing-database-deployments.md)
17. [Deploying the Prod Overlay and Customizing the Dev Color API Image](prod-overlay-dev-image.md)

Locking down traffic:

18. [Denying All Ingress and Allowing Traffic Between Color API and MongoDB](network-policies.md)
19. [Allowing External Traffic into Color API Pods](allowing-external-traffic.md)

A real address, over HTTPS:

20. [Registering Our Website Domain](registering-domain.md)
21. [Allocating Static IPs for Ingress](static-ips.md)
22. [Creating Ingress Objects](ingress-objects.md)
23. [Creating Managed TLS Certificates](managed-tls-certificates.md)
24. [Testing Ingress Traffic from the Web](testing-ingress-traffic.md)

And the end:

25. [Project Cleanup](project-cleanup.md): delete it all, so it stops costing money.

## Best practices

These are the ideas the project puts into practice:

- **Separate environments by namespace**, and give each its own settings, credentials, and storage.
- **Let new versions run in dev before prod.**
- **Keep one set of manifests**, and describe each environment as a set of changes to it, rather than as a copy.
- **Allow only the traffic that's needed** between Pods, and deny the rest.
- **Choose storage per environment**: what prod needs isn't always worth paying for in dev.
- **Know what a cloud lab costs, and clean it up.**

---

[← Working with JSON Patches](../kustomize/json-patches.md) · [↑ Contents](../../README.md) · [Creating a Google Cloud Platform (GCP) Account →](gcp-account.md)
