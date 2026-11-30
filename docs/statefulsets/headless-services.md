# Headless Services

> Give each StatefulSet Pod its own DNS name, with a Service that has no ClusterIP.

---

[Introduction to StatefulSets](introduction-to-statefulsets.md#2-what-a-statefulset-gives-each-pod) said each StatefulSet Pod gets a DNS name of its own, through a **headless Service**. That's what lets a database replica always reach "the primary", `db-0`, whatever its IP is today. In this chapter you'll set one up, for a StatefulSet of three color-api Pods, and talk to each Pod by name, from another Pod.

A [ClusterIP Service](../services/clusterip-services.md) has one IP and one name, and spreads requests across its Pods: any Pod will do. A headless Service is for when it matters which Pod answers.

## Before you start

You need color-api `1.2.0` on Docker Hub, from [Traffic Generator](../services/traffic-generator.md#before-you-start), for its `/api?format=text`. Copy this chapter's three manifests, and fill in your Docker Hub username:

```bash
DOCKERHUB_USER=your-dockerhub-user      # ← change this to your username
mkdir -p /tmp/statefulsets
cp manifests/statefulsets/svc.yaml manifests/statefulsets/color-ss.yaml \
   manifests/statefulsets/debug.yaml /tmp/statefulsets/
sed -i "s/<YOUR_DOCKERHUB_USER>/$DOCKERHUB_USER/" /tmp/statefulsets/color-ss.yaml
grep image: /tmp/statefulsets/color-ss.yaml      # check: your username
```

Nothing from the earlier StatefulSet chapters is needed. Everything runs in `default`.

## 1. A Service with no IP

[`svc.yaml`](../../manifests/statefulsets/svc.yaml):

```yaml
apiVersion: v1
kind: Service
metadata:
  name: color-svc
spec:
  clusterIP: None                   # headless: no Service IP, DNS answers with the Pods' IPs
  ports:
    - port: 80
      targetPort: 8080
  selector:
    app: color-api
```

It's [`color-api-clusterip`](../services/clusterip-services.md#1-create-the-service) with one line added: `clusterIP: None`. That one line changes what the Service is:

- **There's no ClusterIP**, so no virtual IP for kube-proxy to forward, and no load balancing by Kubernetes.
- **DNS answers with the Pods' own IPs**, one record per ready Pod, instead of the Service's one IP.
- **With a StatefulSet that names it**, each Pod also gets a name of its own: `<pod>.<service>.<namespace>.svc.cluster.local`.

The selector still picks the Pods, as for any Service.

"Ready" matters there. A Pod only gets its DNS records once it's ready, like any Service endpoint. For color-api that's what you want. For a database cluster, it can be a trap: members often have to find each other by name before they can become ready, and can't, because they aren't ready yet. Such Services set `publishNotReadyAddresses: true`, which publishes each Pod's records as soon as it has an IP.

## 2. A StatefulSet that names it

[`color-ss.yaml`](../../manifests/statefulsets/color-ss.yaml) is three color-api Pods, with no storage this time:

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: color-ss
spec:
  selector:
    matchLabels:
      app: color-api
  serviceName: color-svc            # the headless Service in svc.yaml
  replicas: 3
  template:
    metadata:
      labels:
        app: color-api
    spec:
      containers:
        - name: color-api
          image: <YOUR_DOCKERHUB_USER>/color-api:1.2.0
          ports:
            - containerPort: 8080
              name: web
          ...
```

`name: web` just names the container's port. A Service could refer to it as `targetPort: web` instead of `8080`; this one uses the number.

`serviceName: color-svc` is the link. The StatefulSet doesn't create that Service; it just tells each Pod which Service it belongs to. Create the Service first, then the StatefulSet:

```bash
kubectl apply -f /tmp/statefulsets/svc.yaml
kubectl apply -f /tmp/statefulsets/color-ss.yaml
kubectl rollout status sts/color-ss --timeout=120s
kubectl get svc color-svc
kubectl get pods -l app=color-api -o wide
```

```text
service/color-svc created
statefulset.apps/color-ss created
Waiting for 3 pods to be ready...
Waiting for 2 pods to be ready...
Waiting for 1 pods to be ready...
statefulset rolling update complete 3 pods at revision color-ss-7f6d9c8b5d...
NAME        TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)   AGE
color-svc   ClusterIP   None         <none>        80/TCP    15s
NAME         READY   STATUS    RESTARTS   AGE   IP            NODE     NOMINATED NODE   READINESS GATES
color-ss-0   1/1     Running   0          14s   10.244.0.61   node-1   <none>           <none>
color-ss-1   1/1     Running   0          10s   10.244.0.62   node-1   <none>           <none>
color-ss-2   1/1     Running   0          6s    10.244.0.63   node-1   <none>           <none>
```

The Service's `TYPE` is still `ClusterIP`, but its `CLUSTER-IP` is `None`. That's what "headless" looks like.

How does each Pod know its Service? The StatefulSet filled in two fields of each Pod's spec:

```bash
kubectl get pod color-ss-0 -o jsonpath='{.spec.hostname}  {.spec.subdomain}{"\n"}'
```

```text
color-ss-0  color-svc
```

`hostname` is the Pod's name; `subdomain` is the `serviceName`. When a Pod has a `subdomain`, and a headless Service of that name selects it, DNS gives it the name `<hostname>.<subdomain>.<namespace>.svc.cluster.local`. That's all there is to it.

## 3. A Pod to look from

Service names only resolve inside Pods, as [ClusterIP Services](../services/clusterip-services.md#5-how-the-name-works) showed. [`debug.yaml`](../../manifests/statefulsets/debug.yaml) is a busybox Pod that sleeps, for running `nslookup` and `wget` from:

```bash
kubectl apply -f /tmp/statefulsets/debug.yaml
kubectl wait --for=condition=Ready pod/debug --timeout=60s
```

## 4. The Service's name: every Pod's IP

Look up the Service, as you did the ClusterIP one:

```bash
kubectl exec debug -- nslookup color-svc.default.svc.cluster.local
```

```text
Server:		10.96.0.10
Address:	10.96.0.10:53

Name:	color-svc.default.svc.cluster.local
Address: 10.244.0.61
Name:	color-svc.default.svc.cluster.local
Address: 10.244.0.62
Name:	color-svc.default.svc.cluster.local
Address: 10.244.0.63
```

Three answers, and they're the Pods' IPs from section 2. `color-api-clusterip` answered with one IP, the Service's. Here there's no Service IP to give, so DNS hands out the Pods' own, and the client picks one. The order may differ each time you ask.

## 5. Each Pod's own name

Now ask for one Pod:

```bash
kubectl exec debug -- nslookup color-ss-1.color-svc.default.svc.cluster.local
```

```text
Server:		10.96.0.10
Address:	10.96.0.10:53

Name:	color-ss-1.color-svc.default.svc.cluster.local
Address: 10.244.0.62
```

One answer: `color-ss-1`'s IP. And from a Pod in the same namespace, the short form works too, as with any Service: `color-ss-1.color-svc`. Call each Pod by name:

```bash
for i in 0 1 2; do
  kubectl exec debug -- wget -qO- "http://color-ss-$i.color-svc:8080/api?format=text"
done
```

```text
COLOR: blue, HOSTNAME: color-ss-0
COLOR: blue, HOSTNAME: color-ss-1
COLOR: blue, HOSTNAME: color-ss-2
```

Each name reaches exactly that Pod, every time. No Service spreads the requests; you chose the Pod.

## 6. The port is the Pod's

Notice the `:8080` in those URLs. The Service says `port: 80, targetPort: 8080`, but try port 80:

```bash
kubectl exec debug -- wget -qO- -T 2 "http://color-ss-1.color-svc/api?format=text"
```

```text
wget: can't connect to remote host (10.244.0.62): Connection refused
command terminated with exit code 1
```

`color-ss-1.color-svc` is the Pod's IP, and the connection goes straight to the Pod. Nothing sits in between to turn port 80 into 8080: that was kube-proxy's job, for the ClusterIP. color-api listens on 8080, so that's the port to use. The same goes for the Service's own name: `color-svc` answers with Pod IPs, so it needs `:8080` too. In a headless Service, `ports` still matters: the endpoint list carries `targetPort`, and so do DNS `SRV` records, which some clients use to find a port. But nothing translates `port` into `targetPort` on the way to the Pod.

## 7. The name survives the Pod

Delete `color-ss-1`, and look it up again once it's back:

```bash
kubectl delete pod color-ss-1
kubectl rollout status sts/color-ss --timeout=90s
kubectl get pod color-ss-1 -o wide
kubectl exec debug -- wget -qO- "http://color-ss-1.color-svc:8080/api?format=text"
```

```text
pod "color-ss-1" deleted
statefulset rolling update complete 3 pods at revision color-ss-7f6d9c8b5d...
NAME         READY   STATUS    RESTARTS   AGE   IP            NODE     NOMINATED NODE   READINESS GATES
color-ss-1   1/1     Running   0          5s    10.244.0.64   node-1   <none>           <none>
COLOR: blue, HOSTNAME: color-ss-1
```

A new Pod, with a new IP, `10.244.0.64` instead of `.62`. But the same name, so `color-ss-1.color-svc` still reaches it: DNS followed the Pod. That's what lets a replica reach `color-ss-0` as the primary, or a client reach a particular shard, without knowing any IP.

The delete takes a moment: color-api handles `SIGTERM` and exits straight away, unlike the `sleep` Pods in the volume chapters.

## Clean up

```bash
kubectl delete -f /tmp/statefulsets/debug.yaml -f /tmp/statefulsets/color-ss.yaml -f /tmp/statefulsets/svc.yaml
rm -rf /tmp/statefulsets
```

There are no claims to delete: this StatefulSet had no `volumeClaimTemplates`.

## Best practices

- **Create the headless Service before the StatefulSet, and match its name to `serviceName`.** The Pods' DNS names depend on both.
- **Set `publishNotReadyAddresses: true` when Pods must find each other before they're ready**, as members of a database cluster often do.
- **Use the Pod names when it matters which Pod answers**, like a database's primary, and a ClusterIP Service when any Pod will do. A StatefulSet can have both.
- **Connect to the Pods' own port.** A headless Service doesn't translate `port` to `targetPort`.
- **Don't cache the IPs.** The names are stable; the IPs behind them change when Pods are replaced.

---

[← StatefulSets with Dynamic Provisioning](statefulsets-dynamic-provisioning.md) · [↑ Contents](../../README.md) · [Introduction to ConfigMaps →](../configmaps-secrets/introduction-to-configmaps.md)
