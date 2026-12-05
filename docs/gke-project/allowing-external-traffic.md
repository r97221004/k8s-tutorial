# Allowing External Traffic into Color API Pods

> Let outside traffic reach color-api again.

---

[Denying All Ingress and Allowing Traffic Between Color API and MongoDB](network-policies.md) closed every Pod, then let color-api into MongoDB. That left color-api itself closed: its load balancer still has an address, but every request from outside times out at the Pod. This chapter adds the one policy missing, in color-api's base, so both environments get it. In this chapter, you'll write a policy that lets traffic into color-api, and only color-api, from anywhere, apply it without touching the Service, and check the whole set of rules end to end.

## Before you start

You need the last chapter's policies, in both namespaces:

```bash
kubectl get networkpolicies -n dev
```

```text
NAME              POD-SELECTOR   AGE
allow-color-api   app=mongodb    1h
deny-ingress      <none>         1h
```

And, if dev's Service is still there, its address, still closed:

```bash
DEV_IP=$(kubectl get service color-svc -n dev -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
curl -s -m 5 "http://$DEV_IP/api"; echo "exit code: $?"
```

```text
exit code: 28
```

A timeout, as the last chapter left it. If you deleted the Services to save money, skip this check: `DEV_IP` comes out empty, and `curl` fails on the URL instead of timing out. The `apply` below brings the Services back, with new addresses. Commands run from the repository's root.

## 1. The policy

Same pattern as `allow-color-api`, in a [`network-policies/`](../../manifests/gke-project/color-api/_base/network-policies/) folder of color-api's base. [`allow-external.yaml`](../../manifests/gke-project/color-api/_base/network-policies/allow-external.yaml):

```yaml
# color-api's Pods accept connections from anywhere, on color-api's port: the load balancer's
# traffic from the internet included. Who may reach the load balancer is the Service's job.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-external
spec:
  podSelector:              # the Pods this policy is about: color-api's
    matchLabels:
      app: color-api
  policyTypes:
    - Ingress
  ingress:
    - ports:                # no `from`: any source, inside the cluster or out
        - protocol: TCP
          port: 8080
```

- **`podSelector: app: color-api`**: only color-api's Pods. MongoDB stays as closed as before.
- **An ingress rule without `from`** matches every source: the internet, through the load balancer, and any Pod in the cluster. That's the difference from `allow-color-api`, whose `from` named one kind of Pod. It mirrors `deny-ingress`: there, an empty `podSelector` selected every Pod; here, a missing `from` allows every source.
- **`ports: 8080`**, and not `80`. A policy is enforced at the Pod, after the Service has done its work, and by then, a request to the load balancer's port `80` arrives at the container's `8080`, the Service's `targetPort`. A policy always names the Pod's port.

The shortest form allows every source on every port, with one empty rule:

```yaml
  ingress:
    - {}
```

That works too, and is what you'll often see for "allow external traffic". The port makes it narrower for free: color-api only listens on `8080`, and the policy says so.

### Why not only the internet's addresses?

A rule can name sources by address, with `ipBlock` and a CIDR range, instead of by Pod. It's tempting to write your own address there, and keep the internet out at the Pod. With a load balancer in front, it's unreliable: depending on how the load balancer and the nodes forward a request, the Pod may see the client's address, or a node's. A rule on the client's address might match, or might not.

The place to limit who reaches color-api is the load balancer, with `loadBalancerSourceRanges`, as in [Creating a LoadBalancer Service for External Access](loadbalancer-service.md#only-your-address-loadbalancersourceranges). The policy's job is different: which Pods accept traffic at all, and on which port.

## 2. Add it to the base

In [`_base/kustomization.yaml`](../../manifests/gke-project/color-api/_base/kustomization.yaml):

```yaml
resources:
  - color-api.yaml
  - color-svc.yaml
  - network-policies/allow-external.yaml
```

Build dev, and look at the policy:

```bash
kubectl kustomize manifests/gke-project/color-api/dev | sed -n '/kind: NetworkPolicy/,/^---/p'
```

```yaml
kind: NetworkPolicy
metadata:
  labels:
    app: color-api
    project: proj-gke
  name: allow-external
  namespace: dev
spec:
  ingress:
  - ports:
    - port: 8080
      protocol: TCP
  podSelector:
    matchLabels:
      app: color-api
  policyTypes:
  - Ingress
```

The base's labels on the policy's `metadata`, the selector as written, in `dev`. Thanks to `labels` rather than `commonLabels`, as [the last chapter](network-policies.md#4-why-labels-and-not-commonlabels) showed, nothing else in the base changes either: the Deployment and the Service build exactly as before.

## 3. Apply it

```bash
kubectl apply -k manifests/gke-project/color-api/dev
```

```text
service/color-svc unchanged
deployment.apps/color-api unchanged
networkpolicy.networking.k8s.io/allow-external created
```

Only the policy is new. The Service is `unchanged`, so its load balancer, and its IP, stay as they were. If you had deleted it, it says `created` instead, and gets a new address within a minute or so. Either way, read the address again, now:

```bash
DEV_IP=$(kubectl get service color-svc -n dev -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
echo "$DEV_IP"
```

The same IP as before, or, after a re-created Service, a new one. If it prints an empty line, the load balancer isn't ready yet: wait, and run both lines again.

That's worth a moment. Had the labels changed, by switching to `commonLabels` for instance, the Deployment's selector would have changed, which Kubernetes refuses on an existing Deployment. The way out is to delete color-api and apply it again, and deleting the Service deletes its load balancer: `kubectl delete` waits until Google Cloud has removed it, which takes a while, and the new Service gets a new IP, after another minute or so. Settled labels, as [Part 1](mongodb-statefulset-1.md#4-the-bases-kustomization) urged, spare you all of that.

Prod, the same:

```bash
kubectl apply -k manifests/gke-project/color-api/prod
```

There's nothing to restart: a policy applies to the Pods already running. Try it right away.

## 4. Try it

```bash
curl -s "http://$DEV_IP/api"; echo
```

```text
{"color":"blue","hostname":"color-api-5f6b9c7d84-m2vtx"}
```

An answer, from the internet, again. And through color-api to MongoDB, as in [the LoadBalancer chapter](loadbalancer-service.md#5-try-it): store a color, and read it back.

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"value": "green"}' \
  "http://$DEV_IP/api/color/primary"; echo
curl -s "http://$DEV_IP/api?format=text&colorKey=primary"
```

```text
{"key":"primary","value":"green"}
COLOR: green, HOSTNAME: color-api-5f6b9c7d84-q7lzn
```

Keep the URL in quotes: unquoted, the shell reads `?` as a wildcard and `&` as "run in the background", and `curl` gets half a URL. Both policies are at work in that one request: `allow-external` let it into color-api, and `allow-color-api` let color-api's query into MongoDB.

Prod's address answers too:

```bash
PROD_IP=$(kubectl get service color-svc -n prod -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
echo "$PROD_IP"
curl -s "http://$PROD_IP/api?format=text"
```

The same check as for dev: an empty line means prod's load balancer isn't ready yet, so wait, and run the lines again.

```text
COLOR: blue, HOSTNAME: color-api-6d8f7b9c55-4hjxp
```

## 5. The whole set

Each namespace now has three policies:

```bash
kubectl get networkpolicies -n dev
```

```text
NAME              POD-SELECTOR    AGE
allow-color-api   app=mongodb     1h
allow-external    app=color-api   5m
deny-ingress      <none>          1h
```

Together, they say:

| Traffic | To | Result | Because of |
| --- | --- | --- | --- |
| Anyone, internet or cluster | color-api, port `8080` | allowed | `allow-external` |
| color-api, same namespace | MongoDB, port `27017` | allowed | `allow-color-api` |
| Anything else | MongoDB | dropped | `deny-ingress` |
| Anything | any Pod added later | dropped, until a policy allows it | `deny-ingress` |

One exception to the "dropped" lines: a Pod's own node, which a policy can't block, as [the last chapter](network-policies.md#color-api-still-reaches-mongodb) noted for the probes.

The last line is what default deny buys: a new app in `dev` or `prod` starts closed, and gets a policy of its own when it needs one.

The throwaway Pod from [the last chapter](network-policies.md#anything-else-doesnt) shows both sides. color-api, through its Service, is open to it now:

```bash
kubectl run nettest -n dev --rm -it --restart=Never --image=busybox:1.36 \
  --pod-running-timeout=5m -- nc -zv -w 3 color-svc 80
```

```text
color-svc (34.118.229.140:80) open
pod "nettest" deleted
```

The exact wording varies with the busybox version, as last time; what matters is `open`, not a timeout. Port `80` on the Service, `8080` at the Pod, where the policy allows it. The same command with `mongodb-ss-0.mongodb-svc 27017` still times out, as before. As last time, expect Autopilot's warning about default resources first.

### Open to everyone, again

`allow-external` means what it says: the addresses are as open as in [Creating a LoadBalancer Service for External Access](loadbalancer-service.md#6-open-to-everyone), `/metrics` on dev's included. The difference is underneath: if color-api were ever compromised, the attacker would find MongoDB reachable, from color-api, on one port, and nothing else in the namespace accepting connections. The habits from that chapter still apply, and so does `loadBalancerSourceRanges`, for whoever added it.

## Costs

The policy is free. The two load balancers, now useful again, are billed as before; [Deploying the Prod Overlay](prod-overlay-dev-image.md#costs) has how to remove them when you stop.

## Best practices

- **Allow external traffic per app**, with a policy that selects only the app that faces the internet.
- **Name the Pod's port in a policy**, the `targetPort`, not the Service's or the load balancer's.
- **Limit who reaches a load balancer at the load balancer**, with `loadBalancerSourceRanges`, not with `ipBlock` at the Pod.
- **Change policies without touching the Service**: settled labels mean `apply` adds the policy, and the address stays.
- **Read the policies as a set**: what each selects, and what together they leave open.

---

[← Denying All Ingress and Allowing Traffic Between Color API and MongoDB](network-policies.md) · [↑ Contents](../../README.md) · [Registering Our Website Domain →](registering-domain.md)
