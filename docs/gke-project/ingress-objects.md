# Creating Ingress Objects

> Route web traffic to color-api with Ingress.

---

The names point at the static addresses from [Allocating Static IPs for Ingress](static-ips.md), and nothing answers there yet. What goes behind each one is an **Ingress**: on GKE, an Ingress becomes a Google Cloud external Application Load Balancer, on the address you name, routing requests by host name to a Service. This chapter writes one per environment, and the Service they route to. In this chapter, you'll add a NodePort Service to color-api's base, write dev's and prod's Ingresses, see what's different about GKE's Ingress controller, and deploy the Service, leaving the Ingresses for the next chapter, with their certificates.

## Before you start

You need the static addresses and DNS records from the last chapter:

```bash
gcloud compute addresses list --global
```

```text
NAME               ADDRESS/RANGE   TYPE      PURPOSE  NETWORK  REGION  SUBNET  STATUS
color-api-dev-ip   203.0.113.200   EXTERNAL                                    RESERVED
color-api-prod-ip  203.0.113.201   EXTERNAL                                    RESERVED
```

And both environments' color-api running. [Ingress](../networking/ingress.md) introduced Ingresses on `node-1`, with ingress-nginx; this chapter assumes it. Commands run from the repository's root.

### The addresses you already have

The console's **VPC network** → **IP addresses** page lists more than the two you reserved. The `LoadBalancer` Services' addresses are there too, as *Ephemeral*, regional, in `asia-east1`:

```bash
kubectl get service color-svc -n dev
kubectl get service color-svc -n prod
```

Their `EXTERNAL-IP`s match two of the page's entries. Those come and go with the Services. The two static ones are what the Ingresses will use.

## 1. GKE's Ingress controller

An Ingress is only rules; a **controller** makes them work, as [Ingress](../networking/ingress.md#ingress-needs-a-controller) explained. On `node-1`, that was ingress-nginx, which you installed, running as Pods in the cluster, and receiving the traffic itself.

GKE comes with its own, the **GKE Ingress controller**, already running, outside your nodes. It doesn't receive traffic. It reads each Ingress and creates Google Cloud resources from it: an external **Application Load Balancer**, with a forwarding rule on the Ingress's address, a URL map from its rules, a backend for each Service, and health checks. The load balancer runs at Google's edge, global, and sends requests straight to the cluster.

Two consequences shape the manifests below:

- **What it routes to must be reachable from outside the cluster.** The load balancer never uses a Service's cluster IP, which only works inside the cluster. It needs endpoints it can reach from Google's network: a port on every node, or the Pods' own addresses, as section 2 explains.
- **It's configured partly with annotations**, GKE's own, rather than only with the Ingress's fields.

## 2. A NodePort Service for the Ingresses

[`_base/color-svc-np.yaml`](../../manifests/gke-project/color-api/_base/color-svc-np.yaml), next to `color-svc.yaml`, in the base, since both environments need it:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: color-svc-np
  labels:
    app: color-api
spec:
  type: NodePort            # the backend for the Ingresses: works with GKE Ingress, with or without NEGs
  selector:
    app: color-api
  ports:
    - port: 80              # the port the Ingress names
      targetPort: 8080      # color-api listens on 8080
```

`color-svc.yaml`, with two changes: `type: NodePort` instead of `LoadBalancer`, and the name, `color-svc-np`. Same Pods, same ports.

Why a NodePort? GKE's Ingress controller has two ways to send traffic to Pods:

- **Instance groups**: the load balancer sends to every node's NodePort, and kube-proxy forwards to a Pod, maybe on another node. That needs a NodePort Service.
- **Container-native load balancing**, with **network endpoint groups (NEGs)**: the load balancer sends straight to the Pods' own IP addresses, one hop less. GKE turns it on by default when the cluster is VPC-native, which every Autopilot cluster is, and meets a few more conditions: no Shared VPC, no *GKE Network Policy*, the older Calico-based add-on, not the Dataplane V2 enforcement the NetworkPolicies use here, and the HTTP load balancing add-on enabled, which is the default. It then marks Services with an annotation for it, `cloud.google.com/neg: '{"ingress": true}'`, as [GKE's Ingress overview](https://cloud.google.com/kubernetes-engine/docs/concepts/ingress#container-native-load-balancing) describes. With NEGs, a ClusterIP Service would do.

A NodePort Service works with both, which is why it's the usual choice in examples, and the one this project uses. On this cluster, the load balancer will most likely use NEGs anyway; section 5 shows how to check.

Add it to [`_base/kustomization.yaml`](../../manifests/gke-project/color-api/_base/kustomization.yaml):

```yaml
resources:
  - color-api.yaml
  - color-svc.yaml
  - color-svc-np.yaml
  - network-policies/allow-external.yaml
```

The `LoadBalancer` Service stays for now: until the Ingresses work, it's how you reach color-api.

## 3. Dev's Ingress

Unlike the Service, an Ingress is specific to its environment: its host name and its address differ. So it goes in the overlay, not the base. [`dev/ingress.yaml`](../../manifests/gke-project/color-api/dev/ingress.yaml):

```yaml
# Dev's Ingress: GKE creates an external Application Load Balancer for it, on dev's static IP.
# Not listed in kustomization.yaml yet: the next chapter adds it, with its certificate.
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: dev-ingress
  annotations:
    kubernetes.io/ingress.global-static-ip-name: color-api-dev-ip   # the address reserved for dev
    kubernetes.io/ingress.class: "gce"                               # GKE's external load balancer; deprecated, but GKE still reads it
spec:
  rules:
    - host: dev.<YOUR_DOMAIN>
      http:
        paths:
          - path: /*                          # every path
            pathType: ImplementationSpecific   # /* means "everything" in GKE's own matching
            backend:
              service:
                name: color-svc-np
                port:
                  number: 80
```

### The annotations

- **`kubernetes.io/ingress.global-static-ip-name`**: the name of the global address to use, `color-api-dev-ip`, as reserved. Without it, the load balancer gets an ephemeral address of its own, and the DNS record would point at nothing.
- **`kubernetes.io/ingress.class: "gce"`**: which controller handles this Ingress. `gce` is GKE's external Application Load Balancer. On `node-1`, the same job was done by `spec.ingressClassName: nginx`.

That second one is deprecated in Kubernetes, in favor of `ingressClassName`, and applying the Ingress prints a warning saying so. GKE's [Ingress overview](https://cloud.google.com/kubernetes-engine/docs/concepts/ingress#deprecated_annotation) says to ignore it: the GKE Ingress controller still relies on the annotation, and only on it. Strictly, an Ingress with neither the annotation nor `ingressClassName` also gets the external load balancer, by default; writing `gce` makes the choice explicit, and keeps it from depending on what else gets installed in the cluster.

### The rule

- **`host: dev.<YOUR_DOMAIN>`**: requests for this name. Put your domain in place of `<YOUR_DOMAIN>`, as with your Docker Hub username, before the next chapter applies it.
- **`path: /*`** with **`pathType: ImplementationSpecific`**: every path. On `node-1`, [Ingress](../networking/ingress.md#pathtype-reference) used `path: /` with `Prefix` for that. GKE's controller has its own path syntax, where `/*` means "anything", and its examples write it this way, with `ImplementationSpecific`, the type that hands the path to the controller to interpret.
- **`backend`**: `color-svc-np`, on its port `80`, by number. The Service's port, not the container's: the Service maps it to `8080`.

The load balancer checks the Pods' health on its own, apart from Kubernetes' probes. When the Ingress is created while its Pods already exist, GKE builds that health check from their readiness probe, `GET /ready` on `8080` here, as [GKE's Ingress overview](https://cloud.google.com/kubernetes-engine/docs/concepts/ingress) notes among its limitations. Until the load balancer has seen the Pods pass it, it doesn't send them requests; the next chapter sees that at work.

The `allow-external` NetworkPolicy from [Allowing External Traffic into Color API Pods](allowing-external-traffic.md) already lets this traffic in: it allows any source on `8080`, the load balancer's requests and health checks included. No new policy needed.

## 4. Prod's Ingress

[`prod/ingress.yaml`](../../manifests/gke-project/color-api/prod/ingress.yaml), dev's with prod's address, and two hosts:

```yaml
# Prod's Ingress: GKE creates an external Application Load Balancer for it, on prod's static IP.
# Not listed in kustomization.yaml yet: the next chapter adds it, with its certificate.
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: prod-ingress
  annotations:
    kubernetes.io/ingress.global-static-ip-name: color-api-prod-ip  # the address reserved for prod
    kubernetes.io/ingress.class: "gce"                               # GKE's external load balancer; deprecated, but GKE still reads it
spec:
  rules:
    - host: <YOUR_DOMAIN>                     # the bare domain...
      http:
        paths:
          - path: /*
            pathType: ImplementationSpecific
            backend:
              service:
                name: color-svc-np
                port:
                  number: 80
    - host: www.<YOUR_DOMAIN>                 # ...and www, to the same Service
      http:
        paths:
          - path: /*
            pathType: ImplementationSpecific
            backend:
              service:
                name: color-svc-np
                port:
                  number: 80
```

These are the files as this chapter leaves them; [the next chapter](managed-tls-certificates.md) attaches a certificate to each, and drops the *not listed* comment.

Two rules, one per name the last chapter pointed at prod's address: the bare domain, and `www`. Both send everything to the same Service. A rule matches one host, so two names take two rules; the routing behind them is the same.

Both files sit in their overlay folders, but neither kustomization lists them yet: they need a certificate to be complete, which is [the next chapter](managed-tls-certificates.md). Build dev, and they're not in it:

```bash
kubectl kustomize manifests/gke-project/color-api/dev | grep '^kind:'
```

```text
kind: Service
kind: Service
kind: Deployment
kind: NetworkPolicy
```

Two Services, the Deployment, the policy. No Ingress.

## 5. Deploy the Service

```bash
kubectl apply -k manifests/gke-project/color-api/dev
kubectl apply -k manifests/gke-project/color-api/prod
```

```text
service/color-svc unchanged
service/color-svc-np created
deployment.apps/color-api unchanged
networkpolicy.networking.k8s.io/allow-external unchanged
service/color-svc unchanged
service/color-svc-np created
deployment.apps/color-api unchanged
networkpolicy.networking.k8s.io/allow-external unchanged
```

Only the new Service, in each. List dev's:

```bash
kubectl get services -n dev
```

```text
NAME           TYPE           CLUSTER-IP       EXTERNAL-IP    PORT(S)        AGE
color-svc      LoadBalancer   34.118.229.140   203.0.113.47   80:31452/TCP   5d
color-svc-np   NodePort       34.118.236.85    <none>         80:32417/TCP   15s
mongodb-svc    ClusterIP      None             <none>         27017/TCP      7d
```

`color-svc-np`: a NodePort, `32417` here, chosen by Kubernetes, and no external IP; nothing outside the cluster reaches it by itself. It waits for the Ingress. Prod's, the same.

And whether GKE marked it for NEGs:

```bash
kubectl get service color-svc-np -n dev \
  -o jsonpath='{.metadata.annotations.cloud\.google\.com/neg}'; echo
```

```text
{"ingress":true}
```

If it prints that, the Ingress will send traffic straight to the Pods; if it prints an empty line, it'll go through the nodes' NodePort. The manifests work either way.

## Costs

A NodePort Service costs nothing: it's rules on the nodes, no Google Cloud resource. The Ingresses, once applied in the next chapter, each create a load balancer, billed like the `LoadBalancer` Services' ones; the static addresses stop costing extra once the Ingresses use them, as [the last chapter](static-ips.md#costs) explained.

## Best practices

- **Put what every environment needs in the base**, like the Ingress's Service, and what's specific, like the Ingress itself, in each overlay.
- **Give GKE's Ingress a NodePort Service** as its backend: it works with or without container-native load balancing.
- **Name the static address with `kubernetes.io/ingress.global-static-ip-name`**, so the DNS records stay right.
- **Write `kubernetes.io/ingress.class: "gce"`**, and ignore the deprecation warning: GKE still uses the annotation.
- **Use `/*` with `ImplementationSpecific`** for "every path" on GKE, as its documentation does.
- **Keep the `LoadBalancer` Service until the Ingress works**, so there's always a way in.

---

[← Allocating Static IPs for Ingress](static-ips.md) · [↑ Contents](../../README.md) · [Creating Managed TLS Certificates →](managed-tls-certificates.md)
