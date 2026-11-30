# Mounting Secrets as Volumes

> Mount a Secret as files, with tight permissions, kept in memory on the node.

---

[Passing Secrets as Environment Variables](secrets-as-env-vars.md#4-where-the-values-show-up) ended with the password in plain sight: `env` printed it, and every process the app started inherited it. Files don't spread like that. In this chapter you'll mount the same Secret as files, and see what changes: where the values are, where they're kept on the node, who can read them, and what happens when the password changes.

It works like [Mounting ConfigMaps as Volumes](configmaps-as-volumes.md), with a `secret` volume instead of a `configMap` one. So this chapter focuses on what's different.

## Before you start

You only need a running cluster and this repository. Create the Secret from the last chapter again, if you deleted it:

```bash
kubectl create secret generic db-creds \
  --from-literal=username=db_user \
  --from-literal=password=db_pass
```

Everything runs in `default`.

## 1. Mount the Secret

[`secret-volume-pod.yaml`](../../manifests/configmaps-secrets/secret-volume-pod.yaml) is the last chapter's busybox Pod, with a volume in place of the `env` entries:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secret-volume-pod
  labels:
    app: secret-volume-pod
spec:
  containers:
    - name: busybox
      image: busybox:1.36
      command: ["sleep", "3600"]
      volumeMounts:
        - name: db-secrets
          mountPath: /etc/db          # one file per key in db-creds
          readOnly: true
      ...
  volumes:
    - name: db-secrets
      secret:
        secretName: db-creds          # secretName, not name
```

The same two halves as a ConfigMap volume. The one difference to watch for is `secretName`: a `configMap` volume says `name`, and writing `name` here is an error.

```bash
kubectl apply -f manifests/configmaps-secrets/secret-volume-pod.yaml
kubectl wait --for=condition=Ready pod/secret-volume-pod --timeout=60s
kubectl exec secret-volume-pod -- ls /etc/db
kubectl exec secret-volume-pod -- cat /etc/db/username /etc/db/password; echo
```

```text
pod/secret-volume-pod created
pod/secret-volume-pod condition met
password
username
db_userdb_pass
```

One file per key, holding the decoded value. The two values run together because neither ends with a newline, which is what you want: an app reading `/etc/db/password` gets `db_pass`, not `db_pass` and a line break. `ls -la` would show the same `..data` links as a ConfigMap's files, for the same reason: the kubelet can update them all at once.

Now look for them in the environment:

```bash
kubectl exec secret-volume-pod -- sh -c 'env | grep -i db_ || echo "no DB_ variables"'
```

```text
no DB_ variables
```

Not there. The values are in two files, and only what opens them reads them. A child process doesn't inherit them, and a dump of the environment doesn't print them.

## 2. Kept in memory

[Mounting ConfigMaps as Volumes](configmaps-as-volumes.md#3-the-files) found a ConfigMap's files on the node's disk. A Secret's are in the same kind of place, under `kubernetes.io~secret`. On the node:

```bash
POD_UID=$(kubectl get pod secret-volume-pod -o jsonpath='{.metadata.uid}')
DIR=/var/lib/kubelet/pods/$POD_UID/volumes/kubernetes.io~secret/db-secrets
sudo ls $DIR
sudo findmnt -no FSTYPE "$DIR"
sudo findmnt -no FSTYPE --target /var/lib/kubelet
```

```text
password  username
tmpfs
ext4
```

`findmnt` names the filesystem a path is on. It needs `sudo` here, like `ls`: only root may enter the kubelet's directory. The kubelet's directory is on the node's disk, `ext4`. But the Secret's directory is a **tmpfs** of its own, mounted on top: a filesystem in memory, like an [`emptyDir` with `medium: Memory`](../volumes/emptydir-and-local-volumes.md#1-emptydir-data-follows-the-pod). The password is never written to the disk, so it can't be left behind there, or turn up in a disk backup. When the Pod goes, the tmpfs is unmounted, and the values are gone.

Run the same `findmnt` on a ConfigMap volume's directory, and it prints nothing: that directory isn't a mount of its own, just a folder on `ext4`.

## 3. Change the password

Files follow changes, as a ConfigMap's did. Change the password, with a patch. `stringData` takes the plain value, and the API server encodes it:

```bash
kubectl patch secret db-creds -p '{"stringData":{"password":"new_pass"}}'
SECONDS=0
until [ "$(kubectl exec secret-volume-pod -- cat /etc/db/password)" = new_pass ] \
      || [ $SECONDS -ge 180 ]; do
  sleep 5
done
echo "waited ${SECONDS}s"
kubectl exec secret-volume-pod -- cat /etc/db/password; echo
```

```text
secret/db-creds patched
waited 40s
new_pass
```

The same Pod, with the new password, after about the same delay as a ConfigMap. With the environment variables from the last chapter, the Pod would have kept `db_pass` until it was restarted.

That's only half of a password change, though. The file is new, but an app that read it once, at startup, and opened its database connection with it, still uses the old one. To take a new password without a restart, the app has to read the file again, like color-api does for its color, or reconnect when a login fails. Many apps don't, and need a restart anyway. The file still helps: the restart picks up the new value, and nothing else changes.

## 4. Choosing files and permissions

[`secret-items-pod.yaml`](../../manifests/configmaps-secrets/secret-items-pod.yaml) mounts only the password, under a path of its own, readable by its owner only:

```yaml
  volumes:
    - name: db-secrets
      secret:
        secretName: db-creds
        items:
          - key: password             # only this key, no username
            path: dev/password        # as /etc/db/dev/password
        defaultMode: 0400             # only the file's owner, root, can read it
```

- **`items`** works as for a ConfigMap: only the keys it lists become files. `path` can include a directory, here `dev/`, which the kubelet creates.
- **`defaultMode: 0400`** makes the files readable by their owner and nobody else. The default, `0644`, lets every user in the container read them; that's fine for settings, less so for a password.

```bash
kubectl apply -f manifests/configmaps-secrets/secret-items-pod.yaml
kubectl wait --for=condition=Ready pod/secret-items-pod --timeout=60s
kubectl exec secret-items-pod -- ls /etc/db
kubectl exec secret-items-pod -- ls -l /etc/db/dev/
kubectl exec secret-items-pod -- cat /etc/db/dev/password; echo
```

```text
pod/secret-items-pod created
pod/secret-items-pod condition met
dev
-r--------    1 root     root             8 Nov 30 10:05 password
new_pass
```

No `username`: it wasn't listed. `password` is in `dev/`, `-r--------`, and 8 bytes: `new_pass`, the value since section 3.

busybox runs as `root`, the files' owner, so it can still read the file. An app that runs as another user, like color-api as `node`, couldn't, as [Mounting ConfigMaps as Volumes](configmaps-as-volumes.md#5-defaultmode-items-and-subpath) warned. For such an app, set the Pod's `securityContext.fsGroup`, which gives the volume's files that group, and use `0440`: readable by the owner and the app's group, still by nobody else.

## Part 11 in one table

That's ConfigMaps and Secrets. Every way of getting a setting into a container, side by side:

| | Environment variable | File in a volume |
|---|---|---|
| From a ConfigMap | `configMapKeyRef`, or `envFrom` for every key | A `configMap` volume |
| From a Secret | `secretKeyRef`, or `envFrom` for every key | A `secret` volume, on tmpfs |
| When the object changes | Nothing, until the container restarts | The file is updated within a minute or so, unless mounted with `subPath` |
| The app has to | Read it at startup, as with any variable | Open the file again to see changes |
| Visible to | Every process in the container, and anything that dumps the environment | Whatever opens the file, subject to `defaultMode` |

Settings go in a ConfigMap; anything that would hurt in the wrong hands goes in a Secret. Variables are simplest; files follow changes, and keep secrets out of the environment.

## Clean up

```bash
kubectl delete -f manifests/configmaps-secrets/secret-volume-pod.yaml \
  -f manifests/configmaps-secrets/secret-items-pod.yaml
kubectl delete secret db-creds
```

Both Pods run `sleep`, which doesn't handle `SIGTERM`, so this takes about 30 seconds.

## Best practices

- **Mount Secrets as files, not environment variables**, whenever the app can read a file. The values stay out of child processes and environment dumps.
- **Mount only the keys a container needs**, with `items`.
- **Tighten `defaultMode`**, to `0400`, or `0440` with `fsGroup` for an app that doesn't run as root.
- **Have the app re-read the file, or reconnect, when a password changes.** The file changes without a restart; the app has to notice.
- **Remember where the values still are:** in the API, for whoever may read Secrets, and in the container, for whoever may `exec` into it. Files narrow down who sees them; RBAC decides it.

---

[← Passing Secrets as Environment Variables](secrets-as-env-vars.md) · [↑ Contents](../../README.md) · [Scheduling, Taints & Tolerations →](../core-objects/scheduling.md)
