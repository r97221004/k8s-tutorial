# Deploying the Prod Overlay and Customizing the Dev Color API Image

> Deploy the production overlay, and customize the development image.

---

[Customizing Database Deployments](customizing-database-deployments.md) wrote the patches, and deployed prod's MongoDB. color-api's patches are only in files so far: dev still runs `2.0.0`, and prod has no color-api at all. This chapter applies them. In this chapter, you'll switch dev to `2.1.0-dev` and read its metrics over the internet, deploy prod's color-api with three replicas, watch Autopilot make room for them, and compare the two environments side by side.

## Before you start

You need three things from the last chapters:

- **Prod's MongoDB**, running, from [Customizing Database Deployments](customizing-database-deployments.md#6-deploy-prods-mongodb):

  ```bash
  kubectl get pods -n prod -l app=mongodb
  ```

  ```text
  NAME           READY   STATUS    RESTARTS   AGE
  mongodb-ss-0   1/1     Running   0          30m
  ```

- **The `2.1.0-dev` image** on Docker Hub, as [Color API v2.1.0-dev](color-api-v2-1-metrics.md#5-version-and-push) pushed it.
- **Your Docker Hub username** in the base and in dev's patch, as the last chapter's [section 3](customizing-database-deployments.md#3-prod-more-replicas) checked with a build. If either build's `image:` lines still say `<YOUR_DOCKERHUB_USER>`, the Pods would fail with `InvalidImageName`.

Commands run from the repository's root, on your laptop.

## 1. Dev: switch to `2.1.0-dev`

Apply dev, as before:

```bash
kubectl apply -k manifests/gke-project/color-api/dev
```

```text
service/color-svc unchanged
deployment.apps/color-api configured
```

The Service is as it was. The Deployment is `configured`: its Pod template has a new image, and a changed template means a **rolling update**, as [Understanding Rollouts](../replicasets-deployments/understanding-rollouts.md) showed on `node-1`. If you deleted the Service at the end of [the LoadBalancer chapter](loadbalancer-service.md#clean-up), it says `created` instead, with a new IP.

Watch the Pods change over:

```bash
kubectl get pods -n dev -l app=color-api --watch
```

```text
NAME                         READY   STATUS              RESTARTS   AGE
color-api-7c9d8b6f5-2xkqm    1/1     Running             0          2d
color-api-7c9d8b6f5-h8w4r    1/1     Running             0          2d
color-api-5f6b9c7d84-q7lzn   0/1     ContainerCreating   0          3s
color-api-5f6b9c7d84-q7lzn   1/1     Running             0          12s
color-api-7c9d8b6f5-h8w4r    1/1     Terminating         0          2d
color-api-5f6b9c7d84-m2vtx   0/1     ContainerCreating   0          0s
color-api-5f6b9c7d84-m2vtx   1/1     Running             0          10s
color-api-7c9d8b6f5-2xkqm    1/1     Terminating         0          2d
```

Stop watching with **Ctrl+C**. The new Pods have a new hash in their names, `5f6b9c7d84`: a new ReplicaSet, for the new template. With two replicas and the default strategy, Kubernetes adds one new Pod, waits until it's ready, removes one old one, and repeats. There are never fewer than two ready Pods, so the address keeps answering throughout.

That extra Pod needs room for a moment. If the node has none, it stays `Pending` while Autopilot adds a node, as in [section 3](#3-prod-wait-for-room) below; the old Pods keep serving meanwhile. To wait without watching:

```bash
kubectl rollout status deployment/color-api -n dev
```

And confirm which image the Pods run now:

```bash
kubectl get pods -n dev -l app=color-api \
  -o custom-columns='NAME:.metadata.name,IMAGE:.spec.containers[0].image'
```

```text
NAME                         IMAGE
color-api-5f6b9c7d84-m2vtx   your-dockerhub-user/color-api:2.1.0-dev
color-api-5f6b9c7d84-q7lzn   your-dockerhub-user/color-api:2.1.0-dev
```

`kubectl describe pod` shows the same under `Image:`, along with the `Pulled` event for the new tag.

## 2. Dev's metrics, over the internet

Read dev's load balancer address, the same as before or, if the Service was just created, a new one, and ask for the metrics:

```bash
DEV_IP=$(kubectl get service color-svc -n dev -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
echo "$DEV_IP"
curl -s "http://$DEV_IP/metrics" | grep -E '^(http_request_duration_seconds_count|up)'
```

```text
http_request_duration_seconds_count{status_code="200",method="GET",path="/ready"} 24
http_request_duration_seconds_count{status_code="200",method="GET",path="/health"} 12
up 1
```

The same metrics as on your laptop in [Color API v2.1.0-dev](color-api-v2-1-metrics.md#4-try-it), from the cluster. Two things differ from there:

- **The probes are counted.** The kubelet asks `/ready` every 5 seconds and `/health` every 10, as the Deployment says, so those two counts grow on their own: about 12 a minute for `/ready`, and 6 for `/health`. The numbers above are from a Pod about two minutes old; yours depend on how long ago the rolling update started yours. That's expected, and it's the one part of the traffic you know for sure.
- **These are one Pod's numbers.** The load balancer sent the request to one of the two, and each Pod counts only what it answered; the output doesn't say which. Run it a few times, and the numbers jump between two sets. Prometheus, when it comes, doesn't go through the load balancer: it finds every Pod, scrapes each one, and stores each Pod's numbers as series of their own, with the Pod in the labels. Totals for the whole app are a sum, worked out when you query.

You may well see more lines than these, such as `path="#other"` with `status_code="404"`: scanners, which found dev's public IP while it was up. That's what [keeping `path` bounded](color-api-v2-1-metrics.md#keeping-path-bounded) was for. Each scanned path landed in `#other`, not in a series of its own.

Send a few requests of your own, and watch them show up under `/api`, or `#other`, in one Pod's numbers or the other's.

And the address is as open as before, `/metrics` included, as [Color API v2.1.0-dev](color-api-v2-1-metrics.md#metrics-is-public-too) warned.

Keep `DEV_IP` set: section 4 uses it again.

## 3. Prod: wait for room

Prod's color-api, as the overlay builds it: the base, `namespace: prod`, and three replicas.

```bash
kubectl apply -k manifests/gke-project/color-api/prod
```

```text
service/color-svc created
deployment.apps/color-api created
```

Both new: a second `color-svc`, in `prod`, with a load balancer of its own, and the Deployment.

That's a second public address, and it's open to everyone, as dev's is: GKE's firewall rule allows `0.0.0.0/0`, as [the LoadBalancer chapter](loadbalancer-service.md#6-open-to-everyone) explained. If you added `loadBalancerSourceRanges` to your copy of the base there, prod's Service has it too, from the same base, and only your address gets in. Otherwise, the same habits apply to both: store nothing that matters, and delete the Services when you stop, as in [Costs](#costs) below.

Check the Deployment:

```bash
kubectl get deployment color-api -n prod
```

```text
NAME        READY   UP-TO-DATE   AVAILABLE   AGE
color-api   2/3     3            2           40s
```

Two of three. Look at the Pods:

```bash
kubectl get pods -n prod -l app=color-api
```

```text
NAME                         READY   STATUS    RESTARTS   AGE
color-api-6d8f7b9c55-4hjxp   1/1     Running   0          45s
color-api-6d8f7b9c55-n9qwd   1/1     Running   0          45s
color-api-6d8f7b9c55-zt2kc   0/1     Pending   0          45s
```

And ask the `Pending` one why, with its name from your output:

```bash
kubectl describe pod -n prod color-api-6d8f7b9c55-zt2kc
```

```text
Events:
  Type     Reason            Age   From                                   Message
  ----     ------            ----  ----                                   -------
  Warning  FailedScheduling  45s   gke.io/optimize-utilization-scheduler  0/4 nodes are available: 4 Insufficient cpu. ...
  Normal   TriggeredScaleUp  40s   cluster-autoscaler                     pod triggered scale-up: [{https://www.googleapis.com/compute/v1/projects/.../instanceGroups/gk3-...-pool-... 1->2 (max: 1000)}]
```

The exact wording varies, with the number of nodes, the node pool's name, and GKE's version. The two reasons are what to look for: `FailedScheduling`, and then `TriggeredScaleUp`.

The pattern from [MongoDB, Part 3](mongodb-statefulset-3.md#4-watch-autopilot-add-a-node), with a small Pod: two fit on the existing nodes, the third didn't, so the scheduler gave up on it for now, and the cluster autoscaler asked Google Cloud for one more node. Nothing to do but wait. On Autopilot, that's how deploying more works: you ask for Pods, and nodes follow, a minute or a few later.

```bash
kubectl rollout status deployment/color-api -n prod
```

```text
Waiting for deployment "color-api" rollout to finish: 2 of 3 updated replicas are available...
deployment "color-api" successfully rolled out
```

Once the node is ready, the third Pod is scheduled, connects to prod's MongoDB, and the Deployment reads `3/3`. If it ends up waiting with `FailedScaleUp` instead, the zone was out of machines, as the last chapter showed for MongoDB: wait, and the autoscaler tries again.

## 4. Prod over the internet

Prod's Service has its own external IP, as every `LoadBalancer` Service does:

```bash
kubectl get service color-svc -n prod
```

```text
NAME        TYPE           CLUSTER-IP       EXTERNAL-IP     PORT(S)        AGE
color-svc   LoadBalancer   34.118.237.18    203.0.113.112   80:30871/TCP   2m
```

If `EXTERNAL-IP` is still `<pending>`, wait a minute, as for dev. Then:

```bash
PROD_IP=$(kubectl get service color-svc -n prod -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
echo "$PROD_IP"
for i in 1 2 3 4 5 6; do
  curl -s "http://$PROD_IP/api?format=text"
done
```

```text
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-n9qwd
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-zt2kc
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-4hjxp
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-zt2kc
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-n9qwd
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-4hjxp
```

Three hostnames: the load balancer and the Service spread the requests over all three Pods. The order is random, not a strict rotation, so in a short run one Pod may answer twice in a row, or not at all.

### Two environments, really apart

Prod is a separate copy, down to the data. Store a color in dev, as in [the LoadBalancer chapter](loadbalancer-service.md#5-try-it). It may be there already from that chapter; storing it again only replaces it:

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"value": "green"}' \
  "http://$DEV_IP/api/color/primary"; echo
```

```text
{"key":"primary","value":"green"}
```

Then ask both environments for it:

```bash
curl -s "http://$DEV_IP/api/color/primary"; echo
curl -s "http://$PROD_IP/api/color/primary"; echo
```

```text
{"key":"primary","value":"green"}
{"error":"No color stored under 'primary'"}
```

Same manifests, same short `DB_HOST`, and each color-api reached its own namespace's MongoDB, as [Deploying the Color API Application](deploying-color-api.md#the-databases-address) intended. Nothing written in dev reaches prod.

And the versions differ, visibly:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "http://$DEV_IP/metrics"
curl -s -o /dev/null -w '%{http_code}\n' "http://$PROD_IP/metrics"
```

```text
200
404
```

Prod runs `2.0.0`, which has no `/metrics`. Once `2.1.0-dev` has proven itself in dev, releasing it as `2.1.0` and moving prod to it is a change to the base, and the dev patch goes away.

## 5. Side by side

The whole project, both namespaces, with `-A` and the `project` label. Deployments first:

```bash
kubectl get deployments -A -l project=proj-gke \
  -o custom-columns='NAMESPACE:.metadata.namespace,NAME:.metadata.name,READY:.status.readyReplicas,IMAGE:.spec.template.spec.containers[0].image'
```

```text
NAMESPACE   NAME        READY   IMAGE
dev         color-api   2       your-dockerhub-user/color-api:2.1.0-dev
prod        color-api   3       your-dockerhub-user/color-api:2.0.0
```

And the StatefulSets, with the storage class of their claim template:

```bash
kubectl get statefulsets -A -l project=proj-gke \
  -o custom-columns='NAMESPACE:.metadata.namespace,NAME:.metadata.name,READY:.status.readyReplicas,STORAGECLASS:.spec.volumeClaimTemplates[0].spec.storageClassName'
```

```text
NAMESPACE   NAME         READY   STORAGECLASS
dev         mongodb-ss   1       standard-rwo
prod        mongodb-ss   1       premium-rwo
```

The `project` label from the bases finds everything, as [Deploying the Color API Application](deploying-color-api.md#4-the-kustomizations) planned. That's the picture [GKE Project Overview](project-overview.md#2-the-picture) drew:

| | Dev | Prod |
| --- | --- | --- |
| color-api image | `2.1.0-dev`, a patch | `2.0.0`, the base's |
| color-api replicas | 2, the base's | 3, a patch |
| MongoDB disk | `standard-rwo`, the base's | `premium-rwo`, a JSON patch |
| Address | its own load balancer | its own load balancer |

One base per app, and each overlay a namespace plus a short list of named differences. Everything else, the probes, the Secrets' names, the database's address, the labels, is written once.

## Costs

Everything now runs twice: two MongoDBs, two disks, five color-api Pods, and two load balancers, each with its public IP. The load balancers are billed by the hour whether anyone uses them, like MongoDB's Pods.

When you stop for a while, the Services are the quickest thing to remove, with no data lost, and they close both addresses:

```bash
kubectl delete service color-svc -n dev
kubectl delete service color-svc -n prod
```

Or all of color-api, in both:

```bash
kubectl delete -k manifests/gke-project/color-api/dev
kubectl delete -k manifests/gke-project/color-api/prod
```

The next `kubectl apply -k` brings either back, with new IPs. MongoDB is billed separately, as [Part 3's costs section](mongodb-statefulset-3.md#costs-what-keeps-running) described.

## Best practices

- **Check what an overlay builds before applying it**, especially values you edit by hand, like the image's username.
- **Let a rolling update replace Pods**: change the template, apply, and watch with `kubectl rollout status`.
- **Expect `Pending` on Autopilot when you add Pods**, and read the events: `TriggeredScaleUp` means wait, not fix.
- **Read metrics per Pod**: through a load balancer, you see whichever Pod answered.
- **Keep environments apart down to the data**: a namespace each, with its own database.
- **Remove load balancers you're not using**: each one is billed, and each one is a public address.

---

[← Customizing Database Deployments](customizing-database-deployments.md) · [↑ Contents](../../README.md) · [Denying All Ingress and Allowing Traffic Between Color API and MongoDB →](network-policies.md)
