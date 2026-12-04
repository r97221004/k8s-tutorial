# Creating a LoadBalancer Service for External Access

> Expose color-api with a LoadBalancer Service.

---

color-api runs in `dev`, connected to MongoDB, but nothing outside the cluster can reach it. [Deploying an Nginx-based Website](nginx-website.md) already did this for nginx: a Service of type `LoadBalancer`, and GKE creates a Google Cloud load balancer, with a public IP. This chapter does the same for color-api, through the base. In this chapter, you'll add the Service, apply dev again, find the load balancer in the console, and store and read a color over the internet.

## Before you start

You need dev's color-api from [Deploying the Color API Application](deploying-color-api.md), both Pods ready:

```bash
kubectl get pods -n dev -l app=color-api
```

```text
NAME                         READY   STATUS    RESTARTS   AGE
color-api-7c9d8b6f5-2xkqm    1/1     Running   0          20m
color-api-7c9d8b6f5-h8w4r    1/1     Running   0          20m
```

Commands run from the repository's root, on your laptop.

## 1. The Service

[`_base/color-svc.yaml`](../../manifests/gke-project/color-api/_base/color-svc.yaml):

```yaml
apiVersion: v1
kind: Service
metadata:
  name: color-svc
  labels:
    app: color-api
spec:
  type: LoadBalancer        # GKE creates a Google Cloud load balancer, with a public IP
  selector:
    app: color-api
  ports:
    - port: 80              # the load balancer's port, and the Service's
      targetPort: 8080      # color-api listens on 8080
```

Part 12's [`color-svc.yaml`](../../manifests/project/color-svc.yaml), with one change: `type: LoadBalancer` instead of `NodePort`, and so no `nodePort: 30007`. On `node-1`, a NodePort and a firewall rule were the way in, as [NodePort Services](../services/nodeport-services.md) showed. On GKE, the load balancer is, as nginx's [section 2](nginx-website.md#clusterip-nodeport-or-loadbalancer) explained.

- **`selector: app: color-api`** matches the Deployment's Pods. The base's `labels` don't add to it, because they're not `includeSelectors`, as in [the last chapter](deploying-color-api.md#4-the-kustomizations).
- **`port: 80`**, so the URL needs no port, and **`targetPort: 8080`**, where color-api listens. The two differ: `80` is what the outside sees, `8080` what the container opened.

## 2. Add it to the base

In [`_base/kustomization.yaml`](../../manifests/gke-project/color-api/_base/kustomization.yaml):

```yaml
resources:
  - color-api.yaml
  - color-svc.yaml
```

Build dev, and check the Service's selector, before anything reaches the cluster:

```bash
kubectl kustomize manifests/gke-project/color-api/dev | sed -n '/^kind: Service/,/^---/p'
```

```yaml
kind: Service
metadata:
  labels:
    app: color-api
    project: proj-gke
  name: color-svc
  namespace: dev
spec:
  ports:
  - port: 80
    targetPort: 8080
  selector:
    app: color-api
  type: LoadBalancer
---
```

Both labels on the Service, in `dev`, and only `app: color-api` in the selector.

## 3. Apply dev

```bash
kubectl apply -k manifests/gke-project/color-api/dev
```

```text
service/color-svc created
deployment.apps/color-api unchanged
```

The Deployment hasn't changed, so `apply` leaves it, and its Pods, alone. Only the Service is new. Watch it get an address:

```bash
kubectl get service color-svc -n dev --watch
```

```text
NAME        TYPE           CLUSTER-IP       EXTERNAL-IP     PORT(S)        AGE
color-svc   LoadBalancer   34.118.229.140   <pending>       80:31452/TCP   5s
color-svc   LoadBalancer   34.118.229.140   203.0.113.47    80:31452/TCP   55s
```

`<pending>` while Google Cloud sets up the load balancer, about a minute, then a public IP. Stop watching with **Ctrl+C**. Yours will differ; the commands below use a variable, so set it once:

```bash
EXTERNAL_IP=$(kubectl get service color-svc -n dev -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
echo "$EXTERNAL_IP"
```

If it prints an empty line, the address isn't there yet: wait, and run both lines again. With an empty variable, the `curl` commands below would ask for `http:///api`, and fail with an unhelpful error.

## 4. The load balancer in the console

While you wait, or after, look at it from Google Cloud's side. In the console, open **Network Services** → **Load balancing**. There's a load balancer, with a generated name, not `color-svc`; open it, and its frontend has the external IP and port `80`. Its backend points into the cluster; how that's shown depends on the cluster's setup, so don't expect a list of nodes.

If nginx from [Deploying an Nginx-based Website](nginx-website.md#clean-up) is still running, there are two: one per `LoadBalancer` Service, each with its own IP, and each billed, as that chapter's [section 6](nginx-website.md#6-what-gke-created-in-google-cloud) said. To tell them apart, match the IP with the one `kubectl get service` shows.

## 5. Try it

Open `http://<EXTERNAL-IP>` in a browser: color-api's page, with its default color, from the internet. Over `http`, not `https`: there's no certificate yet, and the browser says the connection is not secure. Later chapters add a domain, and TLS.

From the terminal, the API:

```bash
curl -s "http://$EXTERNAL_IP/api"; echo
```

```text
{"color":"blue","hostname":"color-api-7c9d8b6f5-2xkqm"}
```

Now store a color, as in [Deploying the New Color API Version](../project/deploying-color-api-v2.md#5-store-some-colors), but over the internet:

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"value": "green"}' \
  "http://$EXTERNAL_IP/api/color/primary"; echo
```

```text
{"key":"primary","value":"green"}
```

And read it back, from whichever Pod answers:

```bash
for i in 1 2 3 4; do
  curl -s "http://$EXTERNAL_IP/api?format=text&colorKey=primary"
done
```

```text
COLOR: green, HOSTNAME: color-api-7c9d8b6f5-h8w4r
COLOR: green, HOSTNAME: color-api-7c9d8b6f5-2xkqm
COLOR: green, HOSTNAME: color-api-7c9d8b6f5-2xkqm
COLOR: green, HOSTNAME: color-api-7c9d8b6f5-h8w4r
```

`green`, from both Pods: they share the one database, in `dev`. Open `http://<EXTERNAL-IP>/?colorKey=primary` in the browser, and the page is green.

That's the whole chain, on GKE: a load balancer, the Service, color-api's Pods, the headless Service, and MongoDB, with its data on a Persistent Disk. Almost all of it is Part 12's manifests, with what the cloud changes: the resources, the storage class, the database's address, and the Service's type.

## 6. Open to everyone

The IP is public, and so are color-api's routes. As [Routes for Business Logic](../project/color-api-v2-routes.md#4-the-routes) warned, color-api has no login: anyone who finds the address can store, replace, and delete colors, as you just did. On `node-1`, the firewall rule let only your laptop in. As written here, nothing does: GKE's firewall rule for the load balancer allows `0.0.0.0/0`, everyone. Addresses in Google Cloud's ranges get scanned constantly, so expect strangers' requests in the logs before long.

### Only your address: `loadBalancerSourceRanges`

A Service can say who may reach its load balancer, with `loadBalancerSourceRanges`, and GKE writes that into the firewall rule instead of `0.0.0.0/0`. It's the same idea as [NodePort Services](../services/nodeport-services.md#4-open-the-firewall-for-your-laptop-only)' rule for your laptop only. Find your public address:

```bash
curl -4 -s https://ifconfig.me; echo
```

`-4` for the IPv4 address, as in that chapter: the load balancer's address is IPv4, so a rule for your IPv6 address would let nothing in.

And add it to the Service's `spec`, as a `/32`, one address:

```yaml
spec:
  type: LoadBalancer
  loadBalancerSourceRanges:
    - 198.51.100.23/32        # your public IP, from the command above
```

This chapter leaves it out of the base: everyone's address is different, and a home address changes now and then, which locks you out until you update it. If you add it to your copy, `kubectl apply -k` again, and requests from anywhere else time out. Later chapters set the Service up differently, so treat this as a change for your own use, as with the image.

### Habits, either way

For a lab, with colors, an open address is acceptable, for as long as you're using it. Two habits keep it that way:

- **Delete the Service when you stop.** That removes the load balancer, its IP, and its cost, as below. The Deployment can stay.
- **Store nothing that matters** in this database.

Later chapters of this part change how traffic reaches color-api, with NetworkPolicies, an Ingress, and TLS. None of that adds a login: who may write is the app's job, as that chapter said.

## Clean up

To stop paying for the load balancer, and close the door, delete only the Service:

```bash
kubectl delete service color-svc -n dev
```

The next `kubectl apply -k` of dev brings it back, with a new IP: an ephemeral address belongs to the Service, as [Deploying an Nginx-based Website](nginx-website.md#5-open-it-from-the-internet) said.

And nginx, if it's still running from that chapter, has a load balancer of its own, billed the same way. Its clean-up section removes it.

## Best practices

- **Expose an app with a `LoadBalancer` Service on GKE**, with `port: 80` outside and the container's port as `targetPort`.
- **Build before applying**, and check that the Service's selector is what you wrote.
- **Read the external IP with `jsonpath`** into a variable, rather than copying it by hand.
- **Find the load balancer in the console** by its IP: its name is generated.
- **Treat a public IP as open to the whole internet.** Limit it with `loadBalancerSourceRanges` where you can, and without a login, delete the Service when you're done.

---

[← Deploying the Color API Application](deploying-color-api.md) · [↑ Contents](../../README.md) · [Color API v2.1.0-dev: Exposing Prometheus Metrics →](color-api-v2-1-metrics.md)
