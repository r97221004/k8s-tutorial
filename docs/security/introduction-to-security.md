# Introduction to Security in Kubernetes

> The layers of Kubernetes security: who can call the API, which Pods can talk, and what Pods may do.

---

Every part so far, apart from the GKE project, has run on `node-1` as kubeadm set it up: one all-powerful user, Pods that run as whoever their image says, and every Pod free to reach every other. That's comfortable for learning, and far too permissive for a real cluster. Security in Kubernetes isn't one setting; it's a set of layers, each with its own risks and its own tools. This chapter is the map: what can go wrong, which tools address it, and which of them the rest of this part covers. In this chapter, you'll go through the common risks, check how `node-1` stands against each, and see where the next chapters fit.

## Before you start

You need `node-1` from [Part 2](../cluster-setup/before-you-start.md), and to be logged in on it, as usual:

```bash
kubectl get nodes
```

```text
NAME     STATUS   ROLES           AGE   VERSION
node-1   Ready    control-plane   60d   v1.30.x
```

Nothing in this chapter changes the cluster, apart from one short-lived Pod that deletes itself: it only looks.

## 1. The layers

A cluster has many parts, and each is a place where something can go wrong:

- **The control plane**: the API server above all. Every change to the cluster goes through it, so whoever can call it, with enough permissions, controls the cluster.
- **The nodes**: the machines the containers run on. A container that escapes to its node reaches everything on that node.
- **The network**: Pods, Services, and the traffic between them, and from outside.
- **The workloads**: the containers themselves, their images, and what they're allowed to do.
- **The people and systems** that use the cluster: you, your colleagues, CI pipelines, and the apps that call the API from inside.

Security means thinking about each of these, not only one. The next section goes through what typically goes wrong.

## 2. What can go wrong

Five common risks, with what usually causes them:

| Risk | What it leads to | Common causes |
| --- | --- | --- |
| **Unauthorized access to the API** | An attacker who reaches the API server with valid credentials controls the cluster | The API server open to the internet; weak, default, or leaked credentials |
| **Insecure workloads** | A compromised container escalates its privileges, or escapes to the node | Containers running as `root`, or `privileged`; host directories mounted into containers |
| **Overly permissive roles** | One stolen credential can do everything | Broad permissions given to users or ServiceAccounts, beyond what they need |
| **No network segmentation** | A compromised Pod reaches every other Pod, and moves from service to service | The default: every Pod can talk to every Pod |
| **Unprotected data, at rest and in transit** | Data read from etcd, from disks, or off the wire | No encryption at rest; plain HTTP instead of TLS |

They build on each other. A vulnerable image gets a container compromised; running as `root`, it reaches further; with a powerful ServiceAccount, it calls the API; with no network policies, it reaches the database directly. Each layer you secure breaks one link of that chain.

## 3. How `node-1` stands

Here's the same list, checked against the cluster you've been using. Each check is read-only.

### Who you are, and what you can do

```bash
kubectl auth whoami
```

```text
ATTRIBUTE   VALUE
Username    kubernetes-admin
Groups      [kubeadm:cluster-admins system:authenticated]
```

You're `kubernetes-admin`, authenticated with a client certificate, the credential kubeadm wrote to `/etc/kubernetes/admin.conf`, and the [Ansible role copied](../cluster-setup/before-you-start.md#2-work-on-the-node) to your `~/.kube/config`. Its group is bound to `cluster-admin`, the role that allows everything:

```bash
kubectl auth can-i '*' '*' --all-namespaces
```

```text
yes
```

Every verb, on every resource, in every namespace. Anyone who copies that file has the same power, until the certificate expires, a year after kubeadm issued it. And there's no taking it back sooner: Kubernetes has no way to revoke a client certificate. A leaked one stays valid until it expires, or until the cluster's whole certificate authority is replaced. That's a reason for everyone to have an identity of their own, with only the permissions they need, as Alice and Bob will in [Creating Two Users](creating-users.md). For a lab with one person, that's fine. For a team, everyone sharing one admin credential is the **overly permissive roles** risk exactly.

### Who can reach the API

The API server listens on port `6443` of `node-1`. As [NodePort Services](../services/nodeport-services.md#3-why-your-laptop-cant-use-that-address) found, the cloud provider's firewall only lets SSH in, so from the internet, `6443` is closed: you reach the API by logging in to the node first. That's a good default to keep. Opening `6443` to the world, even with certificates required, is the **unauthorized access** risk's first cause.

### What a Pod runs as

```bash
kubectl run whoami --image=busybox:1.36 --restart=Never --rm -it -- id
```

```text
uid=0(root) gid=0(root) groups=0(root),10(wheel)
pod "whoami" deleted
```

`root`. Nothing in the cluster stopped it, or even warned about it: the image runs as `root`, and no rule says otherwise. Namespaces carry no Pod Security labels yet:

```bash
kubectl get namespace default --show-labels
```

```text
NAME      STATUS   AGE   LABELS
default   Active   60d   kubernetes.io/metadata.name=default
```

That's the **insecure workloads** risk: nothing prevents a Pod from running as `root`, as `privileged`, or with the node's filesystem mounted.

### Which Pods can talk

```bash
kubectl get networkpolicies --all-namespaces
```

```text
No resources found
```

No policies, so every Pod can reach every Pod. And even if there were some, `node-1`'s network plugin, flannel, doesn't enforce them, as [Installing Calico for Network Policies](installing-calico.md) will explain: they'd be accepted, and ignored. That's **no network segmentation**, twice over.

### What's encrypted

```bash
sudo grep -c encryption-provider-config /etc/kubernetes/manifests/kube-apiserver.yaml
```

```text
0
```

The API server has no encryption configuration, so Secrets are stored in etcd unencrypted, as [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md#2-base64-isnt-encryption) said. In transit, the control plane is better off: kubeadm set up TLS between its components, with the certificates in `/etc/kubernetes/pki`. Your apps' traffic is another matter: color-api answered over plain HTTP everywhere except behind [GKE's managed certificates](../gke-project/managed-tls-certificates.md).

## 4. The tools

Kubernetes, and the ecosystem around it, has a tool for each risk. These are the main ones; there are many more.

| Tool | Addresses | What it does |
| --- | --- | --- |
| **RBAC**, role-based access control | Overly permissive roles; unauthorized access | Defines roles, sets of allowed actions, and binds them to users, groups, and ServiceAccounts, so each gets only what it needs: the **principle of least privilege** |
| **NetworkPolicies** | No network segmentation | Controls which Pods can reach which, and where Pods can send traffic: deny everything, then allow what's needed |
| **Pod Security Standards** | Insecure workloads | Sets, per namespace, what Pods may do, like running as `root`, and enforces, warns, or audits when a Pod breaks it |
| **Encryption at rest** | Unprotected data | Encrypts Secrets, and other resources you choose, before the API server writes them to etcd; disks can be encrypted by the storage behind them |
| **TLS** | Unprotected data in transit | Encrypts traffic to and between apps, as the GKE project's Ingress did |
| **Image security** | Insecure workloads | Not a Kubernetes feature: images with as few known vulnerabilities as possible, scanned regularly, and rebuilt quickly when a fix comes out |

Image security deserves a word, because it's where most attacks start. A **known vulnerability** in an image is one already published, with a fix usually available; a scanner, like Trivy or the one in your registry, finds them by comparing the image's packages with the published lists. Small base images have fewer packages to be vulnerable, and pinned tags, like the `busybox:1.36` and `mongo:8.0.0` this tutorial uses, mean you know what you're running. New vulnerabilities are found all the time, so what matters as much is being able to rebuild and redeploy quickly when one is.

## 5. What this part covers

This part takes three of those tools in depth, the ones built into Kubernetes and enforced by the cluster itself:

- **RBAC and the Kubernetes API**: how the API is organized, how requests to it are authenticated and authorized, two new users, Alice and Bob, with only the permissions they need, and ServiceAccounts, the identities of Pods. Starting with [Role-Based Access Control (RBAC)](rbac.md).
- **NetworkPolicies**: first [Installing Calico](installing-calico.md), so that `node-1` enforces them, then denying all traffic, and allowing it back, Pod by Pod and namespace by namespace. The GKE project already used two, in [Denying All Ingress](../gke-project/network-policies.md); this part goes through how they work.
- **Pod Security Standards**: the three levels Kubernetes defines, and enforcing one on a namespace, so that a `root` Pod like the one above gets refused.

Encryption at rest, TLS, and image scanning stay outside this part: each depends heavily on where the cluster runs and which tools you choose. [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md) has the starting point for encryption at rest on a kubeadm cluster.

Security is a field of its own, and this part is the foundation: the habit of asking who can do what, to which, from where, and the Kubernetes objects that answer it.

## Best practices

- **Think in layers**: the API, the nodes, the network, the workloads, and the people. Securing one doesn't secure the others.
- **Keep the API server off the internet**, or behind a narrow firewall rule, and never share the admin credential.
- **Give every user and ServiceAccount the least privilege** it needs, with RBAC.
- **Deny network traffic by default**, and allow only what's needed, with NetworkPolicies, on a network plugin that enforces them.
- **Don't run containers as `root`** unless they must, and enforce it per namespace with Pod Security Standards.
- **Encrypt what matters**: Secrets at rest, and traffic in transit with TLS.
- **Use small, pinned, regularly scanned images**, and be ready to rebuild when a fix comes out.

---

[← Project Cleanup](../gke-project/project-cleanup.md) · [↑ Contents](../../README.md) · [Role-Based Access Control (RBAC) →](rbac.md)
