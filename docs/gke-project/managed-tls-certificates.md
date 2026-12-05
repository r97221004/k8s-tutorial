# Creating Managed TLS Certificates

> Serve the site over HTTPS with Google-managed certificates.

---

[Creating Ingress Objects](ingress-objects.md) wrote the Ingresses and left them unapplied, waiting for a certificate. This chapter adds it: a **ManagedCertificate** per environment, a GKE object that asks Google to issue a TLS certificate for your names, and to renew it, with nothing for you to generate, store, or rotate. In this chapter, you'll write both certificates, attach them to the Ingresses, apply everything, and watch the load balancers and certificates being provisioned, which takes a while.

## Before you start

You need the last two chapters' work: the Ingress files, the NodePort Service deployed, and the DNS records pointing at the static addresses:

```bash
DOMAIN=example.com    # your domain
dig +short "dev.${DOMAIN}" "${DOMAIN}" "www.${DOMAIN}"
```

```text
203.0.113.200
203.0.113.201
203.0.113.201
```

The certificates depend on those records: Google only issues a certificate for a name that resolves to the load balancer that will serve it. Commands run from the repository's root.

## 1. Google-managed certificates

On `node-1`, a certificate would have been yours to handle: get one from a certificate authority, store it with its private key in a Secret, point the Ingress at it, and renew it before it expires, as the TLS section of [Ingress](../networking/ingress.md#tls-shape) sketched. On GKE, Google can do all of that. A ManagedCertificate names the domains; GKE has Google Cloud request a certificate for them from a certificate authority, attaches it to the Ingress's load balancer, and renews it automatically.

The conditions, from GKE's [guide to managed certificates](https://cloud.google.com/kubernetes-engine/docs/how-to/managed-certs):

- **You must own the names, and they must point at the load balancer.** That's how the certificate authority checks you control them: it connects to the name, and finds Google's load balancer there. That's why the DNS records came first.
- **No wildcards**, like `*.example.com`: each name is listed. Up to 100 per certificate.
- **The Ingress needs `kubernetes.io/ingress.class: "gce"`**, the annotation, not `ingressClassName`, which managed certificates don't support. The last chapter's Ingresses already have it.
- **The ManagedCertificate and the Ingress must be in the same namespace.**

## 2. Dev's certificate

[`dev/managed-cert.yaml`](../../manifests/gke-project/color-api/dev/managed-cert.yaml):

```yaml
# Dev's certificate: Google issues and renews it for these names, once they point at the Ingress.
apiVersion: networking.gke.io/v1
kind: ManagedCertificate
metadata:
  name: dev-mc
spec:
  domains:
    - dev.<YOUR_DOMAIN>
```

- **`apiVersion: networking.gke.io/v1`**: GKE's own API group, not Kubernetes'. A ManagedCertificate exists only on GKE, as [Exploring API Resources in GKE](api-resources.md) showed when it listed GKE's extra resource types.
- **`domains`**: the names the certificate covers. Dev answers on one, `dev.<YOUR_DOMAIN>`, the same as its Ingress's `host`.

The object's name, `dev-mc`, is only how the Ingress refers to it. The certificate it creates in Google Cloud gets a generated name of its own.

## 3. Prod's certificate

[`prod/managed-cert.yaml`](../../manifests/gke-project/color-api/prod/managed-cert.yaml):

```yaml
# Prod's certificate: one certificate for both names prod answers on.
apiVersion: networking.gke.io/v1
kind: ManagedCertificate
metadata:
  name: prod-mc
spec:
  domains:
    - <YOUR_DOMAIN>
    - www.<YOUR_DOMAIN>
```

Two names, one certificate: the bare domain and `www`, the two hosts in prod's Ingress. A browser accepts a certificate for any name it lists, so one covers both.

Why one certificate per environment, rather than one for all three names? Each certificate is attached to one Ingress, and each Ingress is in its own namespace, with its own load balancer. Dev's load balancer only needs dev's name; prod's only prod's. Separate certificates also keep the environments independent: a mistake in dev's name can't hold up prod's certificate.

## 4. Attach them to the Ingresses

One more annotation on each Ingress, [`dev/ingress.yaml`](../../manifests/gke-project/color-api/dev/ingress.yaml):

```yaml
  annotations:
    kubernetes.io/ingress.global-static-ip-name: color-api-dev-ip   # the address reserved for dev
    kubernetes.io/ingress.class: "gce"                               # GKE's external load balancer; deprecated, but GKE still reads it
    networking.gke.io/managed-certificates: dev-mc                  # the ManagedCertificate(s) to serve, comma-separated
```

And `prod-mc` in [`prod/ingress.yaml`](../../manifests/gke-project/color-api/prod/ingress.yaml). The annotation takes a comma-separated list, so one Ingress can serve several certificates; here, each needs one. The comment the last chapter left at the top, *not listed in kustomization.yaml yet*, goes: from now on, it is.

The rules don't change. The certificate isn't tied to a rule: the load balancer presents whichever certificate matches the name the browser asked for.

## 5. Add them to the kustomizations

Both files join dev's resources, in [`dev/kustomization.yaml`](../../manifests/gke-project/color-api/dev/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev

resources:
  - ../_base
  - managed-cert.yaml
  - ingress.yaml

labels:
  - pairs:                    # the base's labels, for this folder's own objects: the Ingress and its certificate
      app: color-api
      project: proj-gke

patches:
  - path: use-dev-image.yaml
```

[`prod/kustomization.yaml`](../../manifests/gke-project/color-api/prod/kustomization.yaml), the same. The two files are resources of the overlay, not patches: objects only this environment has. `namespace: dev` puts them in `dev`, as for the base's objects.

The `labels` are new in the overlay. The base's `labels` only reach the base's objects, so without these, the Ingress and the certificate would have none, and `-l project=proj-gke` wouldn't find them, unlike everything else in the project. Same pairs as the base's, plain, without `includeTemplates`: on the two new objects, they add the labels; on the base's objects, which already have them with the same values, they change nothing. A build before and after differs only in the Ingress's and the certificate's `metadata`.

### Your domain

The Ingresses and certificates say `<YOUR_DOMAIN>`, four files in all. Put your domain in its place, as you did your Docker Hub username, and check that none is left:

```bash
grep -rn '<YOUR_DOMAIN>' manifests/gke-project/color-api
```

No output means done. Applied as it is, a host of `dev.<YOUR_DOMAIN>` is rejected: `<` and `>` aren't allowed in a host name. As with the image, these are edits to your copy; `git stash` before a `git pull` keeps them, as [Deploying the Color API Application](deploying-color-api.md#3-your-image) described.

## 6. Apply

```bash
kubectl apply -k manifests/gke-project/color-api/dev
```

```text
service/color-svc unchanged
service/color-svc-np unchanged
deployment.apps/color-api unchanged
managedcertificate.networking.gke.io/dev-mc created
Warning: annotation "kubernetes.io/ingress.class" is deprecated, please use 'spec.ingressClassName' instead
ingress.networking.k8s.io/dev-ingress created
networkpolicy.networking.k8s.io/allow-external unchanged
```

The certificate and the Ingress are new; the rest is as it was. The warning is the one [the last chapter](ingress-objects.md#the-annotations) expected: ignore it, GKE still needs the annotation. Prod, the same:

```bash
kubectl apply -k manifests/gke-project/color-api/prod
```

## 7. Watch it provision

Now Google Cloud has work to do: build two load balancers, and get two certificates issued. That takes time, so check, and don't expect much at first.

### The certificates

```bash
kubectl get managedcertificates -n dev
```

```text
NAME     AGE   STATUS
dev-mc   1m    Provisioning
```

`Provisioning`: requested, not issued yet. The details:

```bash
kubectl describe managedcertificate dev-mc -n dev
```

```text
...
Spec:
  Domains:
    dev.example.com
Status:
  Certificate Name:    mcrt-3f8e2a71-...
  Certificate Status:  Provisioning
  Domain Status:
    Domain:  dev.example.com
    Status:  Provisioning
...
```

A status for the certificate, and one per domain. For prod, two domains, each with its own status. When they're issued, all of them read `Active`.

### The Ingress

```bash
kubectl get ingress -n dev
```

```text
NAME          CLASS    HOSTS             ADDRESS         PORTS   AGE
dev-ingress   <none>   dev.example.com   203.0.113.200   80      3m
```

`CLASS` is `<none>`, because the class is the annotation, not the field. `ADDRESS` stays empty for the first minutes, then shows the static address, `color-api-dev-ip`'s, once the load balancer has its forwarding rule. `PORTS` says `80`, and keeps saying it: kubectl derives that column from the Ingress's `spec.tls`, which a managed certificate doesn't use. The load balancer serves `443` all the same, once the certificate is active.

```bash
kubectl describe ingress dev-ingress -n dev
```

```text
...
Events:
  Type    Reason  Age   From                     Message
  ----    ------  ----  ----                     -------
  Normal  Sync    3m    loadbalancer-controller  Scheduled for sync
...
```

`Scheduled for sync`: the GKE Ingress controller picked it up, and is creating the load balancer. Later events, and annotations like `ingress.kubernetes.io/backends`, show its parts appearing, and the backends' health: `UNHEALTHY` at first, `HEALTHY` once the health check, built from the readiness probe as [the last chapter](ingress-objects.md#the-rule) said, has seen the Pods pass. What matters is that no `Warning` events appear. Prod's Ingress shows the same.

The static addresses changed state too:

```bash
gcloud compute addresses list --global
```

```text
NAME               ADDRESS/RANGE   TYPE      PURPOSE  NETWORK  REGION  SUBNET  STATUS
color-api-dev-ip   203.0.113.200   EXTERNAL                                    IN_USE
color-api-prod-ip  203.0.113.201   EXTERNAL                                    IN_USE
```

`IN_USE`: each one is the address of a load balancer now.

### How long

- **The load balancer**: a few minutes until the `ADDRESS` appears, and a few more until the backends are healthy and it answers.
- **The certificate**: longer. GKE's guide says up to 60 minutes, and it often takes 15 to 30. It can only be issued once the load balancer is up and the name resolves to it, so the clock effectively starts after the load balancer.

Check back with `kubectl get managedcertificates -n dev` and `-n prod` every few minutes. Meanwhile, [Testing Ingress Traffic from the Web](testing-ingress-traffic.md) is where the site gets tried, over `http` and then `https`.

### If it doesn't become `Active`

A domain status other than `Provisioning` or `Active` says what's wrong. The names below are in the form the ManagedCertificate's status uses, `FailedNotVisible`; if yours reads differently, match it by meaning. Google Cloud's [certificate troubleshooting page](https://cloud.google.com/load-balancing/docs/ssl-certificates/troubleshooting) writes them as `FAILED_NOT_VISIBLE` and so on:

| Domain status | Meaning | What to check |
| --- | --- | --- |
| `FailedNotVisible` | The name didn't lead to this load balancer | The DNS record points at this Ingress's static address; the Ingress has an `ADDRESS`. Right after setup, propagation may simply not be done: it retries |
| `FailedCaaChecking`, `FailedCaaForbidden` | A `CAA` record on the domain forbids the certificate authority Google uses | Only if you added `CAA` records; a new domain has none |
| `FailedRateLimited` | The certificate authority's rate limit | Wait, and avoid deleting and re-creating certificates repeatedly |

GKE keeps retrying in the background; a `FailedNotVisible` that's only a matter of propagation turns into `Active` without anything from you. A wrong name in `domains` doesn't fix itself: correct the file, and apply again. Google Cloud can't change an issued certificate, so it deletes it and requests a new one, and the wait starts over. On a site that's already serving HTTPS, that means a gap without a certificate; GKE's [Ingress troubleshooting guide](https://cloud.google.com/kubernetes-engine/docs/troubleshooting/ingress#manual-update) describes attaching a new ManagedCertificate alongside the old one first, to avoid it.

## Costs

Each Ingress is now a Google Cloud load balancer, billed by the hour like the `LoadBalancer` Services' ones: by **forwarding rule**, the load balancer's entry point, plus data processed. With HTTPS, an Ingress has two rules, one for `80` and one for `443`, so the two Ingresses make four. The [network pricing page](https://cloud.google.com/vpc/network-pricing) lists global forwarding rules at 0.025 US dollars an hour for the first five together, about 18 dollars a month for these four, on top of the `LoadBalancer` Services' regional ones. The static addresses no longer cost extra, now that they're in use.

The `LoadBalancer` Services are now redundant, once the Ingresses work. The plan is to remove them in [the next chapter](testing-ingress-traffic.md), once the Ingresses are tested.

## Best practices

- **Let Google manage certificates** on GKE when the names are yours and the load balancer is Google's: nothing to store, nothing to renew.
- **Point the DNS records at the static address before requesting the certificate**: it can only be issued once the name leads to the load balancer.
- **One ManagedCertificate per Ingress**, listing exactly the hosts that Ingress serves.
- **Put environment-specific objects in the overlay's `resources`**, like the Ingress and its certificate.
- **Be patient, and read the domain status**: `Provisioning` for half an hour is normal; a `Failed` status names the problem.
- **Don't recreate certificates in a loop** while waiting: it can hit the certificate authority's rate limits.

---

[← Creating Ingress Objects](ingress-objects.md) · [↑ Contents](../../README.md) · [Testing Ingress Traffic from the Web →](testing-ingress-traffic.md)
