# Deploying an Nginx-based Website

> Deploy a first app to GKE.

---

`kubectl` reaches the cluster. Before the real app, deploy something simple: nginx, a Deployment and a Service, like the ones in [Part 5](../replicasets-deployments/creating-deployments.md) and [Part 6](../services/what-are-services.md). The manifests are almost nothing new. What's new is what GKE does with them. Autopilot reads the Pod's resource requests, adjusts them, and bills them. And a `LoadBalancer` Service, which stayed `<pending>` on `node-1`, gets a real load balancer, with a public IP address. In this chapter, you'll deploy nginx, see what Autopilot changed, and open the site from the internet.

## Before you start

You need `kubectl` pointed at `demo-cluster`, from [Connecting kubectl and GKE](connecting-kubectl.md). Check, since everything below runs wherever the current context points:

```bash
kubectl config current-context
```

```text
gke_color-api-gke-482910_asia-east1_demo-cluster
```

The manifests have nothing to fill in, so they're applied straight from the repository. Everything runs in `default`.

## 1. The Deployment

[`nginx-deployment.yaml`](../../manifests/gke-project/nginx-deployment.yaml):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx
  labels:
    app: nginx
spec:
  replicas: 1
  selector:
    matchLabels:
      app: nginx
  template:
    metadata:
      labels:
        app: nginx
    spec:
      containers:
        - name: nginx
          image: nginx:1.27.0
          resources:
            requests:             # what Autopilot bills, and reserves on a node
              memory: "128Mi"
              cpu: "200m"
            limits:               # the most the container may use
              memory: "256Mi"
              cpu: "500m"
          ports:
            - containerPort: 80
```

The only part that needs attention is `resources`. Requests and limits work as in [Setting Requests and Limits](../resources-probes/requests-limits.md). The difference on Autopilot is the bill: [Creating a GKE Cluster](creating-gke-cluster.md#1-autopilot-or-standard) said you pay for what your Pods request, not for nodes. So `200m` CPU and `128Mi` of memory are roughly what this Pod costs while it runs. Roughly, because Autopilot may change them, as section 4 shows. On `node-1`, a missing request only made scheduling less accurate. Here, it also changes what you pay.

## 2. The Service

[`nginx-svc.yaml`](../../manifests/gke-project/nginx-svc.yaml):

```yaml
apiVersion: v1
kind: Service
metadata:
  name: nginx
  labels:
    app: nginx
spec:
  selector:
    app: nginx
  type: LoadBalancer        # a Google Cloud load balancer, with a public IP
  ports:
    - port: 80
      targetPort: 80
```

`type: LoadBalancer` asks the cluster for a load balancer outside it, with an address of its own. On `node-1`, nothing could provide one, so the Service's `EXTERNAL-IP` stayed `<pending>`, as [What Are Services](../services/what-are-services.md) showed. GKE is wired into Google Cloud, so here it creates one.

### ClusterIP, NodePort, or LoadBalancer?

If you know the three types well, skip ahead to [Deploy it](#3-deploy-it).

Without the `type` line, this would be a ClusterIP Service, the default. With `type: NodePort`, it would be the kind [NodePort Services](../services/nodeport-services.md) used on `node-1`. The three differ in who can reach the Pods, and how:

```mermaid
---
config:
  look: handDrawn
  theme: default
  themeVariables:
    fontFamily: '"Comic Sans MS", "Comic Sans", "Segoe Print", "Bradley Hand", cursive'
    lineColor: '#94A3B8'
    edgeLabelBackground: '#475569'
  themeCSS: |
    .edgeLabel, .edgeLabel p, .edgeLabel span { color: #FFFFFF !important; }
  flowchart:
    wrappingWidth: 400
---
flowchart TB
    subgraph cip["ClusterIP"]
        direction TB
        cuser["👥 Internet"]
        subgraph ccluster["GKE cluster"]
            direction TB
            cclient["📦 Another Pod"]
            csvc["🔀 Service<br/>ClusterIP"]
            cpod["📦 nginx Pod"]
            cclient --> csvc --> cpod
        end
        cuser -.-x|no way in| csvc
    end
    subgraph np["NodePort"]
        direction TB
        nuser["👥 Internet"]
        subgraph ncluster["GKE cluster"]
            direction TB
            nclient["📦 Another Pod"]
            nnode["🖥️ A node<br/>node IP : node port"]
            nsvc["🔀 Service<br/>ClusterIP too"]
            npod["📦 nginx Pod"]
            nclient --> nsvc --> npod
            nnode --> nsvc
        end
        nuser -->|"must know<br/>a node's IP"| nnode
    end
    subgraph lb["LoadBalancer"]
        direction TB
        luser["👥 Internet"]
        glb["⚖️ Google Cloud load balancer<br/>external IP, port 80"]
        subgraph lcluster["GKE cluster"]
            direction TB
            lclient["📦 Another Pod"]
            lnode["🖥️ A node"]
            lsvc["🔀 Service<br/>ClusterIP too"]
            lpod["📦 nginx Pod"]
            lclient --> lsvc --> lpod
            lnode --> lsvc
        end
        luser --> glb --> lnode
    end
    cip ~~~ np ~~~ lb

    classDef ctrl fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#FFFFFF
    classDef eng fill:#D97706,stroke:#92400E,stroke-width:3px,color:#FFFFFF
    classDef tgt fill:#0F172A,stroke:#16A34A,stroke-width:2px,color:#FFFFFF
    classDef cloud fill:#0F172A,stroke:#DC2626,stroke-width:3px,color:#FFFFFF
    class cuser,nuser,luser,csvc,nsvc,lsvc ctrl
    class cpod,npod,lpod,cclient,nclient,lclient eng
    class nnode,lnode tgt
    class glb cloud

    style cip fill:#0B1120,stroke:#2563EB,color:#F1F5F9,fillStyle:solid
    style np fill:#0B1120,stroke:#2563EB,color:#F1F5F9,fillStyle:solid
    style lb fill:#0B1120,stroke:#2563EB,color:#F1F5F9,fillStyle:solid
    style ccluster fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
    style ncluster fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
    style lcluster fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
    style glb fillStyle:solid
```

Each type builds on the one before it:

- **ClusterIP** is the way in for Pods inside the cluster only. The internet has no way in.
- **NodePort** adds a port, the same on every node, so a client outside can come in through any node's IP. The client has to know a node's IP, and keep up when it changes. On GKE, it does: Autopilot adds and replaces nodes as it sees fit. And the port is closed until you open a firewall rule for it, as on `node-1`.
- **LoadBalancer** adds a load balancer outside the cluster, with an address of its own. Clients only know that one address; the load balancer keeps track of the nodes, passes the traffic to one of them, and the node hands it to the Service, which sends it to the Pod.

So a LoadBalancer Service still gets a NodePort and a ClusterIP, and Pods inside the cluster reach nginx as before.

| | ClusterIP | NodePort | LoadBalancer |
|---|---|---|---|
| **What GKE creates in Google Cloud** | Nothing | Nothing; you open the firewall yourself | A load balancer: a forwarding rule and firewall rules |
| **Costs** | Nothing extra | Nothing extra | The load balancer, by the hour, plus its traffic |
| **Use it for** | Traffic between apps in the cluster, like color-api to MongoDB | Tests, or a cluster without a load balancer, like `node-1` | What the internet should reach directly |

For the real app, the project uses two of them: ClusterIP for MongoDB, which only color-api should reach, and a way in from the internet for color-api.

## 3. Deploy it

```bash
kubectl apply -f manifests/gke-project/nginx-deployment.yaml -f manifests/gke-project/nginx-svc.yaml
kubectl rollout status deployment/nginx --timeout=120s
kubectl get pods -l app=nginx -o wide
```

```text
deployment.apps/nginx created
service/nginx created
Waiting for deployment "nginx" rollout to finish: 0 of 1 updated replicas are available...
deployment "nginx" successfully rolled out
NAME                     READY   STATUS    RESTARTS   AGE   IP           NODE                                                  NOMINATED NODE   READINESS GATES
nginx-7986c5d5f7-th27t   1/1     Running   0          8s    10.73.0.10   gk3-demo-cluster-nap-ek-standard-8-12-ffcb8f88-kkht   <none>           <none>
```

The Pod ran within seconds, on the node Autopilot had already added for GKE's own Pods. That node had room for it. If it hadn't, the Pod would have stayed `Pending` for a minute or two while Autopilot added another node.

## 4. What Autopilot changed

Look at the Pod's resources as they are now, not as you wrote them:

```bash
kubectl get pod -l app=nginx -o jsonpath='{.items[0].spec.containers[0].resources}'; echo
```

```text
{"limits":{"cpu":"500m","ephemeral-storage":"1Gi","memory":"256Mi"},"requests":{"cpu":"200m","ephemeral-storage":"1Gi","memory":"205Mi"}}
```

Two things changed, and `kubectl apply` printed no warning about either:

- **The memory request went up from `128Mi` to `205Mi`.** Autopilot requires a minimum amount of memory for each CPU a Pod requests: about 1 GiB per vCPU. `200m` CPU is a fifth of a vCPU, so the minimum is a fifth of 1 GiB, about `205Mi`. Autopilot raised the request to meet it, and you're billed for `205Mi`.
- **`ephemeral-storage` was added**, `1Gi`, as both request and limit. That's the container's scratch disk space, for logs and temporary files. The manifest didn't ask for any, so Autopilot set its default.

The change was made to the Deployment, before any Pod was created, and the Deployment records it, in an annotation:

```bash
kubectl get deployment nginx \
  -o jsonpath='{.metadata.annotations.autopilot\.gke\.io/resource-adjustment}' | python3 -m json.tool
```

It prints a JSON document with two parts: `input`, the resources as you wrote them, and `output`, the ones above, with `"modified": true`. When a Pod costs more than its manifest suggests, this annotation is the first place to look. To make the two agree, write requests that already meet Autopilot's rules: here, `memory: "205Mi"` or more. The rules can change between versions; [GKE's Autopilot resource requests page](https://cloud.google.com/kubernetes-engine/docs/concepts/autopilot-resource-requests) has the current ones.

The limits stayed as written: `500m` CPU and `256Mi` memory, above the requests. On this version, Autopilot lets a Pod use more than it requests, as on `node-1`, when the node has room.

## 5. Open it from the internet

The load balancer takes a minute or so to set up. Until then, the Service's `EXTERNAL-IP` is `<pending>`, as it was on `node-1`. This time it changes. Watch it:

```bash
kubectl get service nginx --watch
```

```text
NAME    TYPE           CLUSTER-IP      EXTERNAL-IP     PORT(S)        AGE
nginx   LoadBalancer   34.118.230.52   <pending>       80:32239/TCP   4s
nginx   LoadBalancer   34.118.230.52   203.0.113.25    80:32239/TCP   58s
```

Stop watching with **Ctrl+C** once the address appears. Yours will differ; it's a public IP address, reachable from anywhere. Open `http://<EXTERNAL-IP>` in a browser, or:

```bash
curl -s http://203.0.113.25 | grep '<title>'
```

```text
<title>Welcome to nginx!</title>
```

nginx's default page, from a Pod in Google Cloud, over the internet. No firewall rule opened by hand, and no node IP to look up, as [section 2](#clusterip-nodeport-or-loadbalancer) said. If `curl` gets no answer right after the address appears, wait a few seconds and try again.

The external IP is **ephemeral**: it belongs to this Service, and if the Service is deleted and created again, it gets a different one. [Allocating Static IPs for Ingress](static-ips.md) reserves addresses that stay.

Two things about the other two addresses every `LoadBalancer` Service has. The ClusterIP, `34.118.230.52`, looks public, but works only inside the cluster: GKE takes Service addresses from a range of its own. And the NodePort, `32239`, goes unused: GKE's load balancer passes traffic to the nodes on port `80` itself.

## 6. What GKE created in Google Cloud

The load balancer isn't a Kubernetes object. GKE created it in your Google Cloud project, as a forwarding rule, with three firewall rules:

- **A forwarding rule**: the external IP and port, pointing at the nodes. `gcloud compute forwarding-rules list` shows it.
- **A firewall rule that allows** anyone, `0.0.0.0/0`, to reach port `80`.
- **A firewall rule that denies** everything else sent to the load balancer's address, so only the Service's port is open.
- **A firewall rule for health checks**, letting Google's health checkers reach the nodes, to see which ones can take traffic.

You didn't write any of these, and you don't delete them by hand: the Service owns them. Delete the Service, and GKE removes them. Until then, they're billed, by the hour, as [Overview of Project Costs](project-costs.md) said: a forwarding rule costs money whether anyone uses it or not.

The console shows the same: **Workloads** in Kubernetes Engine lists `nginx`, and typing `Services` in the search box, as [Exploring the GKE UI Console](gke-console.md) suggested, finds the Service with its external IP.

## Clean up

Delete both. The Service matters most: it owns the load balancer, and the load balancer is billed by the hour.

```bash
kubectl delete -f manifests/gke-project/nginx-deployment.yaml -f manifests/gke-project/nginx-svc.yaml
```

```text
deployment.apps "nginx" deleted
service "nginx" deleted
```

Check that the load balancer went with it:

```bash
gcloud compute forwarding-rules list
```

```text
Listed 0 items.
```

GKE removes the forwarding rule and the firewall rules within seconds of the Service being deleted. If it's still listed, wait a moment and check again. The node stays: it was there before nginx, for GKE's own Pods, and isn't billed as a VM.

## Best practices

- **Set requests on every container on Autopilot.** They're what you pay for.
- **Write requests that already meet Autopilot's rules**, so the manifest says what you're billed for.
- **Check `autopilot.gke.io/resource-adjustment`** when a Pod's resources aren't what you wrote.
- **Use a `LoadBalancer` Service only for what the internet should reach.** Each one is a public address, open to anyone, and billed by the hour.
- **Delete the Service, not the load balancer.** GKE created the forwarding rule and the firewall rules, and removes them with the Service.
- **Delete what you're done with.** On GKE, a running Pod, and a load balancer, cost money even when nobody uses them.

---

[← Connecting kubectl and GKE](connecting-kubectl.md) · [↑ Contents](../../README.md) · [Exploring Storage Classes in GKE →](storage-classes.md)
