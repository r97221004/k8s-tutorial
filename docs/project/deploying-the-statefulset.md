# Deploying and Validating the StatefulSet

> Deploy the database, and check that it works.

---

[Creating the StatefulSet](creating-the-statefulset.md) wrote `mongodb-ss.yaml` and checked it with a dry run. In this chapter you'll create it for real, and then check, one layer at a time, that everything the last three chapters set up actually happened: the volume, the init script, the DNS name, the memory limit, and the two users with exactly the rights they were planned to have.

## Before you start

You need the Service, the ConfigMap, and the Secrets from the last chapters:

```bash
kubectl get service,configmap,secret -l app=mongodb
```

```text
NAME                  TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)     AGE
service/mongodb-svc   ClusterIP   None         <none>        27017/TCP   10m

NAME                             DATA   AGE
configmap/mongodb-init-colordb   1      10m

NAME                           TYPE     DATA   AGE
secret/mongodb-colordb-creds   Opaque   2      15m
secret/mongodb-root-creds      Opaque   2      15m
```

The manifest has nothing to fill in, so it's applied straight from the repository. Everything runs in `default`.

## 1. Create it

```bash
kubectl apply -f manifests/project/mongodb-ss.yaml
kubectl rollout status statefulset/mongodb-ss --timeout=180s
```

```text
statefulset.apps/mongodb-ss created
Waiting for 1 pods to be ready...
statefulset rolling update complete 1 pods at revision mongodb-ss-7b9c6d5f4c...
```

The first time, this takes a while: the node pulls `mongo:8.0.0`, several hundred MB, and `local-path` makes the volume before the Pod can start. Then look at what was made:

```bash
kubectl get statefulset,pods,pvc -l app=mongodb
```

```text
NAME                          READY   AGE
statefulset.apps/mongodb-ss   1/1     1m

NAME               READY   STATUS    RESTARTS   AGE
pod/mongodb-ss-0   1/1     Running   0          1m

NAME                                              STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   AGE
persistentvolumeclaim/mongodb-data-mongodb-ss-0   Bound    pvc-3f6c2a1e-8d4b-4c7a-9e21-5b0d7f9a8c34   1Gi        RWO            local-path     1m
```

The names [the last chapter](creating-the-statefulset.md#4-the-claim-template) predicted: the Pod `mongodb-ss-0`, and the claim `mongodb-data-mongodb-ss-0`, `Bound` to a volume `local-path` made for it. The claim carries the label too: a claim template's claims get the labels of the Pods' selector, so `-l app=mongodb` finds them.

`1/1` ready only means the container is running: the StatefulSet has no probes, so Kubernetes can't tell whether MongoDB is accepting connections. That's what the logs are for.

## 2. Did the init script run?

The [`console.log` lines](headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user) in `mongo-init.js` all start with `INITIALIZING`. The image also logs each script it runs:

```bash
kubectl logs mongodb-ss-0 | grep -E 'docker-entrypoint-initdb.d|INITIALIZING'
```

```text
/usr/local/bin/docker-entrypoint.sh: running /docker-entrypoint-initdb.d/mongo-init.js
INITIALIZING : colordb
INITIALIZING : Creating user colordb_user
INITIALIZING : Success
```

All three lines, so the script found its environment variables, and `createUser` didn't throw. If it had, `Success` would be missing, and the error would be in the full logs just above.

The rest of the logs are MongoDB's own, one JSON object per line. On the first start, the image runs a temporary MongoDB, listening only inside the Pod, creates the users, stops it, and starts the real one. So wait until the `Success` line is there before connecting, or you might reach the temporary one, and give the real one a few seconds more to start. If mongosh in section 4 says the connection was refused, that's the gap: wait a moment and run it again.

## 3. Can the database be found by name?

color-api will reach MongoDB as `mongodb-ss-0.mongodb-svc`. The headless Service now has an endpoint, the Pod's IP:

```bash
kubectl get pod mongodb-ss-0 -o wide
kubectl get endpoints mongodb-svc
```

```text
NAME           READY   STATUS    RESTARTS   AGE   IP            NODE     NOMINATED NODE   READINESS GATES
mongodb-ss-0   1/1     Running   0          2m    10.244.0.71   node-1   <none>           <none>
NAME          ENDPOINTS           AGE
mongodb-svc   10.244.0.71:27017   15m
```

And DNS answers with it. As in [Headless Services](../statefulsets/headless-services.md#5-each-pods-own-name), names only resolve inside Pods, so ask from a throwaway busybox Pod, deleted as soon as it exits:

```bash
kubectl run dns-check --image=busybox:1.36 --rm -it --restart=Never -- \
  nslookup mongodb-ss-0.mongodb-svc.default.svc.cluster.local
```

```text
Server:		10.96.0.10
Address:	10.96.0.10:53

Name:	mongodb-ss-0.mongodb-svc.default.svc.cluster.local
Address: 10.244.0.71

pod "dns-check" deleted
```

The Pod's IP, under the name color-api will use.

## 4. Log in as the administrator

The image includes `mongosh`, MongoDB's shell, so you can run it in the Pod:

```bash
kubectl exec -it mongodb-ss-0 -- mongosh
```

```text
Current Mongosh Log ID: 66ef19faf27527a6eb1681ec
Connecting to:          mongodb://127.0.0.1:27017/?directConnection=true&serverSelectionTimeoutMS=2000&appName=mongosh+2.3.1
Using MongoDB:          8.0.0
Using Mongosh:          2.3.1
...
test>
```

It connects, but as nobody. Because the image created an administrator, MongoDB has access control on, and an unauthenticated connection can't do anything:

```text
test> show dbs
MongoServerError[Unauthorized]: Command listDatabases requires authentication
```

That's the first check passed: the database isn't open to anyone who can reach it. Log in as the administrator. Its user lives in the `admin` database, so switch there first:

```text
test> use admin
switched to db admin
admin> db.auth('root_user', 'root_password')
{ ok: 1 }
admin> show dbs
admin   100.00 KiB
config   12.00 KiB
local    72.00 KiB
```

`{ ok: 1 }` means the password from `mongodb-root-creds` worked. And as [predicted](headless-service-and-configmaps.md#2-the-script-that-creates-color-apis-user), `colordb` isn't listed: the script created a user for it, but nothing is stored in it yet. `admin`, `config`, and `local` are MongoDB's own.

While you're the administrator, check the cache size [the last chapter](creating-the-statefulset.md#3-two-volumes) worked out from the `1Gi` limit:

```text
admin> db.serverStatus().wiredTiger.cache['maximum bytes configured']
268435456
```

268,435,456 bytes is 256 MB: the minimum, as predicted. MongoDB read the container's limit, not the node's 4 GB.

Typing a password into `db.auth` puts it on the screen, in your terminal's scrollback, and in any screen share or recording. Here it's a lab password, printed on the page anyway. With a real one, use `db.auth('root_user', passwordPrompt())`, and mongosh asks for it without echoing it.

## 5. Log in as color-api's user

Now the user color-api will have. The script created it in `colordb`, so that's the database to authenticate against:

```text
admin> use colordb
switched to db colordb
colordb> db.auth('colordb_user', 'colordb_password')
{ ok: 1 }
```

A connection is logged in as one user at a time, so from here on, this shell is `colordb_user`, not the administrator. Write something, and read it back:

```text
colordb> db.testCollection.insertOne({hello: 'world'})
{
  acknowledged: true,
  insertedId: ObjectId('66ef1aa9f27527a6eb1681ed')
}
colordb> db.testCollection.find()
[ { _id: ObjectId('66ef1aa9f27527a6eb1681ed'), hello: 'world' } ]
```

`testCollection` didn't exist; MongoDB created it, and `colordb` with it, on the first insert. That's the `readWrite` role at work.

## 6. And nothing else

The other half of the plan: `colordb_user` should be able to touch `colordb`, and nothing else. Try another database:

```text
colordb> use someotherdb
switched to db someotherdb
someotherdb> db.testCollection.insertOne({hello: 'world'})
MongoServerError[Unauthorized]: not authorized on someotherdb to execute command { insert: "testCollection", documents: [ { hello: "world", _id: ObjectId('66ef1afaf27527a6eb1681ee') } ], ordered: true, lsid: { id: UUID("ce8aee7a-35c9-4770-9b4c-4d3d2c2542f9") }, $db: "someotherdb" }
```

Refused. `use someotherdb` itself worked, because switching is only a shell setting; the write is what needs a role, and `colordb_user` has none on `someotherdb`. That's the [least privilege](database-credentials.md#1-two-users-two-secrets) from the first chapter, enforced by the database itself. It also shows the second `db.auth` really did replace the first: the administrator could have written there.

Clean up the test data, so `colordb` holds only what color-api will write:

```text
someotherdb> use colordb
switched to db colordb
colordb> db.testCollection.drop()
true
colordb> exit
```

With its only collection gone, `colordb` disappears from `show dbs` again, until color-api stores its first color.

## 7. What you've checked

| Check | How | Shows |
|---|---|---|
| The StatefulSet, Pod, and claim exist | `kubectl get statefulset,pods,pvc` | The claim template made `mongodb-data-mongodb-ss-0`, and `local-path` bound it |
| The init script ran | `kubectl logs`, the `INITIALIZING` lines | The ConfigMap was mounted, and the script read its environment variables |
| The name resolves | `nslookup` from a busybox Pod | `mongodb-ss-0.mongodb-svc` reaches the Pod, as color-api will need |
| Access control is on | `show dbs` without logging in | Nobody gets in without a password |
| The administrator works | `db.auth` in `admin` | `mongodb-root-creds` reached the image |
| The memory limit sized the cache | `db.serverStatus().wiredTiger.cache` | 256 MB, from the `1Gi` limit |
| color-api's user can read and write `colordb` | `db.auth` in `colordb`, then insert and find | `mongodb-colordb-creds` reached the script, and the role is right |
| …and nothing else | Insert into `someotherdb` | The role is limited to `colordb` |

Every one of these can go wrong without the others: a missing key in a Secret, a ConfigMap mounted at the wrong path, a script that ran but failed halfway. Checking them now, while MongoDB is the only moving part, is much easier than finding out later from color-api's errors.

## Keep it running

Don't delete anything: [Testing Scaling the StatefulSet](scaling-the-statefulset.md) scales this StatefulSet, and color-api `2.0.0` uses it. [Project Wrap-Up and Clean-Up](wrap-up-and-clean-up.md) removes it.

## Best practices

- **Read the init logs after the first start.** An init script that failed doesn't stop the container; the logs are the only sign.
- **Check access control from an unauthenticated connection.** If `show dbs` works without a password, the database is open.
- **Test each user's rights, both ways**: what it should be able to do, and what it shouldn't.
- **Don't type real passwords where they're shown.** Use `passwordPrompt()` in mongosh.
- **Clean up test data**, so the app starts from the database it expects.

---

[← Creating the StatefulSet](creating-the-statefulset.md) · [↑ Contents](../../README.md) · [Testing Scaling the StatefulSet →](scaling-the-statefulset.md)
