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

If this machine's `kubectl` already reaches another cluster, like the kubeadm one, you'll see its context's name instead, such as `kubernetes-admin@kubernetes`. Either way, it isn't the GKE cluster yet.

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

If you have other contexts, like a local cluster, `kubectl` now holds them side by side. If you only ever have this one cluster, there's nothing to switch, and `get-credentials` already selected it: skip ahead to the best practices. Otherwise, list the contexts' names, and see which one is current:

```bash
kubectl config get-contexts -o name
kubectl config current-context
```

```text
gke_color-api-gke-482910_asia-east1_demo-cluster
kubernetes-admin@kubernetes
gke_color-api-gke-482910_asia-east1_demo-cluster
```

The first two lines are the contexts; the last is the current one: `get-credentials` switched to GKE. `kubernetes-admin@kubernetes` is the name kubeadm gives its cluster's context, so it's the kubeadm cluster from [Part 2](../cluster-setup/before-you-start.md). You'll only see it if this machine's `kubectl` also reaches that cluster; if it runs on the node alone, as Part 2 set it up, it has a config file of its own there. Yours may list other contexts, or none.

Without `-o name`, `get-contexts` prints a table, with a `*` in front of the current context. GKE's long names repeat in three of its columns, though, so in most terminals the table is too wide, and wraps.

Switch with `use-context`, using a name from the list. Back to the local cluster, and then to GKE again:

```bash
kubectl config use-context kubernetes-admin@kubernetes
kubectl config use-context gke_color-api-gke-482910_asia-east1_demo-cluster
```

```text
Switched to context "kubernetes-admin@kubernetes".
Switched to context "gke_color-api-gke-482910_asia-east1_demo-cluster".
```

The choice is saved in `~/.kube/config`, so it lasts: new terminals, and later sessions, use the same context until you switch again. Every `kubectl` command acts on it, so check it before anything that changes things, with `kubectl config current-context`. An `apply` or a `delete` meant for a local cluster lands in GKE just as readily. To run a single command against another cluster without switching, add `--context <NAME>`.

**k9s follows too.** If you have [k9s](../cluster-setup/k9s.md) on your laptop as well, it reads the same `~/.kube/config`, and opens on the current context, so after a `use-context`, the next k9s you start shows the other cluster. One that's already open stays on the cluster it started with; quit it and start it again. Inside k9s, `:ctx` lists the contexts, and **Enter** on one switches to it; that also changes the current context for `kubectl`. To open k9s on a cluster without changing the current context, start it with `k9s --context <NAME>`.

## Best practices

- **Install the auth plugin with `kubectl`**, before `get-credentials`, so GKE logins work from the start.
- **Pass `--region` to `get-credentials`**, and to other cluster commands, rather than relying on a default zone.
- **Check the current context** before commands that change things, whenever you have more than one cluster.
- **Get credentials with `gcloud` on each machine**, rather than copying kubeconfig files around: the file only says how to log in, and access follows the Google login on that machine.

---

[← Creating a GKE Cluster](creating-gke-cluster.md) · [↑ Contents](../../README.md) · [Deploying an Nginx-based Website →](nginx-website.md)
