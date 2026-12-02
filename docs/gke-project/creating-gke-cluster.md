# Creating a GKE Cluster

> Create the Google Kubernetes Engine cluster.

---

Time for the cluster itself. On `node-1`, that took kubeadm, a container runtime, and a network plugin. On GKE, it's a form in the console, or one `gcloud` command, and a few minutes' wait. This chapter creates an **Autopilot** cluster, named `demo-cluster`, that the rest of the project runs in.

## Before you start

You need:

- The project, with the two APIs enabled, from [Overview of GCP's UI Console](gcp-console.md#3-enable-the-apis).
- `gcloud`, logged in and pointed at the project, from [Installing the gcloud CLI](gcloud-cli.md), for checking the result.

From this chapter on, the project costs money: a cluster is billed for as long as it exists. [Overview of Project Costs](project-costs.md) has the details.

## 1. Autopilot or Standard

GKE runs clusters in two modes:

| | **Autopilot** | **Standard** |
|---|---|---|
| **The nodes** | Google creates, sizes, upgrades, and removes them, to fit your Pods | You choose the machine type and the number, in node pools, and look after them |
| **You pay for** | What your Pods request: CPU, memory, and storage | The node VMs, whether your Pods fill them or not |
| **Location** | Always **regional** | Zonal or regional |
| **What you can run** | Most workloads; a few things, like privileged Pods, aren't allowed | Anything |

This project uses **Autopilot**. You'll never pick a node size, or pay for one half-empty: you write Pods with requests, as in the earlier parts, and GKE finds room for them. The resource **requests** in the manifests matter more than on `node-1`, because they're what you're billed for.

They aren't always billed exactly as written, though. Autopilot has minimum requests, and rules for how CPU and memory relate, and raises a Pod's requests to meet them. A container with no requests at all gets defaults. The minimums change between versions; [GKE's Autopilot resource requests page](https://cloud.google.com/kubernetes-engine/docs/concepts/autopilot-resource-requests) has the current ones.

Autopilot clusters are always regional: the control plane and the nodes are spread across the zones of one region. That doesn't multiply the cost here, as it would for a Standard cluster's node pool, because you pay per Pod, not per node. And the free tier from [Overview of Project Costs](project-costs.md#1-what-youll-pay-for) covers the cluster fee for one Autopilot cluster.

## 2. Create it in the console

In the console, open **Kubernetes Engine**, and on the **Overview** or **Clusters** page choose **Create cluster**. The form that opens is **Create an Autopilot cluster**; the **Switch to Standard cluster** link at the top is for the other mode, which this project doesn't use.

The form has five steps, listed on the left.

**1. Cluster basics.**

- **Name**: `demo-cluster`.
- **Region**: the one you chose as your default in [Installing the gcloud CLI](gcloud-cli.md#2-log-in-and-choose-the-project), for example `asia-east1`.

Both are fixed once the cluster exists: to change either, you'd have to create a new cluster.

**2. Fleet registration.** Leave **Register cluster to the fleet** unchecked. Fleets group many clusters for managing them together; with one cluster, there's nothing to group.

**3. Networking.** Leave the defaults:

- **Network** and **Node subnet**: `default`, the network every new project comes with.
- **IPv4 network access**: **Public cluster**. A private cluster gives nodes only internal addresses, which takes more setup to reach. This one can't be changed later either, as the form says.
- **Cluster default Pod address range**: `/17`, the block of addresses Pods get theirs from. Plenty for this project.

**4. Advanced settings.** Leave **Target release channel** at **Regular (recommended)**. GKE upgrades its clusters' Kubernetes version itself, and the channel says how early: **Rapid** gets new versions first, **Stable** last, and **Regular** in between. Leave the rest as it is.

**5. Review and create.** A summary of the settings, with a lock next to the ones that can't change later. Check the name and the region. The page can also show the equivalent `gcloud` command, which is worth a look: everything the form just did, in one line.

Choose **Create**. Creating the cluster takes several minutes.

### Or, from the command line

The same cluster, with `gcloud`:

```bash
gcloud container clusters create-auto demo-cluster \
  --region asia-east1 \
  --release-channel regular
```

The network, the public access, and the Pod range are left to their defaults. The console's version of the command spells them all out, and may use `gcloud beta`. GKE's defaults do change over time, so if yours must match the form exactly, copy the console's command, or check the flags with `gcloud container clusters create-auto --help`.

The command waits until the cluster is ready, and prints it. Add `--async` to get the prompt back at once, and check on it in the console.

Use one way or the other, not both: the second would fail, as the name is taken.

## 3. Check it

When it's done, the cluster shows on the **Clusters** page with a green check. Open it to see its details:

- **Location type**: `Regional`, with the region and its zones under **Default node zones**.
- **Release channel** and **Version**: the Kubernetes version it runs.
- **External endpoint**: the control plane's public address, the one `kubectl` will talk to.

The buttons along the top include **Connect**, which the next chapter uses, and **Delete**, which [Project Cleanup](project-cleanup.md) uses.

From your laptop:

```bash
gcloud container clusters list
```

```text
NAME          LOCATION    MASTER_VERSION      MASTER_IP     MACHINE_TYPE   NODE_VERSION        NUM_NODES  STATUS   STACK_TYPE
demo-cluster  asia-east1  1.37.1-gke.1552000  203.0.113.10  ek-standard-8  1.37.1-gke.1552000  1          RUNNING  IPV4
```

Your version, address, and machine type will differ. `RUNNING` is what matters.

There's a node already, though no Pod of yours is running. GKE runs Pods of its own in every cluster, in `kube-system` and `gmp-system`: DNS, logging and metrics agents, storage drivers. Autopilot adds a node for them a few minutes after the cluster is created. Check right after creating it, and you may see `0` nodes, with `MACHINE_TYPE` and `NODE_VERSION` empty; run the command again a few minutes later.

Autopilot picks the node's machine type itself, and adds and removes nodes as Pods need them. You don't manage them, or pay for them as VMs: Autopilot bills the Pods you run, not the nodes.

The nodes it adds still count against the trial's vCPU limit, from [Creating a Google Cloud Platform (GCP) Account](gcp-account.md#1-sign-up): you don't choose them, but they're VMs in your project. This project's Pods are small, so they should stay under it. If you ever see Pods stuck in `Pending`, with a quota error in their events, that's the likely cause: search for `Quotas` in the console to find the **Quotas & System Limits** page, which shows what you're using.

## Best practices

- **Use Autopilot unless you need control of the nodes.** It's less to look after, and you pay for what you run.
- **Set resource requests on every container.** On Autopilot, they decide both where a Pod fits and what it costs.
- **Stay on a release channel**, so GKE keeps the cluster on supported versions.
- **Check the equivalent `gcloud` command** before creating, so the setup can be repeated, and kept in a script.

---

[← Exploring the GKE UI Console](gke-console.md) · [↑ Contents](../../README.md) · [Connecting kubectl and GKE →](connecting-kubectl.md)
