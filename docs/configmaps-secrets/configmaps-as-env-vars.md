# Passing ConfigMaps as Environment Variables

> Hand a ConfigMap's values to a container as environment variables, and see why a change doesn't reach a running Pod.

---

color-api has taken its color from `COLOR` since `1.0.0`, and so far every Pod set it right in its own spec, or not at all. In this chapter, the value comes from a ConfigMap instead. There are two ways to do it, as [Introduction to ConfigMaps](introduction-to-configmaps.md#2-two-ways-into-a-pod) said: pick out one key with `configMapKeyRef`, or take every key at once with `envFrom`. You'll run a Pod each way, then change the ConfigMap, and see what the Pods make of it.

## Before you start

You need color-api `1.4.0` on Docker Hub, from [Color API v1.4](color-api-color-from-config.md#3-push-it). Copy this chapter's manifests, and fill in your Docker Hub username:

```bash
DOCKERHUB_USER=your-dockerhub-user      # ← change this to your username
mkdir -p /tmp/configmaps
cp manifests/configmaps-secrets/red-config.yaml manifests/configmaps-secrets/red-color-api.yaml \
   manifests/configmaps-secrets/red-color-api-envfrom.yaml /tmp/configmaps/
sed -i "s/<YOUR_DOCKERHUB_USER>/$DOCKERHUB_USER/" /tmp/configmaps/red-color-api*.yaml
grep image: /tmp/configmaps/*.yaml      # check: your username, twice
```

Everything runs in `default`.

## 1. The ConfigMap

[`red-config.yaml`](../../manifests/configmaps-secrets/red-config.yaml) holds one setting:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: red-config
data:
  COLOR: red
```

The key is named `COLOR` on purpose: it's the name color-api looks for. Create it, and look at it:

```bash
kubectl apply -f /tmp/configmaps/red-config.yaml
kubectl get configmap red-config
kubectl describe configmap red-config
```

```text
configmap/red-config created
NAME         DATA   AGE
red-config   1      2s
Name:         red-config
Namespace:    default
Labels:       <none>
Annotations:  <none>

Data
====
COLOR:
----
red

BinaryData
====

Events:  <none>
```

`describe` prints each key, a line, and its value. Nothing uses it yet: a ConfigMap doesn't know which Pods read it.

`COLOR: red` is a one-line value. A value can also run over several lines, with YAML's `|`:

```yaml
data:
  COLOR: red
  settings.json: |              # every indented line below is part of the value
    {
      "color": "red",
      "logLevel": "info"
    }
```

`|` keeps the line breaks exactly as written, and ends the value with one. That's how a ConfigMap holds a whole config file. Such values are meant to be mounted as files, as in [Mounting ConfigMaps as Volumes](configmaps-as-volumes.md). As an environment variable, `settings.json` isn't even a valid name, and `envFrom` would skip it.

Watch that last line break if you use `|` for a short value. `COLOR: |` with `red` on the next line gives `red` plus a newline, and color-api, which uses `COLOR` as it is, would answer with `red\n`. `|-` drops the final line break: use it, or just write the value on one line.

## 2. One key: `configMapKeyRef`

[`red-color-api.yaml`](../../manifests/configmaps-secrets/red-color-api.yaml) is a color-api Pod that sets `COLOR` from the ConfigMap:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: red-color-api
  labels:
    app: red-color-api
spec:
  containers:
    - name: color-api
      image: <YOUR_DOCKERHUB_USER>/color-api:1.4.0
      env:
        - name: COLOR                 # the variable in the container
          valueFrom:
            configMapKeyRef:
              name: red-config        # the ConfigMap
              key: COLOR              # the key in it
      ...
```

It's an ordinary `env` entry, with `valueFrom` where `value: red` would be. Two names, two jobs: `name: COLOR` at the top is the variable the container sees, and `key: COLOR` is the key it's read from. Here they're the same, but they don't have to be. A ConfigMap shared by several apps might call it `ui-color`, and each app would map it to whatever name it expects.

```bash
kubectl apply -f /tmp/configmaps/red-color-api.yaml
kubectl wait --for=condition=Ready pod/red-color-api --timeout=60s
kubectl exec red-color-api -- printenv COLOR
kubectl exec red-color-api -- wget -qO- "http://localhost:8080/api?format=text"
```

```text
pod/red-color-api created
pod/red-color-api condition met
red
COLOR: red, HOSTNAME: red-color-api
```

The variable is set, and the app uses it. color-api's image is based on Alpine, so it has busybox's `wget`, and the request can be made from inside the container, to `localhost`.

`describe` shows where the value came from:

```bash
kubectl describe pod red-color-api | grep -A1 'Environment:'
```

```text
    Environment:
      COLOR:  <set to the key 'COLOR' of config map 'red-config'>  Optional: false
```

`Optional: false` is the default: if `red-config` or its `COLOR` key were missing, the container wouldn't start. A typo is enough to see it. Make a copy of the Pod with the key misspelled, `COLR`, under another name:

```bash
sed 's/key: COLOR/key: COLR/; s/name: red-color-api$/name: typo-color-api/' \
  /tmp/configmaps/red-color-api.yaml | kubectl apply -f -
sleep 5
kubectl get pod typo-color-api
kubectl describe pod typo-color-api | grep 'Error:'
```

```text
pod/typo-color-api created
NAME             READY   STATUS                       RESTARTS   AGE
typo-color-api   0/1     CreateContainerConfigError   0          5s
  Warning  Failed     2s (x2 over 5s)  kubelet            Error: couldn't find key COLR in ConfigMap default/red-config
```

The image was pulled, but the container was never created: the kubelet can't build its environment. It isn't a crash, so `RESTARTS` stays at `0`, and the kubelet keeps trying. Fix the key, or add a `COLR` key to the ConfigMap, and it starts. Delete it:

```bash
kubectl delete pod typo-color-api
```

Add `optional: true` under `configMapKeyRef` if the app has a fallback, as color-api does: with no `COLOR`, it's blue. A missing key then means no variable, instead of no container.

## 3. Every key: `envFrom`

[`red-color-api-envfrom.yaml`](../../manifests/configmaps-secrets/red-color-api-envfrom.yaml) takes the whole ConfigMap instead:

```yaml
      envFrom:
        - configMapRef:
            name: red-config          # every key becomes a variable of the same name
```

No variable names at all: each key in `red-config` becomes a variable named after it. That's why the key is called `COLOR`.

```bash
kubectl apply -f /tmp/configmaps/red-color-api-envfrom.yaml
kubectl wait --for=condition=Ready pod/red-color-api-envfrom --timeout=60s
kubectl exec red-color-api-envfrom -- printenv COLOR
kubectl describe pod red-color-api-envfrom | grep -A3 'Environment Variables from:'
```

```text
pod/red-color-api-envfrom created
pod/red-color-api-envfrom condition met
red
    Environment Variables from:
      red-config  ConfigMap  Optional: false
    Environment:  <none>
```

The same result, from a different line in `describe`: the whole ConfigMap, not one key.

Which one to use?

| | `configMapKeyRef` | `envFrom` |
|---|---|---|
| Takes | One key, named in the Pod | Every key in the ConfigMap |
| Variable name | Whatever you choose | The key's name, plus an optional `prefix` |
| Add a key to the ConfigMap | Nothing happens until you add it to the Pod too | It becomes a variable in new containers |
| Reading the Pod spec | Shows every variable it gets | Shows only the ConfigMap's name |

A `prefix` puts something in front of every name:

```yaml
      envFrom:
        - configMapRef:
            name: red-config
          prefix: APP_                # COLOR becomes APP_COLOR
```

That keeps two ConfigMaps from setting the same variable. It wouldn't work here, though: color-api reads `COLOR`, not `APP_COLOR`. With `envFrom`, the keys have to be named the way the app expects.

`configMapKeyRef` is more typing, but the Pod spec says exactly what the container gets. `envFrom` is shorter, and suits a ConfigMap written for this one app, where every key is meant for it. Both can be used in one container. If both set the same variable, the `env` entry wins over `envFrom`.

## 4. Change the ConfigMap

Now change `red` to `yellow`, and apply it:

```bash
sed -i 's/COLOR: red/COLOR: yellow/' /tmp/configmaps/red-config.yaml
kubectl apply -f /tmp/configmaps/red-config.yaml
kubectl get configmap red-config -o jsonpath='{.data.COLOR}{"\n"}'
```

```text
configmap/red-config configured
yellow
```

The ConfigMap says `yellow`. Ask both Pods:

```bash
for pod in red-color-api red-color-api-envfrom; do
  kubectl exec $pod -- wget -qO- "http://localhost:8080/api?format=text"
done
```

```text
COLOR: red, HOSTNAME: red-color-api
COLOR: red, HOSTNAME: red-color-api-envfrom
```

Still red, both of them, however long you wait. The variables were set when each container started, from what the ConfigMap said then. A process's environment is fixed once it's running: nothing can reach into it from outside, not the kubelet, not Kubernetes. It's not a bug in either method.

A new container reads the ConfigMap again. Replace one Pod, and leave the other:

```bash
kubectl delete pod red-color-api
kubectl apply -f /tmp/configmaps/red-color-api.yaml
kubectl wait --for=condition=Ready pod/red-color-api --timeout=60s
for pod in red-color-api red-color-api-envfrom; do
  kubectl exec $pod -- wget -qO- "http://localhost:8080/api?format=text"
done
```

```text
pod "red-color-api" deleted
pod/red-color-api created
pod/red-color-api condition met
COLOR: yellow, HOSTNAME: red-color-api
COLOR: red, HOSTNAME: red-color-api-envfrom
```

Two Pods, one ConfigMap, two colors. That's the trap: after a change, which value a Pod has depends on when it started. With a Deployment, you'd make every Pod restart on purpose, with a [rollout restart](../replicasets-deployments/understanding-rollouts.md#7-restart-without-changing-anything), so they all pick up the new value, one by one. And notice that `red-config` now holds `yellow`: name a ConfigMap after what it's for, not after the value it happens to hold today.

If the app should follow changes **without** a restart, environment variables can't do it. Files can: that's [Mounting ConfigMaps as Volumes](configmaps-as-volumes.md).

## Clean up

```bash
kubectl delete -f /tmp/configmaps/red-color-api.yaml -f /tmp/configmaps/red-color-api-envfrom.yaml \
  -f /tmp/configmaps/red-config.yaml
rm -rf /tmp/configmaps
```

## Best practices

- **Prefer `configMapKeyRef` when a ConfigMap is shared**, so each app takes only its keys, under the names it expects. Keep `envFrom` for a ConfigMap made for one app.
- **Restart the Pods after changing a ConfigMap they read as environment variables**, all of them, with a rollout restart. Otherwise old and new Pods run with different settings.
- **Use `optional: true` only when the app has a sensible default.** Otherwise a missing ConfigMap should stop the Pod, not start it misconfigured.
- **Name ConfigMaps after their purpose**, like `color-api-config`, not after a value that can change.

---

[← Color API v1.4: Color from Configuration](color-api-color-from-config.md) · [↑ Contents](../../README.md) · [Mounting ConfigMaps as Volumes →](configmaps-as-volumes.md)
