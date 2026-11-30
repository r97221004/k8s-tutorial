# Creating the Headless Service and ConfigMaps

> Create the database's headless Service and its ConfigMaps.

---

The Secrets from [Creating Database Credentials](database-credentials.md) hold the passwords. Two more objects have to exist before MongoDB can start: the **headless Service** its StatefulSet will name, and a **ConfigMap** with the script that creates color-api's database user. Neither does anything on its own yet. In this chapter you'll create both, and read what each will do once MongoDB is running.

## Before you start

You need the two Secrets from [Creating Database Credentials](database-credentials.md). Check:

```bash
kubectl get secrets -l app=mongodb
```

```text
NAME                    TYPE     DATA   AGE
mongodb-colordb-creds   Opaque   2      5m
mongodb-root-creds      Opaque   2      5m
```

This chapter's manifests have nothing to fill in, so they're applied straight from the repository. Everything runs in `default`.

## 1. The headless Service

[`mongodb-svc.yaml`](../../manifests/project/mongodb-svc.yaml):

```yaml
apiVersion: v1
kind: Service
metadata:
  name: mongodb-svc
  labels:
    app: mongodb
spec:
  clusterIP: None                   # headless: DNS answers with the Pods' own IPs
  selector:
    app: mongodb
  ports:
    - port: 27017                   # MongoDB's port
      targetPort: 27017
```

It's [`color-svc`](../statefulsets/headless-services.md#1-a-service-with-no-ip) again, for MongoDB:

- **`clusterIP: None`** makes it headless. MongoDB's StatefulSet will name it in `serviceName`, and each of its Pods gets a DNS name of its own: the first, `mongodb-0` if the StatefulSet is called `mongodb`, becomes `mongodb-0.mongodb-svc`. That's how color-api will find the database: by a name that survives the Pod being replaced, as in [Headless Services](../statefulsets/headless-services.md#7-the-name-survives-the-pod).
- **`selector: app: mongodb`** picks the Pods. The StatefulSet's Pods will need that label.
- **`port` and `targetPort` are both `27017`**, MongoDB's own port. They have to match: as [Headless Services](../statefulsets/headless-services.md#6-the-port-is-the-pods) showed, nothing translates one into the other when DNS hands out the Pod's IP. Clients connect to `27017`, whatever `port` says.

The headless Service exists before the StatefulSet, as [the best practice](../statefulsets/headless-services.md#best-practices) said, so its Pods get their names from the start:

```bash
kubectl apply -f manifests/project/mongodb-svc.yaml
kubectl get service mongodb-svc
kubectl get endpoints mongodb-svc
```

```text
service/mongodb-svc created
NAME          TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)     AGE
mongodb-svc   ClusterIP   None         <none>        27017/TCP   2s
NAME          ENDPOINTS   AGE
mongodb-svc   <none>      2s
```

`CLUSTER-IP` is `None`, and there are no endpoints: no Pod has the label yet. That's expected, until the StatefulSet exists.

## 2. The script that creates color-api's user

[Creating Database Credentials](database-credentials.md#1-two-users-two-secrets) planned two users: the administrator, and `colordb_user` for color-api. The official `mongo` image can create both, the first time it starts:

- **The administrator** from two environment variables, `MONGO_INITDB_ROOT_USERNAME` and `MONGO_INITDB_ROOT_PASSWORD`. The image creates that user itself; no script needed.
- **Any other users** from scripts. Every `.js` or `.sh` file in `/docker-entrypoint-initdb.d` is run, in name order, logged in as the administrator.

So color-api's user needs a script, and a script is a file, which is what a ConfigMap volume provides, as in [Mounting ConfigMaps as Volumes](../configmaps-secrets/configmaps-as-volumes.md). [`mongodb-init-colordb.yaml`](../../manifests/project/mongodb-init-colordb.yaml) holds it, under one key, written over many lines with `|`:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: mongodb-init-colordb
  labels:
    app: mongodb
data:
  mongo-init.js: |
    const dbName = process.env.DB_NAME;
    const dbUser = process.env.DB_USER;
    const dbPassword = process.env.DB_PASSWORD;

    db = db.getSiblingDB(dbName);

    console.log(`INITIALIZING : ${dbName}`);
    console.log(`INITIALIZING : Creating user ${dbUser}`);

    db.createUser({
      user: dbUser,
      pwd: dbPassword,
      roles: [
        {
          role: 'readWrite',
          db: dbName
        }
      ]
    });

    console.log(`INITIALIZING : Success`);
```

It's JavaScript, run by `mongosh`, MongoDB's shell:

- **It reads three environment variables**: the database's name, and the user's name and password. The container that runs it has to set them. If `DB_USER` and `DB_PASSWORD` come from the `mongodb-colordb-creds` Secret, the password is never written into the script.
- **`db.getSiblingDB(dbName)`** switches to that database. In MongoDB, a database exists once something is written to it, so it doesn't have to be created first. Creating a user doesn't count: MongoDB keeps users in the `admin` database, in `system.users`. So after the script has run, `show dbs` still won't list `colordb`. It appears once color-api stores its first color. Don't take its absence as a sign the script failed; the logs are the place to check.
- **`db.createUser`** creates the user, with one role: **`readWrite` on that database only**. It can read and write `colordb`, and nothing else: it can't see other databases, or create users. That's the least privilege the last chapter planned, written down.
- **The `console.log` lines** end up in MongoDB's logs, so you can check the script ran.

That's why it's a ConfigMap, not a Secret: there's nothing secret in it. The passwords stay in the Secrets, and reach the script as environment variables.

One thing to know before you rely on it: **the image runs these scripts only once**, the first time it starts with an empty data directory. Every later start finds the data already there, and skips them. With the data on a PersistentVolume, that's even across Pod replacements. So changing this ConfigMap later changes nothing in a running database. To run the scripts again, the data has to go, and with it the claim.

Create it:

```bash
kubectl apply -f manifests/project/mongodb-init-colordb.yaml
kubectl get configmap mongodb-init-colordb
```

```text
configmap/mongodb-init-colordb created
NAME                   DATA   AGE
mongodb-init-colordb   1      2s
```

One key, `mongo-init.js`. Mounted into `/docker-entrypoint-initdb.d`, it'll be the file `/docker-entrypoint-initdb.d/mongo-init.js`.

## 3. Everything so far

Everything the project has made carries the label `app: mongodb`, so one selector lists it all:

```bash
kubectl get service,configmap,secret -l app=mongodb
```

```text
NAME                  TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)     AGE
service/mongodb-svc   ClusterIP   None         <none>        27017/TCP   1m

NAME                             DATA   AGE
configmap/mongodb-init-colordb   1      40s

NAME                           TYPE     DATA   AGE
secret/mongodb-colordb-creds   Opaque   2      6m
secret/mongodb-root-creds      Opaque   2      6m
```

What's missing is the thing that uses them all. [Creating the StatefulSet](creating-the-statefulset.md) writes it: Pods labeled `app: mongodb`, named in `mongodb-svc`, with the Secrets as environment variables and the script mounted where the image looks for it.

## Keep them

Don't delete anything: the next chapters use it all. [Project Wrap-Up and Clean-Up](wrap-up-and-clean-up.md) removes it.

## Best practices

- **Create the headless Service before the StatefulSet**, so its Pods have their DNS names from the start.
- **Keep `port` and `targetPort` the same on a headless Service.** Nothing translates between them.
- **Put initialization scripts in a ConfigMap, and the passwords they use in a Secret.** Pass the passwords as environment variables, so the script holds none.
- **Give each app's database user one role, on its own database.** `readWrite` is enough for an app that only stores data.
- **Remember that init scripts run once.** Changing them later does nothing to an existing database.

---

[← Creating Database Credentials](database-credentials.md) · [↑ Contents](../../README.md) · [Creating the StatefulSet →](creating-the-statefulset.md)
