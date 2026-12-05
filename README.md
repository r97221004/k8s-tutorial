# Kubernetes in Practice

<p align="center">
  <img src="docs/images/kubernetes-logo.svg" width="120" alt="Kubernetes logo" />
</p>

> _Learn Kubernetes by building a real cluster with `kubeadm`, one component at a time._

![Kubernetes](https://img.shields.io/badge/Kubernetes-1.30%2B-326CE5?logo=kubernetes&logoColor=white)
![Cluster](https://img.shields.io/badge/Cluster-kubeadm-0F766E)
![Inspect](https://img.shields.io/badge/Inspect-k9s-5D3FD3)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

> **Problem**: Running containers by hand — `docker run` on one machine, restarting them when they crash, wiring up networking, scaling by copy-paste — falls apart the moment you have more than one container or more than one machine.
>
> **Solution**: Kubernetes lets you *declare* the desired state of your apps in YAML and continuously reconciles reality to match it — self-healing, scaling, rolling out new versions, and routing traffic, all repeatably.

Many tutorials start you off on minikube or kind — quick to set up, but the components are mostly hidden. Here you stand up a real, upstream Kubernetes cluster with **[kubeadm](https://kubernetes.io/docs/reference/setup-tools/kubeadm/)** instead, learn it by taking every component apart — `kube-apiserver`, `etcd`, `kubelet`, the CNI — and then put it to work, watching the cluster live in **[k9s](https://k9scli.io)**.

Every concept is paired with a runnable `kubectl apply` example — configure apps with ConfigMaps/Secrets, persist data on a PVC, expose them through a Service + Ingress, then roll out an update and tear it back down.

> **No prior Kubernetes experience assumed.** New to k8s? Read top to bottom. Already know the basics? Jump straight to the [Table of Contents](#table-of-contents).

> **"kubeadm" is not a different kind of Kubernetes.** It's the official *installer* that assembles upstream components the standard way — so a kubeadm cluster **is** plain, vanilla Kubernetes (the same thing the official docs and the CKA exam describe). Analogy: Kubernetes is the Linux kernel, and kubeadm is a clean, standard install of it.

## What You'll Learn

By the end you'll be able to:

- **Read the architecture** and say what each component does — control plane vs. data plane (see [Architecture Overview](docs/getting-started/architecture.md)).
- **Deploy and expose apps** with the core objects: Pods, Deployments, Services.
- **Separate config from images** with ConfigMaps and Secrets, and **persist data** with PersistentVolumeClaims.
- **Keep apps healthy and current** — health probes, resource limits, scaling, and rolling updates with rollback.
- **Configure many environments from one set of manifests** with Kustomize bases, overlays, and patches.
- **Run it all on a managed cloud cluster** (GKE) — LoadBalancer Services, an Ingress with managed TLS, and NetworkPolicies to control who can reach what.
- **Secure a cluster** — RBAC for users and ServiceAccounts, NetworkPolicies enforced by Calico, and Pod Security Standards.

Every section is hands-on: a manifest you `kubectl apply`, then watch take effect.

## Prerequisites

Two machines, plus basic shell and container familiarity:

- **A control machine** (your laptop) with Ansible and SSH. It runs the playbook that builds the cluster; see the Ansible tutorial's [Install Ansible](https://github.com/r97221004/ansible-tutorial/blob/master/docs/getting-started/install-ansible.md).
- **A target Linux VM** that becomes the single cluster node. You need SSH access and `sudo` on it. The companion Ansible tutorial uses **Ubuntu 22.04** (an Azure VM works well). A single-node lab is comfortable with **2 vCPU, 4 GB RAM, and 20 GB disk**. Start from a clean host if you can; old container runtimes, stale kubeconfigs, or half-removed clusters make first-time Kubernetes debugging unnecessarily noisy.

**You'll need a cluster to follow along.** Provision the single-node cluster with the companion **[Ansible tutorial → kubeadm Role](https://github.com/r97221004/ansible-tutorial/blob/master/docs/roles/kubeadm.md)**. You don't install `kubectl` or anything else Kubernetes-related on your laptop: the role installs it all on the VM, and you work from there over SSH. The exception is Part 14, which runs on Google Kubernetes Engine instead, with `kubectl` and `gcloud` on your laptop. Part 15 is back on `node-1`. Then work through [Before You Start](docs/cluster-setup/before-you-start.md) before Part 3 to make sure the cluster is ready for the examples.

## Table of Contents

**Part 1 — Getting Started**

- [**Why Use Kubernetes?**](docs/getting-started/why-kubernetes.md) — the problems of running containers by hand, and when you don't need k8s.
- [**What is Kubernetes?**](docs/getting-started/what-is-kubernetes.md) — declarative vs. imperative; the one idea behind everything.
- [**Architecture Overview**](docs/getting-started/architecture.md) — the big picture, and why a kubeadm cluster is vanilla k8s.
- [**The Control Plane**](docs/getting-started/control-plane.md) — apiserver, etcd, scheduler, controller-manager: the brain.
- [**The Data Plane**](docs/getting-started/data-plane.md) — kubelet, containerd, kube-proxy, and add-ons: the muscle.
- [**The kubectl CLI**](docs/getting-started/kubectl-cli.md) — how kubectl talks to the cluster, and the three kinds of commands.

**Part 2 — Cluster Setup**

- [**Before You Start**](docs/cluster-setup/before-you-start.md) — a checklist: a kubeadm cluster, a shell on its node, this repo, and what a bare kubeadm cluster lacks.
- [**Inspect with k9s**](docs/cluster-setup/k9s.md) — a live terminal dashboard for your cluster.

**Part 3 — Pods**

- [**What Is a Pod**](docs/pods/what-is-a-pod.md) — the smallest thing Kubernetes runs.
- [**The Pod Lifecycle**](docs/pods/pod-lifecycle.md) — the phases a Pod moves through, and what restarts its containers.
- [**Creating Pods**](docs/pods/creating-pods.md) — check the cluster, create a Pod with `kubectl run`, and confirm it's running.
- [**Working with Pods**](docs/pods/working-with-pods.md) — inspect, debug, and clean up Pods with kubectl.
- [**From Dockerfile to Pod**](docs/pods/from-dockerfile-to-pod.md) — build your own image, push it to Docker Hub, and run it as a Pod.

**Part 4 — Object Management**

- [**Object Management**](docs/object-management/object-management.md) — three ways to create and change objects, and when to use each.
- [**Manifest Files**](docs/object-management/manifest-files.md) — the four fields every object has, and what the cluster adds.
- [**Imperative Commands**](docs/object-management/imperative-commands.md) — build and expose an app with commands alone, and see what that leaves out.
- [**Generating Manifests**](docs/object-management/generating-manifests.md) — let kubectl write the YAML with `--dry-run=client -o yaml`, then tidy it up.
- [**Imperative Commands with Files**](docs/object-management/imperative-object-configuration.md) — `create -f`, `replace -f`, and `delete -f`, and where they fall short.
- [**Declarative Object Management**](docs/object-management/declarative-management.md) — `kubectl apply` and `diff`, and how apply decides what to change.
- [**From Imperative to Declarative**](docs/object-management/imperative-to-declarative.md) — hand objects made with commands over to `apply`, safely.
- [**Multiple Objects in One File**](docs/object-management/multiple-objects-per-file.md) — put an app's objects in one file with `---`, in the right order.

**Part 5 — ReplicaSets & Deployments**

- [**What Are ReplicaSets**](docs/replicasets-deployments/what-are-replicasets.md) — keep N identical Pods running, and find them with labels and selectors.
- [**Creating and Managing ReplicaSets**](docs/replicasets-deployments/creating-replicasets.md) — create one, watch it replace a deleted Pod, scale it, and delete it.
- [**ReplicaSets Can't Update Pods**](docs/replicasets-deployments/replicaset-updates.md) — change the image, and see why running Pods stay on the old version.
- [**ReplicaSets and Existing Pods**](docs/replicasets-deployments/replicaset-existing-pods.md) — how a selector adopts Pods it didn't create, and releases ones that stop matching.
- [**Introduction to Deployments**](docs/replicasets-deployments/introduction-to-deployments.md) — the object that manages ReplicaSets for you, and how it upgrades Pods safely.
- [**Creating and Managing Deployments**](docs/replicasets-deployments/creating-deployments.md) — read a Deployment's status, and see why you manage it, not its ReplicaSet.
- [**Updating the Pod Template**](docs/replicasets-deployments/updating-pod-template.md) — upgrade the image, watch the Pods get replaced, and see which changes trigger a rollout.
- [**Understanding Rollouts**](docs/replicasets-deployments/understanding-rollouts.md) — revision history, change causes, rollbacks, and controlling the pace of a rollout.
- [**Scaling Deployments**](docs/replicasets-deployments/scaling-deployments.md) — change the replica count, see why scaling isn't a rollout, and hand the count to an autoscaler.
- [**Troubleshooting Failed Rollouts**](docs/replicasets-deployments/troubleshooting-rollouts.md) — spot a stuck rollout, find out why, and recover.

**Part 6 — Services**

- [**What Are Services**](docs/services/what-are-services.md) — a stable name and address in front of a changing set of Pods, and the four types of Service.
- [**Traffic Generator**](docs/services/traffic-generator.md) — build a small app that keeps calling color-api, and prints which Pod answered.
- [**Deploying Color API and Traffic Generator**](docs/services/deploying-color-api.md) — run both apps without a Service, and see what goes wrong.
- [**ClusterIP Services**](docs/services/clusterip-services.md) — a stable in-cluster address, load balancing across Pods, and why the name beats the IP.
- [**NodePort Services**](docs/services/nodeport-services.md) — open a port on every node, and reach color-api from your laptop through the cloud firewall.
- [**ExternalName Services**](docs/services/externalname-services.md) — give an outside hostname an in-cluster name, so it can move without your apps noticing.

**Part 7 — Labels, Annotations & Namespaces**

- [**Labels and Selectors**](docs/labels-namespaces/labels-selectors.md) — label objects along several dimensions, change labels from the command line, and query them with selectors.
- [**Selecting with matchLabels and matchExpressions**](docs/labels-namespaces/selectors-in-manifests.md) — write selectors into manifests, and the rules a workload's selector follows.
- [**Annotations**](docs/labels-namespaces/annotations.md) — attach information you don't select by, and the annotations you've already met.
- [**Namespaces**](docs/labels-namespaces/namespaces.md) — the namespaces your cluster came with, what a namespace does and doesn't keep apart, and when to use one.
- [**Creating and Managing Namespaces**](docs/labels-namespaces/managing-namespaces.md) — create `dev` and `prod`, run the same app in both, switch namespaces, and delete one with everything in it.
- [**Cross-Namespace Service Communication**](docs/labels-namespaces/cross-namespace-services.md) — see the short Service name stay inside its namespace, and reach across with `name.namespace`.

**Part 8 — Resources & Health Probes**

- [**Introduction to Resource Quotas, Requests, and Limits**](docs/resources-probes/introduction-to-resources.md) — what each of the three controls, who enforces it, and how they fit together.
- [**Working with Resource Quotas**](docs/resources-probes/resource-quotas.md) — give `dev` and `prod` their own quotas, and find out what each allows and how much is used.
- [**Setting Requests and Limits**](docs/resources-probes/requests-limits.md) — what the scheduler reserves, what the kernel enforces, and what happens past a limit.
- [**Rollouts Under a Quota**](docs/resources-probes/rollouts-and-quotas.md) — why a rollout stalls when the quota has no room for surge Pods, and how to make room.
- [**Health Probes**](docs/resources-probes/health-probes.md) — the three questions startup, liveness, and readiness probes answer.
- [**Color API v1.3: Health Endpoints**](docs/resources-probes/color-api-health-endpoints.md) — add `/health` and `/ready` for the probes to call, and switches that make the app fail on purpose.
- [**Startup Probes**](docs/resources-probes/startup-probes.md) — give a slow app time to start, and watch a probe that allows too little restart it over and over.
- [**Liveness Probes**](docs/resources-probes/liveness-probes.md) — break `/health` on purpose, and watch the kubelet restart a container that looks fine from the outside.
- [**Readiness Probes**](docs/resources-probes/readiness-probes.md) — let half the Pods fail readiness, and watch the Service send traffic only to the ready ones.

**Part 9 — Volumes & Persistent Storage**

- [**Introduction to Volumes**](docs/volumes/introduction-to-volumes.md) — why a container's files vanish, and the kinds of volumes that keep them: `emptyDir`, `hostPath` and `local`, and persistent storage.
- [**EmptyDir and Local Volumes**](docs/volumes/emptydir-and-local-volumes.md) — the volumes that live on the node: `emptyDir` for one Pod's lifetime, and `hostPath` and `local`, which outlive it.
- [**Working with emptyDir**](docs/volumes/emptydir.md) — share scratch files between the containers of a Pod, and see what survives a restart and what doesn't.
- [**Introduction to Persistent Volume Claims**](docs/volumes/introduction-to-pvcs.md) — how PersistentVolumes and PersistentVolumeClaims split storage between the cluster and the app.
- [**Creating PVs and PVCs**](docs/volumes/creating-pvs-pvcs.md) — create a PersistentVolume by hand, and claim it with a PersistentVolumeClaim.
- [**Mounting Volumes in Pods**](docs/volumes/mounting-volumes.md) — mount a claim into a Pod, write to it, and see the data outlive the Pod.
- [**Deleting PVs and PVCs**](docs/volumes/deleting-pvs-pvcs.md) — what happens to the data when a claim or a volume is deleted, and how the reclaim policy decides.
- [**Dynamic Provisioning**](docs/volumes/dynamic-provisioning.md) — install a StorageClass, and let claims create their own PersistentVolumes.

**Part 10 — StatefulSets**

- [**Introduction to StatefulSets**](docs/statefulsets/introduction-to-statefulsets.md) — stable names, stable storage, and ordered startup, for apps whose Pods aren't interchangeable.
- [**Creating a StatefulSet**](docs/statefulsets/creating-statefulsets.md) — prepare PersistentVolumes, create a StatefulSet, and see each Pod keep its name and its data.
- [**StatefulSets with Dynamic Provisioning**](docs/statefulsets/statefulsets-dynamic-provisioning.md) — let volumeClaimTemplates create a claim, and a volume, for every Pod.
- [**Headless Services**](docs/statefulsets/headless-services.md) — give each StatefulSet Pod its own DNS name, with a Service that has no ClusterIP.

**Part 11 — ConfigMaps & Secrets**

- [**Introduction to ConfigMaps**](docs/configmaps-secrets/introduction-to-configmaps.md) — keep settings out of the image, so one image runs everywhere with different configuration.
- [**Color API v1.4: Color from Configuration**](docs/configmaps-secrets/color-api-color-from-config.md) — let color-api read its color from an environment variable or a file, so a ConfigMap can set it without a rebuild.
- [**Passing ConfigMaps as Environment Variables**](docs/configmaps-secrets/configmaps-as-env-vars.md) — hand a ConfigMap's values to a container as environment variables, and see why a change doesn't reach a running Pod.
- [**Mounting ConfigMaps as Volumes**](docs/configmaps-secrets/configmaps-as-volumes.md) — mount a ConfigMap as files, and watch a change reach a running Pod.
- [**Introduction to Secrets**](docs/configmaps-secrets/introduction-to-secrets.md) — how Secrets differ from ConfigMaps, and why base64 isn't encryption.
- [**Passing Secrets as Environment Variables**](docs/configmaps-secrets/secrets-as-env-vars.md) — hand a Secret's values to a container as environment variables, and what that exposes.
- [**Mounting Secrets as Volumes**](docs/configmaps-secrets/secrets-as-volumes.md) — mount a Secret as files, with tight permissions, kept in memory on the node.

<details>
<summary><strong>Part 12 — 🛠️ Project: Color API with MongoDB</strong></summary>

- [**Project Overview**](docs/project/project-overview.md) — what the project builds, and how the pieces fit together.
- [**Creating Database Credentials**](docs/project/database-credentials.md) — create the credentials the database and the app will use.
- [**Creating the Headless Service and ConfigMaps**](docs/project/headless-service-and-configmaps.md) — create the database's headless Service and its ConfigMaps.
- [**Creating the StatefulSet**](docs/project/creating-the-statefulset.md) — write the StatefulSet that runs the database.
- [**Deploying and Validating the StatefulSet**](docs/project/deploying-the-statefulset.md) — deploy the database, and check that it works.
- [**Testing Scaling the StatefulSet**](docs/project/scaling-the-statefulset.md) — scale the database's StatefulSet, and see what happens.
- [**Color API v2.0: Refactoring the Code**](docs/project/color-api-v2-refactoring.md) — restructure color-api's code, ready for a database.
- [**Color API v2.0: Persisting Data in MongoDB**](docs/project/color-api-v2-persisting-data.md) — store color-api's data in MongoDB.
- [**Color API v2.0: Database Connection Logic**](docs/project/color-api-v2-database-connection.md) — connect color-api to the database.
- [**Color API v2.0: Routes for Business Logic**](docs/project/color-api-v2-routes.md) — add the routes that use the database.
- [**Deploying the New Color API Version**](docs/project/deploying-color-api-v2.md) — deploy color-api v2.0 against the database.
- [**Project Wrap-Up and Clean-Up**](docs/project/wrap-up-and-clean-up.md) — look back at the project, and remove everything it created.

</details>

**Part 13 — Kustomize**

- [**Introduction to Kustomize**](docs/kustomize/introduction-to-kustomize.md) — what Kustomize is, and the problem it solves.
- [**Our First Kustomize Project**](docs/kustomize/first-kustomize-project.md) — build and apply a first kustomization.
- [**Bases and Overlays**](docs/kustomize/bases-and-overlays.md) — one base, and a set of changes per environment.
- [**Creating the Dev and Prod Overlays**](docs/kustomize/dev-and-prod-overlays.md) — create dev and prod overlays on one base.
- [**Transformations**](docs/kustomize/transformations.md) — change every object in a kustomization at once.
- [**Working with Transformations**](docs/kustomize/working-with-transformations.md) — use transformations on a real kustomization.
- [**Generating ConfigMaps**](docs/kustomize/generating-configmaps.md) — generate ConfigMaps from files and literals.
- [**Generating Secrets**](docs/kustomize/generating-secrets.md) — generate Secrets, and link them to the objects that use them.
- [**Introduction to Patching**](docs/kustomize/introduction-to-patching.md) — change parts of objects with patches.
- [**Working with Strategic Merge Patches**](docs/kustomize/strategic-merge-patches.md) — patch objects with strategic merge patches.
- [**Working with JSON Patches**](docs/kustomize/json-patches.md) — patch objects with JSON patches.

<details>
<summary><strong>Part 14 — 🛠️ Project: Color API on GKE</strong></summary>

- [**GKE Project Overview**](docs/gke-project/project-overview.md) — what the project builds on Google Cloud, and how it differs from the earlier labs.
- [**Creating a Google Cloud Platform (GCP) Account**](docs/gke-project/gcp-account.md) — set up the Google Cloud account the project runs in.
- [**Overview of Project Costs**](docs/gke-project/project-costs.md) — what the project costs, and how to keep it low.
- [**Overview of GCP's UI Console**](docs/gke-project/gcp-console.md) — find your way around the Google Cloud console.
- [**Installing the gcloud CLI**](docs/gke-project/gcloud-cli.md) — install and set up Google Cloud's command-line tool.
- [**Exploring the GKE UI Console**](docs/gke-project/gke-console.md) — look around the Google Kubernetes Engine pages of the console.
- [**Creating a GKE Cluster**](docs/gke-project/creating-gke-cluster.md) — create the Google Kubernetes Engine cluster.
- [**Connecting kubectl and GKE**](docs/gke-project/connecting-kubectl.md) — point kubectl at the GKE cluster.
- [**Deploying an Nginx-based Website**](docs/gke-project/nginx-website.md) — deploy a first app to GKE.
- [**Exploring Storage Classes in GKE**](docs/gke-project/storage-classes.md) — the storage classes GKE provides.
- [**Exploring API Resources in GKE**](docs/gke-project/api-resources.md) — the API resources available on GKE.
- [**Creating Database Credentials for MongoDB**](docs/gke-project/database-credentials.md) — create MongoDB's credentials on GKE.
- [**Deploying the MongoDB StatefulSet, Part 1**](docs/gke-project/mongodb-statefulset-1.md) — deploy MongoDB on GKE, part 1.
- [**Deploying the MongoDB StatefulSet, Part 2**](docs/gke-project/mongodb-statefulset-2.md) — deploy MongoDB on GKE, part 2.
- [**Deploying the MongoDB StatefulSet, Part 3**](docs/gke-project/mongodb-statefulset-3.md) — deploy MongoDB on GKE, part 3.
- [**Deploying the Color API Application**](docs/gke-project/deploying-color-api.md) — deploy color-api on GKE.
- [**Creating a LoadBalancer Service for External Access**](docs/gke-project/loadbalancer-service.md) — expose color-api with a LoadBalancer Service.
- [**Color API v2.1.0-dev: Exposing Prometheus Metrics**](docs/gke-project/color-api-v2-1-metrics.md) — add Prometheus metrics to color-api.
- [**Customizing Database Deployments**](docs/gke-project/customizing-database-deployments.md) — customize the database's deployment per environment.
- [**Deploying the Prod Overlay and Customizing the Dev Color API Image**](docs/gke-project/prod-overlay-dev-image.md) — deploy the production overlay, and customize the development image.
- [**Denying All Ingress and Allowing Traffic Between Color API and MongoDB**](docs/gke-project/network-policies.md) — lock down traffic between Pods with NetworkPolicies.
- [**Allowing External Traffic into Color API Pods**](docs/gke-project/allowing-external-traffic.md) — let outside traffic reach color-api again.
- [**Registering Our Website Domain**](docs/gke-project/registering-domain.md) — register a domain for the project.
- [**Allocating Static IPs for Ingress**](docs/gke-project/static-ips.md) — reserve static IP addresses for Ingress.
- [**Creating Ingress Objects**](docs/gke-project/ingress-objects.md) — route web traffic to color-api with Ingress.
- [**Creating Managed TLS Certificates**](docs/gke-project/managed-tls-certificates.md) — serve the site over HTTPS with Google-managed certificates.
- [**Testing Ingress Traffic from the Web**](docs/gke-project/testing-ingress-traffic.md) — test traffic from the web to the color-api Pods.
- [**Project Cleanup**](docs/gke-project/project-cleanup.md) — delete everything the project created, so it stops costing money.

</details>

**Part 15 — Security**

- [**Introduction to Security in Kubernetes**](docs/security/introduction-to-security.md) — the layers of Kubernetes security: who can call the API, which Pods can talk, and what Pods may do. *(coming soon)*
- [**Role-Based Access Control (RBAC)**](docs/security/rbac.md) — Roles, ClusterRoles, and the bindings that grant them. *(coming soon)*
- [**Exploring the Cluster's Built-in Roles and ClusterRoles**](docs/security/built-in-roles.md) — the Roles and ClusterRoles a kubeadm cluster comes with. *(coming soon)*
- [**The Kubernetes API**](docs/security/kubernetes-api.md) — how the API is organized: groups, versions, and resources. *(coming soon)*
- [**Exploring API Resources**](docs/security/exploring-api-resources.md) — list the API's resources, and call the API directly. *(coming soon)*
- [**Creating Two Users: Alice and Bob**](docs/security/creating-users.md) — create two users with client certificates signed by the cluster. *(coming soon)*
- [**Configuring Access Credentials for Alice and Bob**](docs/security/user-credentials.md) — add Alice's and Bob's credentials to a kubeconfig. *(coming soon)*
- [**Setting Up Permissions to Read Pods**](docs/security/permissions-to-read-pods.md) — grant read access to Pods with a Role and a RoleBinding. *(coming soon)*
- [**Using ClusterRoles for Cluster-Wide Permissions**](docs/security/clusterroles.md) — grant permissions across namespaces with ClusterRoles. *(coming soon)*
- [**Exploring Subresources and Permissions**](docs/security/subresources.md) — permissions for subresources like logs and exec. *(coming soon)*
- [**Service Accounts and the Default Ones**](docs/security/service-accounts.md) — what ServiceAccounts are, and the default one in every namespace. *(coming soon)*
- [**Creating Our Own Service Accounts**](docs/security/own-service-accounts.md) — create a ServiceAccount with its own permissions, and clean up the RBAC labs. *(coming soon)*
- [**Introduction to Network Policies**](docs/security/introduction-to-network-policies.md) — what NetworkPolicies control, and how they select Pods. *(coming soon)*
- [**Installing Calico for Network Policies**](docs/security/installing-calico.md) — add Calico to node-1 to enforce NetworkPolicies, with flannel still handling the network. *(coming soon)*
- [**Denying All Ingress Traffic**](docs/security/deny-all-ingress.md) — block all incoming traffic to a namespace's Pods. *(coming soon)*
- [**Allowing Traffic Between Specific Pods**](docs/security/allow-traffic-between-pods.md) — let only chosen Pods reach each other. *(coming soon)*
- [**Exploring Pod Selectors**](docs/security/pod-selectors.md) — how a NetworkPolicy's pod selectors match Pods. *(coming soon)*
- [**Combining Pod Selectors**](docs/security/combining-pod-selectors.md) — combine pod and namespace selectors in one rule. *(coming soon)*
- [**Handling Egress Traffic**](docs/security/egress-traffic.md) — control the traffic Pods send out. *(coming soon)*
- [**Network Policies and Namespaces**](docs/security/network-policies-and-namespaces.md) — allow traffic across namespaces. *(coming soon)*
- [**Introduction to Pod Security Standards**](docs/security/pod-security-standards.md) — the three Pod Security Standards, and what each forbids. *(coming soon)*
- [**Working with Pod Security Standards**](docs/security/working-with-pss.md) — enforce a Pod Security Standard on a namespace, and find your way around its documentation. *(coming soon)*
