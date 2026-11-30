# Introduction to Secrets

> How Secrets differ from ConfigMaps, and why base64 isn't encryption.

---

[Introduction to ConfigMaps](introduction-to-configmaps.md#1-what-a-configmap-holds) said to keep passwords and keys out of ConfigMaps: anyone who can read a ConfigMap sees its values in plain text. They still have to reach the app somehow, and baking them into the image or the code is worse. A **Secret** is the object for them.

From the Pod's side, a Secret works just like a ConfigMap: key-value pairs, passed in as environment variables or mounted as files. The differences are in how Kubernetes treats it: who may read it, where its files are kept, and how carefully it's shown. And one thing that isn't a difference at all, though it looks like one: base64.

This chapter explains what a Secret is, and isn't. The next two pass one to a Pod, both ways.

## Before you start

You only need a running cluster, and a shell with `base64`, which the node has. This chapter only looks; it doesn't create anything.

## 1. What a Secret looks like

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: db-secret
type: Opaque
data:
  username: ZGJfdXNlcg==
  password: ZGJfcGFzcw==
```

It's a ConfigMap with two changes:

- **`type`** says what kind of Secret it is. `Opaque`, the default, means "any keys, any values": Kubernetes doesn't check what's in it. Section 5 has the other types.
- **The values in `data` are base64-encoded.** That's so a Secret can hold anything, binary keys and certificates included, as text in YAML and JSON.

Decode them, and there they are:

```bash
echo ZGJfdXNlcg== | base64 -d; echo
echo ZGJfcGFzcw== | base64 -d; echo
```

```text
db_user
db_pass
```

(The `echo` after each adds a line break, since the values don't end with one.)

Encoding a value has a trap. `echo` adds a line break, and `base64` encodes it with the rest:

```bash
echo db_user | base64         # wrong: encodes "db_user\n"
echo -n db_user | base64      # right: -n leaves the line break out
```

```text
ZGJfdXNlcgo=
ZGJfdXNlcg==
```

`ZGJfdXNlcgo=` decodes to `db_user` plus a newline, and an app given that as a username fails to log in, with a password that looks right in every log. It's an easy mistake to make, and a hard one to spot: the two differ only near the end.

You can skip the encoding altogether. **`stringData`** takes plain values, and the API server encodes them when the Secret is saved:

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: db-secret
type: Opaque
stringData:
  username: db_user
  password: db_pass
```

Read it back, and it has `data` with the base64 values, like the first one. `kubectl create secret generic db-secret --from-literal=username=db_user` does the encoding for you too.

## 2. base64 isn't encryption

base64 is a way of writing bytes as text. Anyone can reverse it, as you just did, without a key. It hides a password from someone glancing at a screen, and that's all.

So who can see a Secret's values?

- **Anyone allowed to read Secrets** in its namespace: `kubectl get secret db-secret -o yaml` prints `data`, and `base64 -d` does the rest.
- **Anyone who can create Pods** in its namespace. They can't read the Secret through the API, perhaps, but they can start a Pod that mounts it, and read the files. That's the caveat in [Introduction to ConfigMaps](introduction-to-configmaps.md#6-where-settings-can-live).
- **Anyone with access to etcd**, or its backups. By default, the API server stores Secrets there unencrypted, like every other object. **Encryption at rest** changes that: given an encryption configuration, the API server encrypts Secrets before writing them to etcd. On a kubeadm cluster, that's a file on the control-plane node and a flag on the API server's static Pod, `--encryption-provider-config`. It isn't set up by default.
- **Anyone who can read the manifest.** A Secret's YAML in Git is the password in Git, with base64 for decoration. Keep Secret manifests out of the repository, or use a tool built to store them encrypted.

The main protection is **RBAC**: give read access to Secrets only to the people and apps that need it, and only in their namespace. [Security Basics](../running-and-operating/security-basics.md#secrets-depend-on-access-control) checks who can.

## 3. What Kubernetes does differently

If base64 isn't the protection, what makes a Secret better than a ConfigMap? Kubernetes handles it with more care:

- **A separate permission.** Reading Secrets is its own permission in RBAC, apart from ConfigMaps. A team can be given every ConfigMap in a namespace, and none of its Secrets.
- **Only to the nodes that need it.** A node's kubelet can only read the Secrets that the Pods on that node use. A node that's broken into doesn't hand over every Secret in the cluster.
- **Kept in memory on the node.** A Secret volume is a tmpfs, so its files never touch the node's disk, unlike [a ConfigMap's](configmaps-as-volumes.md#3-the-files). They're gone when the Pod is.
- **Not printed by `describe`.** `kubectl describe secret` lists each key with its size, like `password: 7 bytes`, never the value. A screen share or a pasted log is less likely to leak it.

None of that stops someone with the right permissions. It narrows down who has them, and where the values can turn up.

## 4. Using a Secret

Exactly like a ConfigMap, with `secret` in place of `configMap` in each field's name:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secret-env-demo
spec:
  containers:
    - name: my-app
      image: <my-app-image>
      env:
        - name: DB_USER
          valueFrom:
            secretKeyRef:
              name: db-secret
              key: username
```

| | ConfigMap | Secret |
|---|---|---|
| One key, as a variable | `configMapKeyRef` | `secretKeyRef` |
| Every key, as variables | `envFrom.configMapRef` | `envFrom.secretRef` |
| Every key, as files | `volumes[].configMap.name` | `volumes[].secret.secretName` |

Note the last row: a Secret volume names it with `secretName`, not `name`. Otherwise, everything from the last four chapters carries over: `optional`, `items`, `defaultMode`, `subPath` and its trap, and the difference between variables, which are fixed at start, and files, which follow changes. So does [`immutable`](introduction-to-configmaps.md#4-immutable-configmaps), which suits Secrets well: a rotated password is often a new Secret, like `db-secret-v2`, rather than an edit to the old one.

One more reason to prefer files for Secrets: an environment variable is easy to leak. Every process the app starts inherits it, and a crash report or a debug page may print the whole environment. A file is read only when the app opens it. [Passing Secrets as Environment Variables](secrets-as-env-vars.md) and [Mounting Secrets as Volumes](secrets-as-volumes.md) show both.

## 5. Types of Secrets

`Opaque` is for anything. The other types are for one particular use each, and the API server checks that they have the keys that use needs:

| Type | Holds | Used by |
|---|---|---|
| `Opaque` | Any keys | Your apps: passwords, API keys |
| `kubernetes.io/tls` | `tls.crt` and `tls.key` | [Ingress](../networking/ingress.md), to serve HTTPS |
| `kubernetes.io/dockerconfigjson` | `.dockerconfigjson`, registry logins | Pods' `imagePullSecrets`, to pull from a private registry |
| `kubernetes.io/basic-auth` | `username` and `password` | Apps that want those two, by those names |
| `kubernetes.io/ssh-auth` | `ssh-privatekey` | Apps that use SSH, like a Git sync |
| `kubernetes.io/service-account-token` | A ServiceAccount's token | Older clusters; see below |

`kubectl create secret` has a subcommand for the three you'll use most:

```bash
kubectl create secret --help | grep -A4 'Available Commands'
```

```text
Available Commands:
  docker-registry   Create a secret for use with a Docker registry
  generic           Create a secret from a local file, directory, or literal value
  tls               Create a TLS secret
```

`generic` makes an `Opaque` Secret.

## 6. The Secrets you already have

Look for Secrets in every namespace:

```bash
kubectl get secrets -A
```

```text
No resources found
```

Probably none. kubeadm made one when it built the cluster, a `bootstrap-token-…` in `kube-system` for joining nodes, but it expires after a day, and is deleted. If your cluster is younger than that, you'll see it.

It wasn't always this empty. Before Kubernetes 1.24, every ServiceAccount got a token stored in a `service-account-token` Secret, which never expired. Now a Pod's token is made on demand, expires, and is mounted through the `kube-api-access-…` volume from [Introduction to Volumes](../volumes/introduction-to-volumes.md#4-volumes-you-already-have), with no Secret behind it.

## 7. Beyond the built-in Secret

Encryption at rest and RBAC make Secrets reasonably safe inside the cluster. Many teams go further and keep the values out of the cluster altogether, in a **secrets manager**, like AWS Secrets Manager, Azure Key Vault, Google Secret Manager, or HashiCorp Vault. The manager stores, encrypts, rotates, and audits them. Something in the cluster fetches them:

- The **External Secrets Operator** copies values from the manager into ordinary Secrets, and keeps them in sync. Apps use them as in this chapter.
- The **Secrets Store CSI Driver** mounts values from the manager straight into Pods as files, as a volume.

Managed Kubernetes services usually integrate with their cloud's manager. Either way, there's also nothing secret left to commit to Git: the manifests only name the secrets, not their values.

## 8. ConfigMap or Secret?

| | ConfigMap | Secret |
|---|---|---|
| For | Settings: URLs, log levels, config files | Passwords, tokens, keys, certificates |
| Values in `data` | Plain text | base64 (or plain, in `stringData`) |
| Permission to read | ConfigMaps | Secrets, granted separately |
| Volume on the node | On disk | In memory (tmpfs) |
| `kubectl describe` | Shows the values | Shows only sizes |
| Size limit | 1MiB | 1MiB |
| Encrypted in etcd | Not by default | Only with encryption at rest configured |

If a value would hurt in the wrong hands, it's a Secret. Everything else is a ConfigMap.

## Best practices

- **Put credentials in Secrets, never in ConfigMaps, images, or code.**
- **Encode with `echo -n`, or use `stringData`.** A stray newline in a password is a long debugging session.
- **Don't commit Secret manifests to Git.** Create them from the command line, or use a tool that stores them encrypted, or a secrets manager.
- **Limit who can read Secrets, and who can create Pods**, with RBAC, per namespace. Either one is enough to see the values.
- **Turn on encryption at rest** for any cluster that holds real secrets.
- **Prefer mounting Secrets as files** over environment variables. Files leak less easily.

---

[← Mounting ConfigMaps as Volumes](configmaps-as-volumes.md) · [↑ Contents](../../README.md) · [Passing Secrets as Environment Variables →](secrets-as-env-vars.md)
