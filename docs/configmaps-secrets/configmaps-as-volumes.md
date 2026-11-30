# Mounting ConfigMaps as Volumes

> Mount a ConfigMap as files, and watch a change reach a running Pod.

---

[Passing ConfigMaps as Environment Variables](configmaps-as-env-vars.md#4-change-the-configmap) ended with two Pods stuck on `red` after the ConfigMap said `yellow`. An environment variable is fixed once the container starts. A file isn't: in this chapter, you'll mount a ConfigMap as files, and change it while the Pod runs.

That's what color-api `1.4.0` was built for. [Color API v1.4](color-api-color-from-config.md) taught it to read its color from the file named by `COLOR_CONFIG_PATH`, on every request. Here, both come from ConfigMaps: the path as an environment variable, and the file itself from a volume.

## Before you start

You need color-api `1.4.0` on Docker Hub, from [Color API v1.4](color-api-color-from-config.md#3-push-it). Copy this chapter's manifests, and fill in your Docker Hub username:

```bash
DOCKERHUB_USER=your-dockerhub-user      # ← change this to your username
mkdir -p /tmp/configmaps
cp manifests/configmaps-secrets/green-config.yaml manifests/configmaps-secrets/green-color-api.yaml \
   /tmp/configmaps/
sed -i "s/<YOUR_DOCKERHUB_USER>/$DOCKERHUB_USER/" /tmp/configmaps/green-color-api.yaml
grep image: /tmp/configmaps/green-color-api.yaml      # check: your username
```

Everything runs in `default`.

## 1. Two ConfigMaps

[`green-config.yaml`](../../manifests/configmaps-secrets/green-config.yaml) holds two ConfigMaps, separated by `---`, as in [Multiple Objects in One File](../object-management/multiple-objects-per-file.md):

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: green-env-vars
data:
  COLOR_CONFIG_PATH: /mnt/config/color.txt    # where color-api finds its color
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: green-files
data:
  color.txt: green
  hello-from-green.js: |
    console.log("Hello from")
    console.log("The green config map")
```

- **`green-env-vars`** is for environment variables. Its one key tells color-api where to look for its color.
- **`green-files`** is for files. Each key will be a file name: `color.txt` holds the color, and `hello-from-green.js` is a small script, written with `|` over two lines, as in [the last chapter](configmaps-as-env-vars.md#1-the-configmap). Any text file can go in a ConfigMap, code included.

Why two? Because each is used one way. `envFrom` on `green-files` would try to make variables named `color.txt` and `hello-from-green.js`, which aren't valid names, and skip them. Keeping variables and files in separate ConfigMaps keeps each one simple to use.

The path in `green-env-vars` has to match the Pod: `/mnt/config` is where the volume is mounted, and `color.txt` is the key in `green-files`.

## 2. The Pod

[`green-color-api.yaml`](../../manifests/configmaps-secrets/green-color-api.yaml) uses both:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: green-color-api
  labels:
    app: green-color-api
spec:
  containers:
    - name: color-api
      image: <YOUR_DOCKERHUB_USER>/color-api:1.4.0
      envFrom:
        - configMapRef:
            name: green-env-vars      # COLOR_CONFIG_PATH
      volumeMounts:
        - name: color-config
          mountPath: /mnt/config      # one file per key in green-files
          readOnly: true
      ...
  volumes:
    - name: color-config
      configMap:
        name: green-files
```

The volume's two halves, as in [Introduction to Volumes](../volumes/introduction-to-volumes.md#1-two-halves-volumes-and-volumemounts): `volumes` says it's the ConfigMap `green-files`, and `volumeMounts` puts it at `/mnt/config`. There's no `COLOR` anywhere, so without the file, color-api would be blue.

Create the ConfigMaps first, then the Pod, which needs them to start:

```bash
kubectl apply -f /tmp/configmaps/green-config.yaml
kubectl apply -f /tmp/configmaps/green-color-api.yaml
kubectl wait --for=condition=Ready pod/green-color-api --timeout=60s
kubectl exec green-color-api -- wget -qO- "http://localhost:8080/api?format=text"
```

```text
configmap/green-env-vars created
configmap/green-files created
pod/green-color-api created
pod/green-color-api condition met
COLOR: green, HOSTNAME: green-color-api
```

Green, from the file.

## 3. The files

Look in the directory:

```bash
kubectl exec green-color-api -- ls /mnt/config
kubectl exec green-color-api -- cat /mnt/config/color.txt
kubectl exec green-color-api -- node /mnt/config/hello-from-green.js
```

```text
color.txt
hello-from-green.js
green
Hello from
The green config map
```

One file per key, holding its value. And since color-api's image has Node.js, the script runs.

The files can't be changed from inside:

```bash
kubectl exec green-color-api -- sh -c 'echo red > /mnt/config/color.txt'
```

```text
sh: can't create /mnt/config/color.txt: Read-only file system
command terminated with exit code 1
```

ConfigMap volumes are always mounted read-only, with or without `readOnly: true`. The line in the manifest just says so. To change the files, change the ConfigMap.

Now look closer, with `-la`:

```bash
kubectl exec green-color-api -- ls -la /mnt/config
```

```text
total 12
drwxrwxrwx    3 root     root          4096 Nov 30 10:00 .
drwxr-xr-x    3 root     root          4096 Nov 30 10:00 ..
drwxr-xr-x    2 root     root          4096 Nov 30 10:00 ..2026_11_30_10_00_00.123456789
lrwxrwxrwx    1 root     root            31 Nov 30 10:00 ..data -> ..2026_11_30_10_00_00.123456789
lrwxrwxrwx    1 root     root            16 Nov 30 10:00 color.txt -> ..data/color.txt
lrwxrwxrwx    1 root     root            26 Nov 30 10:00 hello-from-green.js -> ..data/hello-from-green.js
```

The files aren't really files. Each is a link, through `..data`, into a directory named after the time it was written. That's how the kubelet updates them all at once:

1. It writes the new contents into a **new** timestamped directory.
2. It switches the `..data` link over to it, in one step.
3. It deletes the old directory.

A reader never sees half an update: every path leads into either the old directory or the new one. That's also why color-api opens the file by its path on every request, as [Color API v1.4](color-api-color-from-config.md#1-where-the-color-comes-from) said. An app that kept the old file open would keep reading the old directory, even after it's gone.

The same directory is on the node's disk, like an [`emptyDir`](../volumes/emptydir.md#3-where-it-is-on-the-node), in the kubelet's directory for the Pod. Only the volume type in the path differs:

```bash
POD_UID=$(kubectl get pod green-color-api -o jsonpath='{.metadata.uid}')
sudo ls -la /var/lib/kubelet/pods/$POD_UID/volumes/kubernetes.io~configmap/color-config
```

```text
total 12
drwxrwxrwx 3 root root 4096 Nov 30 10:00 .
drwxr-xr-x 3 root root 4096 Nov 30 10:00 ..
drwxr-xr-x 2 root root 4096 Nov 30 10:00 ..2026_11_30_10_00_00.123456789
lrwxrwxrwx 1 root root   31 Nov 30 10:00 ..data -> ..2026_11_30_10_00_00.123456789
lrwxrwxrwx 1 root root   16 Nov 30 10:00 color.txt -> ..data/color.txt
lrwxrwxrwx 1 root root   26 Nov 30 10:00 hello-from-green.js -> ..data/hello-from-green.js
```

The kubelet writes the files here, and the container sees this directory at `/mnt/config`. Keep that in mind for [Mounting Secrets as Volumes](secrets-as-volumes.md): a Secret's directory is in the same kind of place, under `kubernetes.io~secret`, but it's a tmpfs. Its files live in memory, and never touch the disk.

## 4. Change the ConfigMap

Change `green` to `lime` in `green-files`, apply it, and ask color-api every 5 seconds until it answers `lime`, for up to 3 minutes:

```bash
sed -i 's/color.txt: green/color.txt: lime/' /tmp/configmaps/green-config.yaml
kubectl apply -f /tmp/configmaps/green-config.yaml
SECONDS=0
until kubectl exec green-color-api -- wget -qO- "http://localhost:8080/api?format=text" | grep -q lime \
      || [ $SECONDS -ge 180 ]; do
  sleep 5
done
echo "waited ${SECONDS}s"
kubectl exec green-color-api -- wget -qO- "http://localhost:8080/api?format=text"
```

```text
configmap/green-env-vars unchanged
configmap/green-files configured
waited 45s
COLOR: lime, HOSTNAME: green-color-api
```

`lime`, from the same Pod, with no restart. Your number of seconds will differ. The kubelet doesn't rewrite the files the moment the ConfigMap changes; it catches up when it next syncs the Pod, usually within a minute or so. Until then, the old value is still served.

If it waited the full 180 seconds and still says `green`, check that the change got in: `kubectl get configmap green-files -o jsonpath='{.data.color\.txt}'` should print `lime`. If it doesn't, the `sed` didn't match; fix the file and apply it again.

Look at the directory again:

```bash
kubectl exec green-color-api -- ls -la /mnt/config
kubectl get pod green-color-api
```

```text
total 12
drwxrwxrwx    3 root     root          4096 Nov 30 10:03 .
drwxr-xr-x    3 root     root          4096 Nov 30 10:00 ..
drwxr-xr-x    2 root     root          4096 Nov 30 10:03 ..2026_11_30_10_03_12.987654321
lrwxrwxrwx    1 root     root            31 Nov 30 10:03 ..data -> ..2026_11_30_10_03_12.987654321
lrwxrwxrwx    1 root     root            16 Nov 30 10:00 color.txt -> ..data/color.txt
lrwxrwxrwx    1 root     root            26 Nov 30 10:00 hello-from-green.js -> ..data/hello-from-green.js
NAME              READY   STATUS    RESTARTS   AGE
green-color-api   1/1     Running   0          4m
```

A new timestamped directory, and `..data` points at it. `color.txt` is the same link as before, but it now leads to the new contents. And the Pod hasn't restarted.

Only the files changed, though. Had `green-env-vars` changed, the Pod would still have its old `COLOR_CONFIG_PATH`, as in the last chapter.

## 5. `defaultMode`, `items`, and `subPath`

By default, every key becomes a file, readable by everyone, and the volume takes over the whole directory it's mounted on. Three fields change that.

**`defaultMode`** sets the files' permissions. It's `0644` unless you say otherwise: the owner can write, everyone can read. That's the `"defaultMode":420` in CoreDNS's volume in [Introduction to ConfigMaps](introduction-to-configmaps.md#5-the-configmaps-you-already-have): the API shows it in decimal, and 420 is octal `0644`. In YAML, write it with the leading `0`, so it's read as octal:

```yaml
  volumes:
    - name: color-config
      configMap:
        name: green-files
        defaultMode: 0440         # owner and group can read; nobody else
```

Careful with it, though: the files belong to `root`. color-api's image runs as the user `node`, as its [Dockerfile](../../apps/color-api/Dockerfile) says, so with `0440` it couldn't read `color.txt` any more, and would fall back to blue. For settings, the default is fine. It matters more for Secrets, whose files often shouldn't be readable by every user in the container.

**`items`** picks which keys become files, and what they're called. CoreDNS used it in [Introduction to ConfigMaps](introduction-to-configmaps.md#5-the-configmaps-you-already-have):

```yaml
  volumes:
    - name: color-config
      configMap:
        name: green-files
        items:
          - key: color.txt
            path: color           # only /mnt/config/color, no hello-from-green.js
```

**`subPath`** mounts one file into a directory that already has others, instead of hiding them:

```yaml
      volumeMounts:
        - name: color-config
          mountPath: /app/color.txt   # just this file; the rest of /app stays
          subPath: color.txt
```

A plain mount on `/app` would hide everything the image put there, the app included. `subPath` avoids that, at a price: **a file mounted with `subPath` is never updated**. It's bound to the file inside one timestamped directory, so when the kubelet switches `..data`, it's left behind on the old contents. If the file must follow the ConfigMap, mount a directory of its own, like `/mnt/config` here, and point the app at it.

## Clean up

```bash
kubectl delete -f /tmp/configmaps/green-color-api.yaml -f /tmp/configmaps/green-config.yaml
rm -rf /tmp/configmaps
```

## Best practices

- **Mount ConfigMaps on a directory of their own**, like `/mnt/config`, never over one the image needs.
- **Keep environment-variable ConfigMaps and file ConfigMaps apart.** File names like `color.txt` make poor variable names.
- **Open config files by path each time you read them**, or watch the path, so updates aren't missed.
- **Don't use `subPath` for files that must follow the ConfigMap.** They're never updated.
- **Expect a delay.** A changed ConfigMap reaches the files within a minute or so, not at once, and Pods may see it at slightly different times.

---

[← Passing ConfigMaps as Environment Variables](configmaps-as-env-vars.md) · [↑ Contents](../../README.md) · [Introduction to Secrets →](introduction-to-secrets.md)
