# Testing Ingress Traffic from the Web

> Test traffic from the web to the color-api Pods.

---

[Creating Managed TLS Certificates](managed-tls-certificates.md) applied the Ingresses and their certificates, and left Google Cloud to build the load balancers and get the certificates issued. Once that's done, color-api is reachable the way a real site is: by name, over HTTPS. This chapter checks every part of that, and then retires what it replaces. In this chapter, you'll confirm the certificates are active, read what the Ingress controller added to the Ingresses, open both environments by name over HTTPS, look at the certificates in the console, compare dev and prod once more, and delete the `LoadBalancer` Services.

## Before you start

Wait until both certificates are `Active`:

```bash
kubectl get managedcertificates -n dev
kubectl get managedcertificates -n prod
```

```text
NAME     AGE   STATUS
dev-mc   35m   Active
NAME      AGE   STATUS
prod-mc   35m   Active
```

Still `Provisioning`? Wait, and check again every few minutes; up to an hour is normal, as the last chapter said. A `Failed...` status has its own row in [that chapter's table](managed-tls-certificates.md#if-it-doesnt-become-active).

Set your domain once, for the commands below:

```bash
DOMAIN=example.com    # your domain
```

Commands run from the repository's root.

## 1. The certificates

```bash
kubectl describe managedcertificate prod-mc -n prod
```

```text
...
Status:
  Certificate Name:    mcrt-7c2d5e90-...
  Certificate Status:  Active
  Domain Status:
    Domain:     example.com
    Status:     Active
    Domain:     www.example.com
    Status:     Active
  Expire Time:  2027-03-05T08:41:17.000-08:00
...
```

`Active`, the certificate and each name on it. **Expire Time** is about three months away: Google-managed certificates are short-lived, and Google renews them before they expire, without anything from you. That's the point of letting Google manage them.

`Active` doesn't always mean ready the same second. The certificate still has to reach the load balancer's edge, and for a few minutes, a request over HTTPS may fail with a handshake error, in the browser or in `curl`. If it does, wait a few minutes, and try again.

## 2. What the controller added to the Ingress

```bash
kubectl describe ingress prod-ingress -n prod
```

```text
Name:             prod-ingress
Labels:           app=color-api
                  project=proj-gke
Namespace:        prod
Address:          203.0.113.201
Ingress Class:    <none>
Default backend:  <default>
Rules:
  Host             Path  Backends
  ----             ----  --------
  example.com
                   /*    color-svc-np:80 (10.52.1.12:8080,10.52.2.9:8080,10.52.3.4:8080)
  www.example.com
                   /*    color-svc-np:80 (10.52.1.12:8080,10.52.2.9:8080,10.52.3.4:8080)
Annotations:      ingress.gcp.kubernetes.io/pre-shared-cert: mcrt-7c2d5e90-...
                  ingress.kubernetes.io/backends: {"k8s1-...-prod-color-svc-np-80-...":"HEALTHY"}
                  ingress.kubernetes.io/forwarding-rule: k8s2-fr-...
                  ingress.kubernetes.io/https-forwarding-rule: k8s2-fs-...
                  ingress.kubernetes.io/https-target-proxy: k8s2-ts-...
                  ingress.kubernetes.io/ssl-cert: mcrt-7c2d5e90-...
                  ingress.kubernetes.io/target-proxy: k8s2-tp-...
                  ingress.kubernetes.io/url-map: k8s2-um-...
                  kubernetes.io/ingress.class: gce
                  kubernetes.io/ingress.global-static-ip-name: color-api-prod-ip
                  networking.gke.io/managed-certificates: prod-mc
Events:
  Type    Reason  Age                From                     Message
  ----    ------  ----               ----                     -------
  Normal  Sync    5m (x8 over 35m)   loadbalancer-controller  Scheduled for sync
```

The exact names are generated, and differ. What to read:

- **`Address`**: prod's static address.
- **`Backends`**: the three color-api Pods' addresses, on `8080`. The Ingress reaches the Pods through `color-svc-np`.
- **The annotations you didn't write**: the controller records each Google Cloud resource it created for this Ingress, one per line. A **forwarding rule** for `http`, another for `https`, a **target proxy** behind each, the **URL map** built from the rules, the **certificate**, and the **backends**, with their health. `HEALTHY` is what you want there. Together, they are the load balancer: the console shows it as one, but it's these parts.
- **`Events`**: `Sync`, repeated. The controller keeps checking that Google Cloud matches the Ingress. No `Warning` lines means nothing failed.

## 3. Open it by name, over HTTPS

In a browser, open `https://dev.<YOUR_DOMAIN>`: color-api's page, from dev, with a padlock, and no warning about the connection. Click the padlock, and the certificate: issued for `dev.<YOUR_DOMAIN>`, by a public certificate authority Google works with, such as Google Trust Services.

From the terminal, the certificate first. `-v` prints the handshake on stderr; `-o /dev/null` drops the response, so only the handshake is left to filter:

```bash
curl -sv -o /dev/null "https://dev.${DOMAIN}/api" 2>&1 | grep -E 'subject:|issuer:|expire date:|verify ok'
```

```text
*  subject: CN=dev.example.com
*  expire date: Mar  5 16:41:17 2027 GMT
*  issuer: C=US; O=Google Trust Services; CN=WR3
*  SSL certificate verify ok.
```

Then the response, as usual:

```bash
curl -s "https://dev.${DOMAIN}/api"; echo
```

```text
{"color":"blue","hostname":"color-api-5f6b9c7d84-m2vtx"}
```

The certificate is for the name, `curl` trusts it, as a browser does, and color-api answers. The exact lines depend on your `curl` and on which authority issued the certificate; `verify ok`, or no error at all without `-v`, is what matters. A handshake error here, right after `Active`, is the propagation from section 1: wait.

Prod, on both of its names:

```bash
curl -s "https://${DOMAIN}/api?format=text"
curl -s "https://www.${DOMAIN}/api?format=text"
```

```text
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-n9qwd
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-4hjxp
```

Both names, prod's Pods, through one load balancer and one certificate with two names on it.

### And plain `http`?

```bash
curl -s "http://dev.${DOMAIN}/api"; echo
```

```text
{"color":"blue","hostname":"color-api-5f6b9c7d84-q7lzn"}
```

It still answers: the Ingress has a forwarding rule for `http` too, as section 2 showed. A browser that types the bare name may land there, unencrypted. GKE can redirect `http` to `https` with a **FrontendConfig**, a GKE object attached to the Ingress with an annotation, with `redirectToHttps` enabled; GKE's [Ingress configuration guide](https://cloud.google.com/kubernetes-engine/docs/how-to/ingress-configuration) describes it. This project leaves `http` as it is.

## 4. The certificates in the console

The console shows the certificates too, though not where the name suggests. Search for *Certificate Manager*, and open the **Classic Certificates** tab: GKE's managed certificates are classic Compute Engine SSL certificates, not Certificate Manager ones. Two are listed, with generated names starting with `mcrt-`, the names in each ManagedCertificate's `Certificate Name`. Each is **Active**, with its domains, its expiry, and the certificate chain.

**Network Services** → **Load balancing** lists the Ingresses' load balancers next to the `LoadBalancer` Services' ones, with generated names starting with `k8s2-um-`, the URL maps from section 2.

## 5. Dev and prod, by name

[Deploying the Prod Overlay](prod-overlay-dev-image.md#two-environments-really-apart) compared the environments over bare IPs. By name, over HTTPS:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "https://dev.${DOMAIN}/metrics"
curl -s -o /dev/null -w '%{http_code}\n' "https://${DOMAIN}/metrics"
```

```text
200
404
```

Dev runs `2.1.0-dev`, with `/metrics`; prod runs `2.0.0`, without, on purpose. And the data:

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"value": "green"}' \
  "https://dev.${DOMAIN}/api/color/primary"; echo
curl -s "https://dev.${DOMAIN}/api?format=text&colorKey=primary"
curl -s "https://${DOMAIN}/api?format=text&colorKey=primary"
```

```text
{"key":"primary","value":"green"}
COLOR: green, HOSTNAME: color-api-5f6b9c7d84-m2vtx
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-zt2kc
```

`primary` may already be stored in dev from earlier chapters; storing it again only replaces it. Dev's color-api finds `green`. Prod's database has no `primary`, so prod's color-api falls back to its default, `blue`. Open `https://dev.<YOUR_DOMAIN>/?colorKey=primary` in the browser, and the page is green; on the bare domain, blue.

## 6. Retire the `LoadBalancer` Services

Each environment still has its `LoadBalancer` Service from [Creating a LoadBalancer Service for External Access](loadbalancer-service.md), with its own load balancer, its own ephemeral address, and its own bill. The Ingresses do their job better, by name and over HTTPS, so the Services go.

First, the base: [`_base/kustomization.yaml`](../../manifests/gke-project/color-api/_base/kustomization.yaml) no longer lists `color-svc.yaml`:

```yaml
resources:
  - color-api.yaml
  - color-svc-np.yaml
  - network-policies/allow-external.yaml
```

The file itself stays, with a comment at the top saying it's no longer listed: the earlier chapters show it, and it brings the direct address back if you ever need it.

Then the cluster. `kubectl apply` adds and updates what a build contains; it doesn't delete what a build no longer contains. So delete the Services by name:

```bash
kubectl delete service color-svc -n dev --ignore-not-found
kubectl delete service color-svc -n prod --ignore-not-found
```

```text
service "color-svc" deleted
service "color-svc" deleted
```

`--ignore-not-found`, because you may have deleted them already, to save money, as earlier chapters suggested; then the command prints nothing, and that's fine. Each deletion takes a little while: `kubectl delete` waits until Google Cloud has removed the Service's load balancer. Then check that the sites don't depend on them:

```bash
kubectl get services -n dev
curl -s "https://dev.${DOMAIN}/api"; echo
curl -s "https://${DOMAIN}/api"; echo
```

```text
NAME           TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)        AGE
color-svc-np   NodePort    34.118.236.85   <none>        80:32417/TCP   2d
mongodb-svc    ClusterIP   None            <none>        27017/TCP      9d
{"color":"blue","hostname":"color-api-5f6b9c7d84-q7lzn"}
{"color":"blue","hostname":"color-api-6d8f7b9c55-4hjxp"}
```

No `EXTERNAL-IP` left on any Service, and both sites answer: the Ingresses are now the only way in. The old bare-IP addresses are released, and stop answering.

The `allow-external` NetworkPolicy stays as it is: the Ingresses' load balancers, and their health checks, reach the Pods on `8080` through it.

### Still open to everyone

The Ingresses are as public as the Services were: anyone can store and delete colors, over HTTPS now. `loadBalancerSourceRanges` was a `LoadBalancer` Service's field, and doesn't apply to an Ingress. Limiting who reaches an Ingress's load balancer is the job of **Google Cloud Armor**, a security policy attached through a GKE `BackendConfig`, beyond this course. For a lab, the habits from [the LoadBalancer chapter](loadbalancer-service.md#habits-either-way) still hold: store nothing that matters, and delete what you're not using, as [Project Cleanup](project-cleanup.md) will.

## Costs

The two regional load balancers are gone with the Services. What's left for traffic is the two Ingresses' load balancers, with their four global forwarding rules, about 0.025 US dollars an hour together, as [the last chapter's costs](managed-tls-certificates.md#costs) worked out, plus the two MongoDBs, the color-api Pods, the disks, the domain, and its DNS zone. [Project Cleanup](project-cleanup.md) removes all of it.

## Best practices

- **Wait for `Active`, then a few minutes more**, before calling a certificate broken.
- **Read the Ingress's annotations and events**: they list what was created in Google Cloud, and whether the backends are healthy.
- **Check the certificate, not just the page**: `curl -v` shows the name it's for, who issued it, and when it expires.
- **Find GKE's managed certificates under Classic Certificates** in the console.
- **Retire the old way in once the new one is tested**, and delete it explicitly: `kubectl apply` doesn't remove what you stopped listing.
- **Redirect `http` to `https`** on a real site, with a FrontendConfig.

---

[← Creating Managed TLS Certificates](managed-tls-certificates.md) · [↑ Contents](../../README.md) · [Project Cleanup →](project-cleanup.md)
