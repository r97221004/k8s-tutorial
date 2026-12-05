# Project Wrap-Up and Clean-Up

> Look back at the project, and remove everything it created.

---

The project is complete. MongoDB runs as a StatefulSet. color-api `2.0.0` stores its colors there, and the colors survived the database's Pod being replaced. In this chapter, you'll put steady traffic on it with the traffic generator from [Part 6](../services/traffic-generator.md), and change a color while that traffic runs. Then you'll look back at what you built, and delete all of it.

## Before you start

You need everything from [Deploying the New Color API Version](deploying-color-api-v2.md), still running:

```bash
kubectl get deployment,statefulset,service -l 'app in (color-api, mongodb)'
```

```text
NAME                        READY   UP-TO-DATE   AVAILABLE   AGE
deployment.apps/color-api   2/2     2            2           40m

NAME                          READY   AGE
statefulset.apps/mongodb-ss   1/1     2h

NAME                  TYPE        CLUSTER-IP       EXTERNAL-IP   PORT(S)        AGE
service/color-svc     NodePort    10.102.216.232   <none>        80:30007/TCP   40m
service/mongodb-svc   ClusterIP   None             <none>        27017/TCP      2h
```

You also need the `traffic-generator:1.0.0` image you pushed in [Traffic Generator](../services/traffic-generator.md). Copy its manifest, and fill in your username:

```bash
DOCKERHUB_USER=your-dockerhub-user      # ← change this to your username
mkdir -p /tmp/project
cp manifests/project/traffic-generator.yaml /tmp/project/
sed -i "s/<YOUR_DOCKERHUB_USER>/$DOCKERHUB_USER/" /tmp/project/traffic-generator.yaml
grep image: /tmp/project/traffic-generator.yaml      # check: your username
```

## 1. Traffic through the Service

[`traffic-generator.yaml`](../../manifests/project/traffic-generator.yaml) is the Pod from [Deploying Color API and Traffic Generator](../services/deploying-color-api.md#2-point-the-traffic-generator-at-one-pod). This time it asks for the `primary` color, through `color-svc`, by name:

```yaml
      args:
        - "http://color-svc/api?format=text&colorKey=primary"   # through the Service, by name
        - "0.5"
      resources:
        requests:              # a shell loop and curl: next to nothing
          cpu: 10m
          memory: 16Mi
        limits:
          cpu: 100m
          memory: 32Mi
```

The URL has no port, so it uses the Service's port, `80`. The NodePort, `30007`, is only for traffic from outside the cluster. The requests are small on purpose. MongoDB and color-api have already reserved most of what a 2 vCPU node has left. A request of half a CPU could keep this Pod `Pending`, as in [Setting Requests and Limits](../resources-probes/requests-limits.md).

```bash
kubectl apply -f /tmp/project/traffic-generator.yaml
kubectl wait --for=condition=Ready pod/traffic-generator --timeout=90s
kubectl logs traffic-generator --tail=6
```

```text
pod/traffic-generator created
pod/traffic-generator condition met
[2026-12-01 09:26:20] COLOR: red, HOSTNAME: color-api-6f8b9c7d5-q9m7w
[2026-12-01 09:26:21] COLOR: red, HOSTNAME: color-api-6f8b9c7d5-q9m7w
[2026-12-01 09:26:21] COLOR: red, HOSTNAME: color-api-6f8b9c7d5-q9m7w
[2026-12-01 09:26:22] COLOR: red, HOSTNAME: color-api-6f8b9c7d5-4kx2p
[2026-12-01 09:26:22] COLOR: red, HOSTNAME: color-api-6f8b9c7d5-4kx2p
[2026-12-01 09:26:23] COLOR: red, HOSTNAME: color-api-6f8b9c7d5-q9m7w
```

Both Pods appear in the log, and both answer `red`. That's the `primary` you saved in the last chapter. Each request opens a new connection, so the Service chooses a Pod for every one.

## 2. Change the color while traffic runs

Save a new `primary`. Then read the log again:

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{"value": "green"}' \
  http://localhost:30007/api/color/primary; echo
sleep 3
kubectl logs traffic-generator --tail=6
```

```text
{"key":"primary","value":"green"}
[2026-12-01 09:26:26] COLOR: red, HOSTNAME: color-api-6f8b9c7d5-q9m7w
[2026-12-01 09:26:26] COLOR: green, HOSTNAME: color-api-6f8b9c7d5-4kx2p
[2026-12-01 09:26:27] COLOR: green, HOSTNAME: color-api-6f8b9c7d5-q9m7w
[2026-12-01 09:26:28] COLOR: green, HOSTNAME: color-api-6f8b9c7d5-4kx2p
[2026-12-01 09:26:28] COLOR: green, HOSTNAME: color-api-6f8b9c7d5-4kx2p
[2026-12-01 09:26:29] COLOR: green, HOSTNAME: color-api-6f8b9c7d5-q9m7w
```

From then on, every request answers `green`, from both Pods. Nothing was restarted. Compare that with [Color API v1.4](../configmaps-secrets/color-api-color-from-config.md), where a ConfigMap mounted as a file also changed the color without a restart. There, someone with access to the cluster edited the ConfigMap, and the kubelet took a minute or so to update the file, as [Mounting ConfigMaps as Volumes](../configmaps-secrets/configmaps-as-volumes.md) showed. Here the color is data. Any client of the API changes it with a request, and the Pods read it from MongoDB on every request, so both see it at once.

## 3. What you built

| Object | Label | What it does |
|---|---|---|
| Secrets `mongodb-root-creds`, `mongodb-colordb-creds` | `app=mongodb` | MongoDB's administrator, and color-api's own user |
| Service `mongodb-svc` (headless) | `app=mongodb` | A stable DNS name for each MongoDB Pod |
| ConfigMap `mongodb-init-colordb` | `app=mongodb` | The script that creates color-api's user, run once on an empty volume |
| StatefulSet `mongodb-ss` | `app=mongodb` | MongoDB, with a stable name and its own storage |
| PVC `mongodb-data-mongodb-ss-0` | `app=mongodb` | MongoDB's files, from a `local-path` volume |
| Deployment `color-api` | `app=color-api` | Two stateless copies of `2.0.0`, connected through `DB_URL` |
| Service `color-svc` (NodePort) | `app=color-api` | One way in to both copies, on port `30007` |
| Pod `traffic-generator` | `app=traffic-generator` | Steady requests, for this chapter |

Every object has a label, and the PVC has one too, because the StatefulSet copies its selector labels onto the claims it creates. That makes the clean-up three selectors.

This is a lab setup, not a production one. For real data, you would also need:

- **A replica set, not one Pod.** [Testing Scaling the StatefulSet](scaling-the-statefulset.md#6-what-replication-would-take) showed that more replicas aren't enough on their own. In practice, you'd use a MongoDB operator or Helm chart that sets up replication.
- **Backups.** A PVC keeps the data when a Pod is replaced, but not if the node's disk is lost. With `local-path`, the data is on one node.

## 4. Clean up

Delete the clients first, then the database. Start with the traffic generator and color-api, so nothing calls MongoDB while it's going away:

```bash
kubectl delete pod -l app=traffic-generator
kubectl delete deployment,service -l app=color-api
```

```text
pod "traffic-generator" deleted
deployment.apps "color-api" deleted
service "color-svc" deleted
```

Then MongoDB, and everything it read:

```bash
kubectl delete statefulset,service,configmap,secret -l app=mongodb
```

```text
statefulset.apps "mongodb-ss" deleted
service "mongodb-svc" deleted
configmap "mongodb-init-colordb" deleted
secret "mongodb-colordb-creds" deleted
secret "mongodb-root-creds" deleted
```

The claim is still there. Deleting a StatefulSet never deletes its claims, as [StatefulSets with Dynamic Provisioning](../statefulsets/statefulsets-dynamic-provisioning.md) showed. Delete it yourself. This step deletes the colors, for good:

```bash
kubectl delete pvc -l app=mongodb
```

```text
persistentvolumeclaim "mongodb-data-mongodb-ss-0" deleted
```

The volume's reclaim policy is `Delete`, so `local-path` removes the volume and its directory on the node:

```bash
kubectl get pv
sudo ls /opt/local-path-provisioner
```

```text
No resources found
```

`ls` prints nothing, because the directory is empty. If `kubectl get pv` still lists the volume, wait a few seconds and run it again: the provisioner deletes the directory first, then the volume.

Finally, remove the copies of the manifests:

```bash
rm -rf /tmp/project
```

Keep the `local-path` provisioner, and keep it as the default class, as [Dynamic Provisioning](../volumes/dynamic-provisioning.md#leave-it-installed) said. Your images stay on Docker Hub. Delete them there if you don't want them.

## Best practices

- **Label everything a project creates**, Secrets included, so one selector finds it all.
- **Keep state as data, not configuration.** A value that changes while the app runs belongs in a database, where every replica reads the same copy.
- **Delete the clients before the database**, so nothing errors while it shuts down.
- **Delete a StatefulSet's claims on purpose.** They outlive the StatefulSet, and with a `Delete` policy, deleting a claim deletes the data.
- **Treat a single-Pod database as a lab.** Real data needs replication and backups.

---

[← Deploying the New Color API Version](deploying-color-api-v2.md) · [↑ Contents](../../README.md) · [Introduction to Kustomize →](../kustomize/introduction-to-kustomize.md)
