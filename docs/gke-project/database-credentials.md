# Creating Database Credentials for MongoDB

> Create MongoDB's credentials on GKE.

---

The app comes next, and as in [Part 12](../project/database-credentials.md), it starts with the passwords. The same two Secrets, `mongodb-root-creds` and `mongodb-colordb-creds`, but twice now: once in a `dev` namespace, once in `prod`, each with its own passwords. And instead of `kubectl create secret`, they're made by **Kustomize**, the tool the rest of the project uses to configure the two environments. In this chapter, you'll create the two namespaces, write the passwords to local files that stay out of Git, and let Kustomize turn them into Secrets.

## Before you start

You need `kubectl` pointed at `demo-cluster`, from [Connecting kubectl and GKE](connecting-kubectl.md), and `openssl`, for random passwords. macOS and Ubuntu have it already.

```bash
kubectl config current-context
```

```text
gke_color-api-gke-482910_asia-east1_demo-cluster
```

The nginx from [Deploying an Nginx-based Website](nginx-website.md) should be gone, as its clean-up section said. Commands run from the repository's root.

## 1. The namespaces

[`namespaces/dev.yaml`](../../manifests/gke-project/namespaces/dev.yaml) and [`namespaces/prod.yaml`](../../manifests/gke-project/namespaces/prod.yaml) are as short as manifests get:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: dev
```

`prod.yaml` is the same, with `name: prod`. Everything from here on lives in one of the two, as in [GKE Project Overview](project-overview.md#2-the-picture). Apply the folder:

```bash
kubectl apply -f manifests/gke-project/namespaces/
```

```text
namespace/dev created
namespace/prod created
```

## 2. Kustomize, in brief

**Kustomize** builds manifests from a folder, described by a file called `kustomization.yaml`. It's built into `kubectl`: `kubectl apply -k <folder>` builds the folder's objects and applies them, as `-f` applies files. Later chapters use it for what it's best known for: one set of base manifests, and a small set of changes per environment. This chapter uses one feature only, **generators**: Kustomize can create ConfigMaps and Secrets from files, so the values live in plain files rather than in YAML.

The project keeps what both environments share, but with different values, in [`shared-config/`](../../manifests/gke-project/shared-config/), one folder per environment:

```text
manifests/gke-project/
├── namespaces/
│   ├── dev.yaml
│   └── prod.yaml
└── shared-config/
    ├── dev/
    │   ├── kustomization.yaml
    │   ├── .env.root-creds.dev       ← you create these four,
    │   └── .env.colordb-creds.dev      and Git ignores them
    └── prod/
        ├── kustomization.yaml
        ├── .env.root-creds.prod
        └── .env.colordb-creds.prod
```

## 3. The kustomization

[`shared-config/dev/kustomization.yaml`](../../manifests/gke-project/shared-config/dev/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

namespace: dev    # every object generated here goes in dev

labels:
  - pairs:
      app: mongodb    # on every object here, as in Part 12

generatorOptions:
  disableNameSuffixHash: true    # keep the names stable: other folders refer to them

secretGenerator:
  - name: mongodb-root-creds
    envs:
      - .env.root-creds.dev    # not in Git: you create it
  - name: mongodb-colordb-creds
    envs:
      - .env.colordb-creds.dev
```

- **`apiVersion` and `kind`** look like a Kubernetes object's, but a `Kustomization` is never sent to the cluster. It's instructions for Kustomize.
- **`namespace: dev`** puts every object the folder produces in `dev`, without a `namespace` in each.
- **`labels`** adds `app: mongodb` to every object the folder produces, as Part 12 labelled its Secrets by hand, so `-l app=mongodb` finds them.
- **`secretGenerator`** makes one Secret per entry. `envs` names a file of `key=value` lines, and each line becomes a key of the Secret, like `kubectl create secret generic --from-env-file`.
- **`disableNameSuffixHash: true`** keeps the names as written. By default, Kustomize adds a hash of the contents to a generated name, like `mongodb-root-creds-7k2h9c4m5t`, and rewrites references to it, in the same kustomization, to match. That's useful, because a changed password gets a new name, and the Pods that use it roll out again. But MongoDB's StatefulSet and color-api will live in other folders, which Kustomize can't rewrite. They need a name that doesn't change: `mongodb-root-creds`, as in Part 12.

[`shared-config/prod/kustomization.yaml`](../../manifests/gke-project/shared-config/prod/kustomization.yaml) is the same, with `prod` in place of `dev`: its namespace, and its own `.prod` files.

## 4. The passwords

Each `.env` file holds one user's credentials, with the same keys as in Part 12, `username` and `password`:

```text
username=colordb_user
password=<a random password>
```

The usernames stay as in Part 12, `root_user` and `colordb_user`. The passwords don't. In Part 12, the database ran on your own VM, and `root_password` was printed on the page. This one runs in the cloud, so each environment gets its own random passwords, which nobody has to know.

Create the four files:

```bash
(
  cd manifests/gke-project/shared-config
  for env in dev prod; do
    for user in root colordb; do
      file="$env/.env.$user-creds.$env"
      [ -e "$file" ] && continue    # never replace a password that's already in use
      printf 'username=%s_user\npassword=%s\n' "$user" "$(openssl rand -hex 16)" > "$file"
    done
  done
)
```

The parentheses run it in a subshell, so the `cd` doesn't change your own directory. The loops write each file, `dev/.env.root-creds.dev` and so on, with `root_user` or `colordb_user`, and a new password.

**Create the passwords once.** MongoDB reads them only on its first start, to create its users, as in [Part 12](../project/headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user). After that, they're in the database. Write new ones to the files, and apply them, and the Secrets change, but MongoDB's users don't: color-api would log in with a password the database has never seen. That's why the loop skips any file that already exists, so running it again is safe.

Each password is 32 random hexadecimal characters: `0` to `9`, and `a` to `f`. Hex, rather than `openssl rand -base64`, because color-api puts its password into a URL, `mongodb://user:password@host/...`, as in [Deploying the New Color API Version](../project/deploying-color-api-v2.md#2-the-connection-string-from-five-variables). Base64 can contain `/` and `+`, which mean something in a URL, and would break it.

**These files stay out of Git.** The repository's `.gitignore` ignores `.env.*` in `shared-config/`, so `git status` doesn't show them. That's the point of keeping the values in separate files: the `kustomization.yaml` is safe to commit, and the passwords aren't in it. Keep the files, though: without them, the folder can't be applied again. If you lose them while the Secrets still exist, the cluster still has the values, and `kubectl get secret -o jsonpath` gets them back.

Google Cloud has a service for this, too: **Secret Manager**, which stores secrets outside the cluster, and can pass them in. It takes more Google Cloud setup, so this project doesn't use it. If you know Google Cloud well, it's worth exploring; the Kubernetes side, a Secret that Pods read, stays much the same.

## 5. Apply them

To see what Kustomize builds, without applying it, `kubectl kustomize manifests/gke-project/shared-config/dev` prints it. That output includes the passwords, base64-encoded, so don't share it.

Apply both folders:

```bash
kubectl apply -k manifests/gke-project/shared-config/dev
kubectl apply -k manifests/gke-project/shared-config/prod
```

```text
secret/mongodb-colordb-creds created
secret/mongodb-root-creds created
secret/mongodb-colordb-creds created
secret/mongodb-root-creds created
```

The same names twice: they're different Secrets, in different namespaces.

## 6. Check them

```bash
kubectl get secrets -n dev -l app=mongodb
kubectl get secrets -n prod -l app=mongodb
```

```text
NAME                    TYPE     DATA   AGE
mongodb-colordb-creds   Opaque   2      15s
mongodb-root-creds      Opaque   2      15s
NAME                    TYPE     DATA   AGE
mongodb-colordb-creds   Opaque   2      12s
mongodb-root-creds      Opaque   2      12s
```

The names have no hash suffix, and each has two keys. Check one username, and that the two environments' passwords differ:

```bash
kubectl get secret mongodb-colordb-creds -n dev -o jsonpath='{.data.username}' | base64 -d; echo
for ns in dev prod; do
  kubectl get secret mongodb-colordb-creds -n "$ns" -o jsonpath='{.data.password}' | base64 -d | cut -c1-6
done
```

```text
colordb_user
3f9a1c
b72e05
```

Only the first few characters of each password, but enough to see that they're different. Yours will be, too.

## Keep them

Don't delete the Secrets or the files: the rest of the project uses them. [Project Cleanup](project-cleanup.md) removes the Secrets with everything else.

## Best practices

- **Give each environment its own namespace, and its own passwords.** A password from dev should never open prod.
- **Generate passwords**, rather than choosing them, and only from characters that are safe where they're used.
- **Keep secret values in files Git ignores**, and only the instructions for using them, like `kustomization.yaml`, in Git.
- **Disable the name hash only when you must**, for names other folders refer to. Without it, a changed Secret doesn't roll out its Pods by itself.
- **Consider a secrets manager**, like Secret Manager, for anything real.

---

[← Exploring API Resources in GKE](api-resources.md) · [↑ Contents](../../README.md) · [Deploying the MongoDB StatefulSet, Part 1 →](mongodb-statefulset-1.md)
