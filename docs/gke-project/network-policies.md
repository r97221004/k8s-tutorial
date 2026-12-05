# Denying All Ingress and Allowing Traffic Between Color API and MongoDB

> Lock down traffic between Pods with NetworkPolicies.

---

Both environments run, and anything in the cluster can reach anything: any Pod, in any namespace, can open a connection to either MongoDB. This chapter closes that, with **NetworkPolicies**: first a policy that denies all incoming traffic to every Pod in a namespace, then one that lets color-api, and only color-api, reach MongoDB. In this chapter, you'll write both, see why this project's `labels` matter for them, apply them to dev and prod, and check what they block, including, for now, the internet.

## Before you start

You need both environments from [Deploying the Prod Overlay and Customizing the Dev Color API Image](prod-overlay-dev-image.md), running:

```bash
kubectl get pods -n dev
kubectl get pods -n prod
```

```text
NAME                         READY   STATUS    RESTARTS   AGE
color-api-5f6b9c7d84-m2vtx   1/1     Running   0          1h
color-api-5f6b9c7d84-q7lzn   1/1     Running   0          1h
mongodb-ss-0                 1/1     Running   0          3d
NAME                         READY   STATUS    RESTARTS   AGE
color-api-6d8f7b9c55-4hjxp   1/1     Running   0          1h
color-api-6d8f7b9c55-n9qwd   1/1     Running   0          1h
color-api-6d8f7b9c55-zt2kc   1/1     Running   0          1h
mongodb-ss-0                 1/1     Running   0          1h
```

If you deleted any of it to save money, apply its folders again first, as the last chapters did. NetworkPolicies were introduced in [Security Basics](../running-and-operating/security-basics.md#networkpolicy-namespaces-are-not-firewalls). Commands run from the repository's root.

## 1. NetworkPolicies on GKE

A NetworkPolicy selects Pods by label, and says what traffic may reach them. Two rules make them work:

- **A Pod that no policy selects accepts everything.** That's every Pod now.
- **Once any policy selects a Pod for ingress, it accepts only what some policy allows.** Policies only ever add permissions; there's no "deny" rule. Denying is done by selecting Pods and allowing nothing.

So the usual pattern is two steps: a policy that selects every Pod and allows nothing, **default deny**, and then one policy per thing that should be allowed.

[Security Basics](../running-and-operating/security-basics.md#networkpolicy-namespaces-are-not-firewalls) warned that a policy only works if the cluster's network plugin enforces it, and Flannel alone doesn't. On GKE Autopilot, that's taken care of: new Autopilot clusters use **GKE Dataplane V2**, built on Cilium, and in a cluster with Dataplane V2, NetworkPolicy enforcement is always on, as the [Dataplane V2 overview](https://cloud.google.com/kubernetes-engine/docs/concepts/dataplane-v2) says. Nothing to install or turn on.

Policies are namespaced: each one applies to Pods in its own namespace. Kubernetes' NetworkPolicy has no cluster-wide version, so a default deny for dev and prod is two copies, one in each.

## 2. Deny all ingress, per namespace

The default deny belongs to the namespace, not to an app, so it goes with `shared-config/`, which already holds what each namespace needs. A new folder, [`shared-config/_network-policies/`](../../manifests/gke-project/shared-config/_network-policies/), shared by dev's and prod's folders, the way `_base/` is in the apps:

```text
manifests/gke-project/shared-config/
├── _network-policies/
│   ├── kustomization.yaml
│   └── deny-ingress.yaml
├── dev/
│   └── kustomization.yaml
└── prod/
    └── kustomization.yaml
```

[`deny-ingress.yaml`](../../manifests/gke-project/shared-config/_network-policies/deny-ingress.yaml):

```yaml
# Every Pod in the namespace: no incoming traffic, unless another policy allows it.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: deny-ingress
spec:
  podSelector: {}         # empty: selects every Pod in the namespace
  policyTypes:
    - Ingress             # and no ingress rules below: nothing is allowed in
```

- **`podSelector: {}`**: an empty selector matches every Pod in the namespace, including Pods created later.
- **`policyTypes: [Ingress]`**: this policy is about incoming traffic. Outgoing traffic, egress, isn't touched: Pods can still reach DNS, other Pods, and the internet.
- **No `ingress:` list**: nothing is allowed. Every Pod is selected, so every Pod now accepts only what another policy allows.

Its [`kustomization.yaml`](../../manifests/gke-project/shared-config/_network-policies/kustomization.yaml) lists it, with no namespace, as a base wouldn't have one:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

# No namespace here: dev's and prod's folders include this one, and choose it.

resources:
  - deny-ingress.yaml
```

And [`shared-config/dev/kustomization.yaml`](../../manifests/gke-project/shared-config/dev/kustomization.yaml) includes it, as a resource:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev    # every object generated or included here goes in dev

resources:
  - ../_network-policies    # policies for the whole namespace, the same in dev and prod

generatorOptions:
  disableNameSuffixHash: true    # keep the names stable: other folders refer to them
  labels:
    app: mongodb    # on both Secrets, as in Part 12

secretGenerator:
  ...
```

[`shared-config/prod/kustomization.yaml`](../../manifests/gke-project/shared-config/prod/kustomization.yaml), the same. `namespace: dev` now applies to the included policy too, so one file becomes a policy in each namespace.

### The Secrets' label

One more change, in the same files. [Creating Database Credentials for MongoDB](database-credentials.md) labelled the Secrets with a top-level `labels`, which applies to every object in the folder. With the policy included, that would label `deny-ingress` as `app: mongodb` too. Harmless to the policy, but wrong: it isn't MongoDB's, and `kubectl delete secrets,networkpolicies -l app=mongodb` would take it along.

So the label moved into `generatorOptions`, where it applies only to what the generators make: the two Secrets. They end up exactly as before, and `apply` leaves them `unchanged`. That chapter shows the new form.

Build dev, to check:

```bash
kubectl kustomize manifests/gke-project/shared-config/dev | grep -A6 'kind: NetworkPolicy'
```

```yaml
kind: NetworkPolicy
metadata:
  name: deny-ingress
  namespace: dev
spec:
  podSelector: {}
  policyTypes:
```

In `dev`, and no `app: mongodb`.

## 3. Allow color-api into MongoDB

With every Pod denied, MongoDB accepts no connections, color-api's included. The exception belongs to the database, so it goes in `color-db`'s base, where both environments get it. In a folder of its own, [`_base/network-policies/`](../../manifests/gke-project/color-db/_base/network-policies/), so that policies, if more come, stay apart from the StatefulSet and the Service.

[`allow-color-api.yaml`](../../manifests/gke-project/color-db/_base/network-policies/allow-color-api.yaml):

```yaml
# MongoDB's Pods accept connections from color-api's Pods, on MongoDB's port, and nothing else.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-color-api
spec:
  podSelector:              # the Pods this policy is about: MongoDB's
    matchLabels:
      app: mongodb
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:      # from Pods in the same namespace with this label
            matchLabels:
              app: color-api
      ports:
        - protocol: TCP
          port: 27017
```

Two selectors, with different jobs:

- **`spec.podSelector`**, `app: mongodb`: which Pods the policy protects. The StatefulSet's Pods have that label, from the base's `labels`, as [Part 1](mongodb-statefulset-1.md#4-the-bases-kustomization) set them up.
- **`from.podSelector`**, `app: color-api`: which Pods may connect. color-api's Deployment gives its Pods that label, as [Deploying the Color API Application](deploying-color-api.md#2-the-deployment) wrote it.

A `podSelector` in `from`, without a `namespaceSelector`, only matches Pods in the policy's own namespace. So dev's color-api reaches dev's MongoDB, and nothing from `prod`, or any other namespace, reaches it.

**`ports`** narrows it further: only `27017`, MongoDB's port. Without it, color-api could reach any port on MongoDB's Pods; with it, a policy says exactly which connection it's for.

Add it to [`color-db/_base/kustomization.yaml`](../../manifests/gke-project/color-db/_base/kustomization.yaml):

```yaml
resources:
  - mongodb-ss.yaml
  - mongodb-svc.yaml
  - network-policies/allow-color-api.yaml
```

## 4. Why `labels`, and not `commonLabels`

`color-db`'s base adds `app: mongodb` and `project: proj-gke` to everything in it, now the policy too. Build it:

```bash
kubectl kustomize manifests/gke-project/color-db/dev | sed -n '/kind: NetworkPolicy/,/^---/p'
```

```yaml
kind: NetworkPolicy
metadata:
  labels:
    app: mongodb
    project: proj-gke
  name: allow-color-api
  namespace: dev
spec:
  ingress:
  - from:
    - podSelector:
        matchLabels:
          app: color-api
    ports:
    - port: 27017
      protocol: TCP
  podSelector:
    matchLabels:
      app: mongodb
  policyTypes:
  - Ingress
```

The labels went on the policy's `metadata`, and both selectors are as written. That's because the base uses `labels` without `includeSelectors`, as [Part 1](mongodb-statefulset-1.md#4-the-bases-kustomization) chose.

With `commonLabels`, the older field, the same base builds this:

```yaml
spec:
  ingress:
  - from:
    - podSelector:
        matchLabels:
          app: mongodb
          project: proj-gke
    ports:
    - port: 27017
      protocol: TCP
  podSelector:
    matchLabels:
      app: mongodb
      project: proj-gke
```

`commonLabels` writes its labels into every selector Kustomize knows of, and a NetworkPolicy's `from.podSelector` is one. `app: mongodb` replaced `app: color-api`. The policy now lets MongoDB's own Pods reach MongoDB, and color-api stays shut out: the policy is broken, silently, and the build looks fine unless you read the selectors. [Transformations](../kustomize/transformations.md#3-labels-labels-and-why-not-commonlabels) explained why this course prefers `labels`; this is the clearest case of it. Labels that name *this* app don't belong in a selector that names *another* one.

## 5. Apply, allow first

Order matters a little. Apply `deny-ingress` first, and until `allow-color-api` follows, color-api can't reach MongoDB: new connections fail, and a color-api Pod that starts in that gap never gets ready. So the allow goes first; on its own, it changes nothing, because nothing is denied yet. Connections already open when a policy changes are a further unknown: whether a new policy cuts them is [up to the network plugin](https://kubernetes.io/docs/concepts/services-networking/network-policies/#networkpolicy-s-impact-on-existing-connections). Allowing first avoids the question.

Dev:

```bash
kubectl apply -k manifests/gke-project/color-db/dev
kubectl apply -k manifests/gke-project/shared-config/dev
```

```text
configmap/mongodb-init-colordb-bbmk7d66fh unchanged
service/mongodb-svc unchanged
statefulset.apps/mongodb-ss unchanged
networkpolicy.networking.k8s.io/allow-color-api created
secret/mongodb-colordb-creds unchanged
secret/mongodb-root-creds unchanged
networkpolicy.networking.k8s.io/deny-ingress created
```

Only the two policies are new. The StatefulSet is `unchanged`, so MongoDB doesn't restart, and the Secrets are too, label move and all.

Prod, the same way:

```bash
kubectl apply -k manifests/gke-project/color-db/prod
kubectl apply -k manifests/gke-project/shared-config/prod
```

List them:

```bash
kubectl get networkpolicies -n dev
```

```text
NAME              POD-SELECTOR   AGE
allow-color-api   app=mongodb    1m
deny-ingress      <none>         40s
```

`<none>` is the empty selector: every Pod. `describe` spells out the rules:

```bash
kubectl describe networkpolicy allow-color-api -n dev
```

```text
Name:         allow-color-api
Namespace:    dev
Created on:   ...
Labels:       app=mongodb
              project=proj-gke
Annotations:  <none>
Spec:
  PodSelector:     app=mongodb
  Allowing ingress traffic:
    To Port: 27017/TCP
    From:
      PodSelector: app=color-api
  Not affecting egress traffic
  Policy Types: Ingress
```

The `PodSelector` lines are the ones to read: `app=mongodb` protected, `app=color-api` allowed in. With `commonLabels`, this is where you'd see `app=mongodb,project=proj-gke` twice.

## 6. Check what's allowed

### color-api still reaches MongoDB

The real test is a color-api Pod connecting from scratch. `2.0.0` and later only get ready once connected, so restart them, and wait:

```bash
kubectl rollout restart deployment/color-api -n dev
kubectl rollout status deployment/color-api -n dev
```

```text
deployment.apps/color-api restarted
Waiting for deployment "color-api" rollout to finish: 1 out of 2 new replicas have been updated...
deployment "color-api" successfully rolled out
```

New Pods, new connections, ready: the policy lets them in. Their logs say `Connected to MongoDB`, as in [Deploying the Color API Application](deploying-color-api.md#6-check-the-connection).

The probes kept working, too, though `deny-ingress` selects color-api's Pods: the rollout finishing shows it, since each new Pod had to pass its readiness probe. The reason: the kubelet sends probes from the Pod's own node, and the [Kubernetes documentation](https://kubernetes.io/docs/concepts/services-networking/network-policies/#what-you-can-t-do-with-network-policies-at-least-not-yet) lists, among NetworkPolicies' limits, that Pods can't block access from their resident node.

### Anything else doesn't

A throwaway Pod without color-api's label, trying MongoDB's port:

```bash
kubectl run nettest -n dev --rm -it --restart=Never --image=busybox:1.36 \
  --pod-running-timeout=5m -- nc -zv -w 3 mongodb-ss-0.mongodb-svc 27017
```

```text
nc: mongodb-ss-0.mongodb-svc (10.52.1.7:27017): Connection timed out
pod "nettest" deleted
```

Before it, you'll likely see two more lines: a `Warning: autopilot-default-resources-mutator: ...`, because the Pod sets no resources and Autopilot gives it defaults, as in [Deploying an Nginx-based Website](nginx-website.md#4-what-autopilot-changed), and kubectl's `If you don't see a command prompt, try pressing enter.` Both are normal. The exact message varies with the busybox version; what matters is that it fails, after about 3 seconds, rather than reporting the port `open`. The name resolves, because egress, DNS included, isn't restricted, but the connection is dropped. Without the policies, the same command would connect, since nothing restricted ingress before. `--pod-running-timeout=5m`, because on Autopilot, the Pod may wait for a node first.

### And the internet doesn't, either

`deny-ingress` selects color-api's Pods too, and nothing allows traffic into them. That includes the load balancer's:

```bash
DEV_IP=$(kubectl get service color-svc -n dev -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
curl -s -m 5 "http://$DEV_IP/api"; echo "exit code: $?"
```

```text
exit code: 28
```

`28` is `curl`'s timeout: no answer within 5 seconds. The Service and its IP are still there, and the Pods are `Running` and ready, but every request from outside is dropped at the Pod. Prod's address, the same.

That's on purpose, for now: deny everything, then allow what's needed, one policy at a time. [Allowing External Traffic into Color API Pods](allowing-external-traffic.md) adds the policy that lets the internet back in, to color-api only. Until then, both addresses are closed, which also makes [the warning](loadbalancer-service.md#6-open-to-everyone) about an open address moot for a while.

## Costs

NetworkPolicies cost nothing: they're rules, enforced by the nodes already running. The load balancers keep billing even with traffic blocked; delete the Services, as [the last chapter](prod-overlay-dev-image.md#costs) showed, if you're stopping here.

## Best practices

- **Start every namespace with a default deny**, `podSelector: {}` and no rules, and then allow what's needed, one policy each.
- **Put namespace-wide policies with the namespace's shared config**, and app-specific ones with the app.
- **Allow from the narrowest selector, on the narrowest port**: only color-api, only `27017`.
- **Apply the allow before the deny**, so nothing that should work stops working in between.
- **Never let label transformations into selectors**: use `labels`, not `commonLabels`, and build to check what the selectors say.
- **Test both directions**: what should get through, and what shouldn't.

---

[← Deploying the Prod Overlay and Customizing the Dev Color API Image](prod-overlay-dev-image.md) · [↑ Contents](../../README.md) · [Allowing External Traffic into Color API Pods →](allowing-external-traffic.md)
