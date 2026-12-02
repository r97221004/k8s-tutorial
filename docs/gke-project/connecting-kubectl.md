# Connecting kubectl and GKE

> Point kubectl at the GKE cluster.

---

The cluster is running, but so far only `gcloud` and the console can see it. Everything from here on goes through `kubectl`, as in every part before, except that it runs on your laptop instead of `node-1`. This chapter installs it, gives it the cluster's address and a way to log in, and checks that it works.

## Before you start

You need:

- `gcloud`, logged in and pointed at the project, from [Installing the gcloud CLI](gcloud-cli.md).
- The cluster, `demo-cluster`, from [Creating a GKE Cluster](creating-gke-cluster.md), showing `RUNNING`.

## 1. Install kubectl and the auth plugin

You need two things on your laptop:

- **`kubectl`** itself. Until now it ran on `node-1`, so your laptop may not have it.
- **`gke-gcloud-auth-plugin`**. `kubectl` doesn't know how to log in to Google Cloud. This small program does it for it: each time `kubectl` talks to the cluster, the plugin gets a short-lived token from your `gcloud` login and hands it over. Without it, `kubectl` can't authenticate to GKE at all.

Install them the way you installed `gcloud`:

| `gcloud` installed with | Command |
|---|---|
| Homebrew, the archive, or the Windows installer | `gcloud components install kubectl gke-gcloud-auth-plugin` |
| `apt`, on Ubuntu | `sudo apt-get install -y kubectl google-cloud-cli-gke-gcloud-auth-plugin` |

On Ubuntu, components are `apt` packages, as [Installing the gcloud CLI](gcloud-cli.md#3-keep-it-up-to-date) said. If `gcloud components install` refuses on your system, follow what its message says; on macOS, `brew install kubectl` gives you `kubectl`.

If you already have a `kubectl` from somewhere else, like Homebrew or Docker Desktop, it works too: install just the plugin.

Check both:

```bash
kubectl version --client
gke-gcloud-auth-plugin --version
```

Each prints a version. If your shell says `command not found`, open a new terminal, so it picks up the new commands.

## 2. Where kubectl points now

Recall from [The kubectl CLI](../getting-started/kubectl-cli.md#its-just-an-api-client) that `kubectl` is just an API client: which cluster it talks to comes from its **kubeconfig**, `~/.kube/config`, and the **context** selected in it. Check the current one:

```bash
kubectl config current-context
```

On a laptop that has never used `kubectl`, there's no kubeconfig yet:

```text
error: current-context is not set
```

If you've used a local cluster, like Docker Desktop's or minikube, you'll see its name instead. Either way, it isn't the GKE cluster yet.

## 3. Get the cluster's credentials

One `gcloud` command fills in the kubeconfig:

```bash
gcloud container clusters get-credentials demo-cluster --region asia-east1
```

```text
Fetching cluster endpoint and auth data.
kubeconfig entry generated for demo-cluster.
```

Use the region you created the cluster in. The `--region` matters if, in [Installing the gcloud CLI](gcloud-cli.md#2-log-in-and-choose-the-project), you set a default **zone** too, as `gcloud init` suggests. Without `--region`, `gcloud` then looks for the cluster in that zone, and an Autopilot cluster is regional, so it isn't there:

```text
ERROR: (gcloud.container.clusters.get-credentials) ResponseError: code=404, message=Not found: ...
Could not find [demo-cluster] in [asia-east1-b].
Did you mean [demo-cluster] in [asia-east1]?
```

If you see a warning instead, `CRITICAL: ACTION REQUIRED: gke-gcloud-auth-plugin ... was not found`, the plugin from section 1 isn't installed, or isn't on your `PATH`. The kubeconfig entry is written anyway, but `kubectl` can't log in with it until the plugin is there.

The command added three entries to `~/.kube/config`, as any kubeconfig has, and made the new context the current one:

- **A cluster**: the control plane's address, the **External endpoint** from the console, and its certificate.
- **A user**: not a password or a key, but an instruction to run `gke-gcloud-auth-plugin` for a token.
- **A context**, pairing the two, named `gke_<PROJECT_ID>_<REGION>_<CLUSTER>`, like `gke_color-api-gke-482910_asia-east1_demo-cluster`.

The user entry shows how the login works:

```bash
kubectl config view --minify
```

```yaml
users:
- name: gke_color-api-gke-482910_asia-east1_demo-cluster
  user:
    exec:
      apiVersion: client.authentication.k8s.io/v1beta1
      command: gke-gcloud-auth-plugin
      ...
```

(`--minify` shows only the current context's entries; the output above is cut down to the user.) Nothing secret is stored in the file: the token comes fresh from your `gcloud` login each time.

## 4. Check it

```bash
kubectl config current-context
kubectl get nodes
```

```text
gke_color-api-gke-482910_asia-east1_demo-cluster
NAME                                                  STATUS   ROLES    AGE   VERSION
gk3-demo-cluster-nap-ek-standard-8-12-ffcb8f88-kkht   Ready    <none>   17m   v1.37.1-gke.1552000
```

That's the node Autopilot added for GKE's own Pods, as [Creating a GKE Cluster](creating-gke-cluster.md#3-check-it) explained. Your node names, and how many there are, will differ. What matters is that `kubectl` answers, from your laptop, about a cluster in Google Cloud. Every `kubectl` command from the earlier parts works the same way from here on.

## 5. More than one cluster

If you have other contexts, like a local cluster, `kubectl` now holds them side by side:

```bash
kubectl config get-contexts -o name
```

```text
docker-desktop
gke_color-api-gke-482910_asia-east1_demo-cluster
```

Without `-o name`, the list has more columns, and a `*` in the first marks the current one; `kubectl config current-context` says the same. Switch with `use-context`, using a name from the list:

```bash
kubectl config use-context docker-desktop
kubectl config use-context gke_color-api-gke-482910_asia-east1_demo-cluster
```

Every `kubectl` command acts on the current context, so check it before anything that changes things: an `apply` or a `delete` meant for a local cluster lands in GKE just as readily. To run a single command against another cluster without switching, add `--context <NAME>`.

If you only ever have this one cluster, there's nothing to switch, and `get-credentials` already selected it.

## Best practices

- **Install the auth plugin with `kubectl`**, before `get-credentials`, so GKE logins work from the start.
- **Pass `--region` to `get-credentials`**, and to other cluster commands, rather than relying on a default zone.
- **Check the current context** before commands that change things, whenever you have more than one cluster.
- **Get credentials with `gcloud` on each machine**, rather than copying kubeconfig files around: the file only says how to log in, and access follows the Google login on that machine.

---

[← Creating a GKE Cluster](creating-gke-cluster.md) · [↑ Contents](../../README.md) · [Deploying an Nginx-based Website →](nginx-website.md)
