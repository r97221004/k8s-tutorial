# Passing Secrets as Environment Variables

> Hand a Secret's values to a container as environment variables, and what that exposes.

---

[Introduction to Secrets](introduction-to-secrets.md#4-using-a-secret) said a Secret reaches a Pod just like a ConfigMap does, with `secret` in place of `configMap` in each field's name. In this chapter you'll see that for yourself: create a Secret with a database username and password, and pass both to a Pod as environment variables, with `secretKeyRef`.

You'll also see where the values turn up once they're there. Some places hide them; others don't.

## Before you start

You only need a running cluster and this repository. The Pod is plain busybox, so there's nothing to fill in. Everything runs in `default`.

## 1. Create the Secret

There's no YAML for this Secret. It's made from the command line, so the password is never written to a file, let alone committed to Git, as [Introduction to Secrets](introduction-to-secrets.md#2-base64-isnt-encryption) advised:

```bash
kubectl create secret generic db-creds \
  --from-literal=username=db_user \
  --from-literal=password=db_pass
kubectl get secret db-creds
```

```text
secret/db-creds created
NAME       TYPE     DATA   AGE
db-creds   Opaque   2      4s
```

`generic` makes an `Opaque` Secret, and each `--from-literal` adds a key. `kubectl` does the base64 encoding itself, with no stray newline.

With a real password, mind two things about the command line. Your shell saves the password in its history; `--from-file` reads it from a file instead. And a real password often has characters the shell acts on, like `$`, `!`, or `&`: put it in single quotes, `--from-literal=password='p@$$w0rd!'`, or the shell changes it before `kubectl` sees it, with no error. `describe` below is a quick check: the size should match the password you meant.

`describe` shows what's in it, but not the values:

```bash
kubectl describe secret db-creds
```

```text
Name:         db-creds
Namespace:    default
Labels:       <none>
Annotations:  <none>

Type:  Opaque

Data
====
password:  7 bytes
username:  7 bytes
```

Compare that with [a ConfigMap's `describe`](configmaps-as-env-vars.md#1-the-configmap), which prints every value. `7 bytes` is `db_pass` exactly, no newline: a quick way to check for the `echo` trap.

## 2. Read it anyway

`describe` is careful. `get` isn't:

```bash
kubectl get secret db-creds -o yaml
```

```yaml
apiVersion: v1
data:
  password: ZGJfcGFzcw==
  username: ZGJfdXNlcg==
kind: Secret
metadata:
  creationTimestamp: "2026-11-30T10:00:00Z"
  name: db-creds
  namespace: default
  resourceVersion: "184213"
  uid: 7d4c2a9e-3b1f-4e8a-9c6d-2f5a8b1e0c43
type: Opaque
```

And base64 is one command away:

```bash
kubectl get secret db-creds -o jsonpath='{.data.password}' | base64 -d; echo
```

```text
db_pass
```

That's what "base64 isn't encryption" means in practice: whoever may `get` a Secret has its values. `describe` keeps them off the screen, and that's all it does.

## 3. Pass it to a Pod

[`demo-pod.yaml`](../../manifests/configmaps-secrets/demo-pod.yaml) sets two variables from the Secret:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: demo-pod
  labels:
    app: demo-pod
spec:
  containers:
    - name: busybox
      image: busybox:1.36
      command: ["sleep", "3600"]
      env:
        - name: DB_USER
          valueFrom:
            secretKeyRef:
              name: db-creds          # the Secret
              key: username           # the key in it
        - name: DB_PASSWORD
          valueFrom:
            secretKeyRef:
              name: db-creds
              key: password
      ...
```

It's [`configMapKeyRef`](configmaps-as-env-vars.md#2-one-key-configmapkeyref) with a different name: `name` at the top is the variable, and `secretKeyRef` says which Secret and which key. Here the names do differ: the keys are `username` and `password`, and the app expects `DB_USER` and `DB_PASSWORD`. That's the case for `secretKeyRef` over `envFrom`. With `envFrom.secretRef`, the variables would be called `username` and `password`, which hardly any app looks for.

```bash
kubectl apply -f manifests/configmaps-secrets/demo-pod.yaml
kubectl wait --for=condition=Ready pod/demo-pod --timeout=60s
kubectl exec demo-pod -- sh -c 'echo "user: $DB_USER, password: $DB_PASSWORD"'
```

```text
pod/demo-pod created
pod/demo-pod condition met
user: db_user, password: db_pass
```

The container has the plain values, decoded. The base64 is only in the API; the app never sees it, and doesn't need to decode anything.

## 4. Where the values show up

`describe pod` is as careful as `describe secret`:

```bash
kubectl describe pod demo-pod | grep -A2 'Environment:'
```

```text
    Environment:
      DB_USER:      <set to the key 'username' in secret 'db-creds'>  Optional: false
      DB_PASSWORD:  <set to the key 'password' in secret 'db-creds'>  Optional: false
```

Where each value comes from, but not the value. The Pod's spec only holds the reference, so `kubectl get pod demo-pod -o yaml` doesn't have it either.

Inside the container, though, it's an ordinary environment variable:

```bash
kubectl exec demo-pod -- env | grep DB_
```

```text
DB_USER=db_user
DB_PASSWORD=db_pass
```

Anyone allowed to `exec` into the Pod can read it like that. And the container's own processes don't even need to ask:

- **Every process inherits it.** Whatever the app starts, a shell script, a helper, a library's subprocess, gets `DB_PASSWORD` in its environment too, whether it needs it or not.
- **It ends up in output.** Error pages, crash reports, and debug endpoints often print the whole environment, and so does a stray `env` in a startup script. Those land in logs, which more people can read than Secrets.

None of that is Kubernetes' doing; it's how environment variables work. It's why [Introduction to Secrets](introduction-to-secrets.md#4-using-a-secret) prefers files, which the next chapter mounts.

The rest works as for ConfigMaps. A missing Secret or key stops the container with `CreateContainerConfigError`, unless the reference has `optional: true`. And the variables are fixed when the container starts, so a changed Secret doesn't reach it, as [with a ConfigMap](configmaps-as-env-vars.md#4-change-the-configmap). After changing a password, restart the Pods that use it.

## Clean up

```bash
kubectl delete -f manifests/configmaps-secrets/demo-pod.yaml
kubectl delete secret db-creds
```

`sleep` runs as PID 1 and doesn't handle `SIGTERM`, as in the volume chapters, so the Pod takes about 30 seconds to go.

## Best practices

- **Create Secrets from the command line or a secrets manager**, not from YAML in Git.
- **Use `secretKeyRef` to map a Secret's keys to the names the app expects.** `envFrom` would give it `username` and `password`.
- **Check sizes with `describe secret`.** One byte more than you expect is usually a newline.
- **Limit who can `get` Secrets and `exec` into Pods.** Either is enough to read the values.
- **Prefer files for anything sensitive.** An environment variable reaches every child process, and every dump of the environment.

---

[← Introduction to Secrets](introduction-to-secrets.md) · [↑ Contents](../../README.md) · [Mounting Secrets as Volumes →](secrets-as-volumes.md)
