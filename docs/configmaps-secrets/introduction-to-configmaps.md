# Introduction to ConfigMaps

> Keep settings out of the image, so one image runs everywhere with different configuration.

---

[From Dockerfile to Pod](../pods/from-dockerfile-to-pod.md#same-image-different-behavior) ran the same color-api image twice, once blue and once red, by changing one environment variable, `COLOR`. That's the right idea: build the image once, and configure it where it runs. But the value sat in the Pod's own definition, `--env=COLOR=red`. Every Pod or Deployment that needs it repeats it, and changing it means editing each of them.

A **ConfigMap** takes the settings out of the Pod. It's an object of its own, holding key-value pairs: `COLOR: red`, `LOG_LEVEL: info`. Pods refer to it by name, and get its values as environment variables or as files. The settings now have a life of their own: one ConfigMap can serve many Pods, and outlive all of them.

This chapter explains what a ConfigMap holds, the two ways a Pod uses it, and the rules that come with it. The next chapters teach color-api to read its color from one, and pass it in both ways.

## Before you start

You only need a running cluster. This chapter only looks; it doesn't create anything.

## 1. What a ConfigMap holds

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config
data:
  ENV: production
  DB_HOST: mysql.db.svc.cluster.local
  LOG_LEVEL: info
```

There's no `spec`. As [Manifest Files](../object-management/manifest-files.md) mentioned, objects that only hold data use `data` instead. Each entry is a key and a value:

- **Keys** are names: letters, digits, `-`, `_`, and `.`. Names like `LOG_LEVEL` work as both environment variable names and file names, which matters in the next section.
- **Values are strings.** Always. `PORT: 8080` is a number in YAML, and `kubectl apply` rejects it; write `PORT: "8080"`. The same goes for `true`, `false`, and `yes`.
- **A value can be a whole file.** With YAML's `|`, a value runs over many lines, so a ConfigMap can hold an `nginx.conf` or an `application.properties`, under a key named after the file.

The values are **not secret**. Anyone who can read the ConfigMap sees them in plain text, and so does anyone who can read your Git repository. Passwords and keys go in a [Secret](introduction-to-secrets.md), which this part covers after ConfigMaps.

## 2. Two ways into a Pod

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
flowchart LR
    cm["🗂️ ConfigMap<br/>app-config<br/>ENV, DB_HOST, LOG_LEVEL"]
    subgraph env["as environment variables"]
        p1["📦 Pod<br/>configmap-demo"]
        e1["$ENV<br/>$DB_HOST<br/>$LOG_LEVEL"]
        p1 --> e1
    end
    subgraph files["as files"]
        p2["📦 Pod<br/>configmap-file-demo"]
        f2["/etc/config/ENV<br/>/etc/config/DB_HOST<br/>/etc/config/LOG_LEVEL"]
        p2 --> f2
    end
    cm -->|envFrom| p1
    cm -->|configMap volume| p2

    classDef ctrl fill:#0F172A,stroke:#2563EB,stroke-width:2px,color:#FFFFFF
    classDef eng fill:#D97706,stroke:#92400E,stroke-width:3px,color:#FFFFFF
    classDef tgt fill:#0F172A,stroke:#16A34A,stroke-width:2px,color:#FFFFFF
    class cm ctrl
    class p1,p2 eng
    class e1,f2 tgt

    style env fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
    style files fill:#1E293B,stroke:#334155,stroke-dasharray:5 5,color:#F1F5F9,fillStyle:solid
```

**As environment variables.** `envFrom` turns every key into a variable of the same name:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: configmap-demo
spec:
  containers:
    - name: demo-container
      image: busybox:1.36
      command: ["sleep", "3600"]
      envFrom:
        - configMapRef:
            name: app-config          # $ENV, $DB_HOST, $LOG_LEVEL
```

This is where the key names from section 1 matter. A key has to be a valid environment variable name to become one. A key like `nginx.conf` isn't: on Kubernetes 1.30, `envFrom` skips it, and records a warning event on the Pod. Files have no such problem.

**As files.** A `configMap` volume turns every key into a file, named after the key and holding its value, in the directory where it's mounted:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: configmap-file-demo
spec:
  containers:
    - name: demo-container
      image: busybox:1.36
      command: ["sleep", "3600"]
      volumeMounts:
        - name: config-volume
          mountPath: /etc/config      # /etc/config/ENV, /etc/config/DB_HOST, ...
  volumes:
    - name: config-volume
      configMap:
        name: app-config
```

That's the `configMap` volume type from the table in [Introduction to Volumes](../volumes/introduction-to-volumes.md#2-the-types-youll-meet): the same `volumes` and `volumeMounts` halves, with a ConfigMap as the source.

Which one? It mostly depends on how the app reads its settings. But they behave differently when the ConfigMap **changes**:

- **Environment variables are set once**, when the container starts. Change the ConfigMap, and running containers keep the old values until they're restarted, for example with a [rollout restart](../replicasets-deployments/understanding-rollouts.md#7-restart-without-changing-anything).
- **Files are updated in place.** The kubelet notices the change and rewrites the files, usually within a minute or so. The app still has to read the file again to see it. One exception: a file mounted on its own, with `subPath`, is never updated.

[Passing ConfigMaps as Environment Variables](configmaps-as-env-vars.md) and [Mounting ConfigMaps as Volumes](configmaps-as-volumes.md) show both, with color-api.

## 3. The rules

- **At most 1MiB.** A ConfigMap is stored in etcd, with every other object, and the API server rejects one whose data is bigger. It's for settings, not data: large files belong in an image or a [volume](../volumes/introduction-to-volumes.md).
- **Same namespace only.** A Pod can only refer to ConfigMaps in its own namespace. `app-config` in `dev` and `app-config` in `prod` are two different objects, which is exactly how the same manifest gets different settings in each [namespace](../labels-namespaces/namespaces.md). The exception is an app that fetches a ConfigMap itself, through the Kubernetes API: it can read any namespace its permissions allow. But that's the app talking to the API, not the Pod's spec.
- **It has to exist first.** If a Pod refers to a ConfigMap that isn't there, it doesn't start: with `envFrom`, the container fails with `CreateContainerConfigError`; with a volume, the Pod waits in `ContainerCreating`. It starts once the ConfigMap is created, at the kubelet's next try. Add `optional: true` to the reference if the Pod can do without it.

## 4. Immutable ConfigMaps

Add one line, and a ConfigMap can't be changed:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config-v2
data:
  LOG_LEVEL: info
immutable: true
```

Its `data` can't be edited any more, and `immutable` can't be set back to `false`. The only way to change it is to delete it and create it again. That sounds like a drawback, and it's the point:

- **Nobody changes it by accident**, under Pods that are running with it.
- **The kubelet stops watching it.** Every mounted ConfigMap is a watch on the API server; in a large cluster, with thousands of them, that adds up.

The usual pattern is to put a version in the name, like `app-config-v2`. To change a setting, create `app-config-v3`, and point the Deployment at it. That changes the Pod template, so it's a [rollout](../replicasets-deployments/updating-pod-template.md): the Pods are replaced one by one, and if `v3` is wrong, a rollback goes back to `v2`, which is still there, unchanged.

## 5. The ConfigMaps you already have

Your cluster already has ConfigMaps. There's one in `default`:

```bash
kubectl get configmaps
```

```text
NAME               DATA   AGE
kube-root-ca.crt   1      5d
```

`DATA` is the number of keys. `kube-root-ca.crt` holds the certificate of the cluster's certificate authority, which apps use to check that they're talking to the real API server. It's the certificate in the `kube-api-access-…` volume that, as [Introduction to Volumes](../volumes/introduction-to-volumes.md#4-volumes-you-already-have) showed, every Pod gets. Kubernetes copies it into **every** namespace, for the reason in section 3: a Pod can only use the ConfigMaps in its own.

`kube-system` has more. kubeadm keeps its own settings there, and so does CoreDNS:

```bash
kubectl get configmaps -n kube-system
```

```text
NAME                                                   DATA   AGE
coredns                                                1      5d
extension-apiserver-authentication                     6      5d
kube-apiserver-legacy-service-account-token-tracking   1      5d
kube-proxy                                             2      5d
kube-root-ca.crt                                       1      5d
kubeadm-config                                         1      5d
kubelet-config                                         1      5d
```

`coredns` has one key, `Corefile`, which is a whole configuration file:

```bash
kubectl get configmap coredns -n kube-system -o jsonpath='{.data.Corefile}'
```

```text
.:53 {
    errors
    health {
       lameduck 5s
    }
    ready
    kubernetes cluster.local in-addr.arpa ip6.arpa {
       pods insecure
       fallthrough in-addr.arpa ip6.arpa
       ttl 30
    }
    prometheus :9153
    forward . /etc/resolv.conf {
       max_concurrent 1000
    }
    cache 30
    loop
    reload
    loadbalance
}
```

That's the configuration of the cluster's DNS server, including the `cluster.local` domain that every Service name ends in. And the CoreDNS Deployment mounts it as a file:

```bash
kubectl get deployment coredns -n kube-system -o jsonpath='{.spec.template.spec.volumes}{"\n"}'
```

```text
[{"configMap":{"defaultMode":420,"items":[{"key":"Corefile","path":"Corefile"}],"name":"coredns"},"name":"config-volume"}]
```

A `configMap` volume, exactly as in section 2. `items` picks which keys become files, and under which names. The `reload` line in the Corefile makes CoreDNS read the file again when it changes. So editing the `coredns` ConfigMap changes the cluster's DNS without restarting anything: the kubelet updates the file, and CoreDNS picks it up. Just look; don't change it.

## 6. Where settings can live

| | In the Pod spec (`env`) | ConfigMap | Secret |
|---|---|---|---|
| For | A value only this workload uses, that rarely changes | Settings: URLs, log levels, feature flags, config files | Passwords, tokens, keys, certificates |
| Shared between workloads | No, repeated in each | Yes, by name | Yes, by name |
| Change it | Edit the workload, which rolls out new Pods | Edit the ConfigMap; files follow, environment variables need a restart | Same as a ConfigMap |
| Who can read it | Anyone who can read the workload | Anyone who can read ConfigMaps | Those allowed to read Secrets, a separate permission. But anyone who can create Pods in the namespace can use them |

## Best practices

- **Build the image once, and keep what differs between environments in ConfigMaps.** The same image should run in `dev` and `prod`.
- **Keep secrets out of ConfigMaps.** Their values are plain text to anyone who can read them; use a [Secret](introduction-to-secrets.md).
- **Quote values that look like numbers or booleans.** `"8080"`, `"true"`: ConfigMap values are strings.
- **Keep the ConfigMap's manifest in Git, next to the workload's.** Create it first, or use `optional: true`, so the Pods don't wait for it.
- **Consider immutable, versioned ConfigMaps for settings that matter.** A change becomes a rollout you can watch, and roll back.

---

[← Headless Services](../statefulsets/headless-services.md) · [↑ Contents](../../README.md) · [Color API v1.4: Color from Configuration →](color-api-color-from-config.md)
