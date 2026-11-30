# Creating Database Credentials

> Create the credentials the database and the app will use.

---

The project starts with the passwords, because everything else needs them. MongoDB needs them when it first starts, to create its users. color-api needs them later, to log in. In this chapter you'll create them as two Secrets, before there's anything to use them.

## Before you start

You need a running cluster; the [Project Overview](project-overview.md#before-you-start) checks cover the rest of the project. Everything runs in `default`.

## 1. Two users, two Secrets

MongoDB will have two users:

| Secret | Username | Password | For |
|---|---|---|---|
| `mongodb-root-creds` | `root_user` | `root_password` | MongoDB's administrator. It can do anything, in any database |
| `mongodb-colordb-creds` | `colordb_user` | `colordb_password` | color-api's user, for its own database, `colordb` |

Why not one? Because color-api doesn't need to administer MongoDB, only to read and write its colors. If color-api logged in as the administrator, a bug in it, or someone who got hold of its password, could do anything to every database. With its own user, the damage stops at `colordb`. That's **least privilege**, the same idea as the [RBAC advice](../configmaps-secrets/introduction-to-secrets.md#2-base64-isnt-encryption) for Secrets themselves, applied inside the database.

Two Secrets, rather than one with four keys, for the same reason: each Pod can be given only the Secret it needs. color-api only needs its own.

These are lab passwords, readable in this page. For a real database, use long random ones; section 4 shows how.

## 2. Create them

As in [Passing Secrets as Environment Variables](../configmaps-secrets/secrets-as-env-vars.md#1-create-the-secret), from the command line, so that outside a lab, the passwords never land in a file:

```bash
kubectl create secret generic mongodb-root-creds \
  --from-literal=username=root_user \
  --from-literal=password=root_password
kubectl create secret generic mongodb-colordb-creds \
  --from-literal=username=colordb_user \
  --from-literal=password=colordb_password
```

```text
secret/mongodb-root-creds created
secret/mongodb-colordb-creds created
```

The keys are `username` and `password` in both, so whatever reads them can use the same two names, whichever Secret it's given.

Then label them, like the rest of the project's objects will be, with `app: mongodb`. `kubectl create secret` has no option for labels, so it's a second step:

```bash
kubectl label secret mongodb-root-creds mongodb-colordb-creds app=mongodb
```

```text
secret/mongodb-root-creds labeled
secret/mongodb-colordb-creds labeled
```

The label lets you find, and later delete, everything the project made with one selector, as in [Labels and Selectors](../labels-namespaces/labels-selectors.md).

> **A shortcut, for this lab only.** So you can recreate the project quickly, the repository also has both Secrets as YAML: [`mongodb-root-creds.yaml`](../../manifests/project/mongodb-root-creds.yaml) and [`mongodb-colordb-creds.yaml`](../../manifests/project/mongodb-colordb-creds.yaml), labels included. `kubectl apply -f` on them gives the same result as the commands above. They're only there because these passwords are throwaway lab values, printed on this page anyway. For anything real, create Secrets from the command line, as above; section 4 explains why.

## 3. Check them

```bash
kubectl get secrets -l app=mongodb
kubectl describe secrets -l app=mongodb | grep -E '^Name:|bytes'
```

```text
NAME                    TYPE     DATA   AGE
mongodb-colordb-creds   Opaque   2      20s
mongodb-root-creds      Opaque   2      21s
Name:         mongodb-colordb-creds
password:  16 bytes
username:  12 bytes
Name:         mongodb-root-creds
password:  13 bytes
username:  9 bytes
```

Count them: `colordb_password` is 16 characters, `colordb_user` 12, `root_password` 13, `root_user` 9. No byte too many, so no stray newline, the [trap](../configmaps-secrets/introduction-to-secrets.md#1-what-a-secret-looks-like) that a hand-encoded value can fall into. And one decoded, to be sure:

```bash
kubectl get secret mongodb-colordb-creds -o jsonpath='{.data.username}' | base64 -d; echo
```

```text
colordb_user
```

## 4. Why not a YAML file?

You'll often see Secrets written as manifests, like this one:

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: mongodb-colordb-creds
  labels:
    app: mongodb
type: Opaque
data:
  username: Y29sb3JkYl91c2Vy          # colordb_user
  password: Y29sb3JkYl9wYXNzd29yZA==  # colordb_password
```

It creates the same Secret. But it's a password in a file, bound for Git, and the comments, written so a person can tell what the values are, give away even the little that base64 hid. That's what [Introduction to Secrets](../configmaps-secrets/introduction-to-secrets.md#2-base64-isnt-encryption) warned against. Outside a lab, the rest of a project's manifests go in Git, and its Secrets stay out. This repository's two Secret files are the lab shortcut from section 2, not the pattern to copy.

The command line also makes random passwords easy. When everything that needs a password reads it from the Secret, nobody has to know it, let alone type it:

```bash
# Not for this project, whose outputs use the lab passwords above:
kubectl create secret generic example-creds \
  --from-literal=username=colordb_user \
  --from-literal=password="$(openssl rand -base64 24)"
```

## Keep them

Don't delete the Secrets: the rest of the project uses them. [Project Wrap-Up and Clean-Up](wrap-up-and-clean-up.md) removes them with everything else.

## Best practices

- **Give each app its own database user**, with access to its own database only. Keep the administrator's password away from apps.
- **One Secret per user**, so each Pod gets only the credentials it needs.
- **Use the same key names in similar Secrets**, like `username` and `password`, so the manifests that read them look alike.
- **Create Secrets from the command line or a secrets manager**, not from YAML in Git, and never with the plain values in comments.
- **Use random passwords** where nobody needs to type them.

---

[← Project Overview](project-overview.md) · [↑ Contents](../../README.md) · [Creating the Headless Service and ConfigMaps →](headless-service-and-configmaps.md)
