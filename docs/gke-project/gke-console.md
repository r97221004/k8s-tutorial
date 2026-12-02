# Exploring the GKE UI Console

> Look around the Google Kubernetes Engine pages of the console.

---

[Overview of GCP's UI Console](gcp-console.md) toured the console as a whole. This chapter opens the part for GKE: the **Kubernetes Engine** pages. There's no cluster yet, so most of them are empty. That's the point: you'll know where things will show up once [Creating a GKE Cluster](creating-gke-cluster.md) makes one.

## Before you start

You need the project from [Creating a Google Cloud Platform (GCP) Account](gcp-account.md), with the Kubernetes Engine API enabled, as in [Overview of GCP's UI Console](gcp-console.md#3-enable-the-apis).

## 1. Open it

In the console, check the project picker first: it should show the project for this course. Then type `Kubernetes Engine` in the search box and open it. Choose the pin next to its name, so it stays at the top of the navigation menu.

## 2. The menu

The menu on the left lists the GKE pages. The ones under **Resource Management** are the ones this project uses:

| Page | What it shows | From the command line |
|---|---|---|
| **Overview** | A summary of the clusters in the project | — |
| **Clusters** | The clusters, their location, version, and size. Where you create one | `gcloud container clusters list` |
| **Workloads** | Deployments, StatefulSets, DaemonSets, Jobs, and their Pods, across all clusters | `kubectl get deployments,statefulsets,daemonsets,jobs` |
| **Secrets & ConfigMaps** | The ConfigMaps and Secrets | `kubectl get configmaps,secrets` |
| **Storage** | PersistentVolumeClaims, and the StorageClasses the cluster offers | `kubectl get pvc,storageclass` |

This project doesn't use **Teams**, **Applications**, or the entries above them, like **All Fleets** and **Learn about Enterprise**: all of them are for running many clusters across an organisation. Below the list, **Marketplace** offers ready-made apps to install, and **Release Notes** says what's changed in GKE.

Services and Ingresses aren't in this list. The console's menus change now and then, so rather than hunt for them, type `Services` or `Ingress` in the search box, as for anything else.

## 3. An empty Workloads page

Open **Workloads**. With no cluster, it shows a card, **Deploy a containerized application**, with two buttons: **Create Deployment** and **Create Job**. Across the top, **Refresh** reloads the list, and **Delete** removes whatever you've selected in it.

Both buttons work, and build a Deployment or a Job from a form. This project doesn't use them. Like every part so far, it keeps its objects in manifests, in this repository, and applies them with `kubectl`. Something made in a form exists only in the cluster: there's no file to review, keep in Git, or apply again to the other environment, and it's easy for it to drift from the manifests without anyone noticing.

## 4. What the console is good for

Once the cluster runs, the console is a good place to **look**:

- **Is everything healthy?** Workloads lists each one with its status, across namespaces, and a filter narrows it down to `dev` or `prod`.
- **What does an object look like?** Opening one shows its details, its Pods, its events, and a **YAML** tab with the full object, like `kubectl get -o yaml`.
- **What did a Pod log?** Each Pod links to its logs, which GKE keeps in Cloud Logging, so they're still there after the Pod is gone, for 30 days by default, unlike `kubectl logs`.
- **Which disks exist?** Storage lists each claim and the Persistent Disk behind it, one of the things [Overview of Project Costs](project-costs.md) said to keep an eye on.

Changes, from now on, go through `kubectl` and `gcloud`. Use the console to check their results.

## Best practices

- **Check the project picker** before reading anything on these pages: they only show the selected project.
- **Look in the console; change with manifests.** Don't create or edit objects in the forms.
- **Filter by namespace** when you look, so dev and prod don't get mixed up.
- **Use the logs in the console** for Pods that have already gone.

---

[← Installing the gcloud CLI](gcloud-cli.md) · [↑ Contents](../../README.md) · [Creating a GKE Cluster →](creating-gke-cluster.md)
