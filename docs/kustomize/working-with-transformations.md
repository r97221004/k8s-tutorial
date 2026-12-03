# Working with Transformations

> Use transformations on a real kustomization.

---

[Transformations](transformations.md) listed what Kustomize can change across a kustomization. This chapter uses them on the nginx app: a name prefix and suffix, labels, annotations, a newer image, and a replica count, all in the dev overlay, with prod kept close to the base. And one twist: the two environments share a namespace this time, so the transformations are what keep them apart. In this chapter, you'll build each overlay, see what every transformation did, and apply both side by side.

## Before you start

You need the cluster on `node-1`. This chapter has its own copy of the app, [`manifests/kustomize/nginx-app-transformations/`](../../manifests/kustomize/nginx-app-transformations/), so the last chapter's [`nginx-app/`](../../manifests/kustomize/nginx-app/) stays as that chapter showed it. The base is the same; only the overlays differ. `git pull` if your copy doesn't have the folder yet. Commands run from the repository's root.

The last chapter's overlays should be deleted, as its clean-up section did. This chapter deploys into `default`, so check nothing called `nginx` is left there:

```bash
kubectl get deployments,services -l app=nginx
```

```text
No resources found in default namespace.
```

If something's listed, it's from an earlier part: delete it as that part's clean-up section said.

## 1. No namespace this time

Both overlays here leave out `namespace`, so both deploy into `default`. That's not how the project will run, but it happens: two copies of an app in one namespace, for a quick test, or in a cluster where each team gets one namespace. With the same base, they'd have the same names, and the second `apply` would simply overwrite the first. The transformations below are what make them two separate apps.

## 2. The dev overlay

[`overlays/dev/kustomization.yaml`](../../manifests/kustomize/nginx-app-transformations/overlays/dev/kustomization.yaml):

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

# No namespace: dev and prod share default here, so the names tell them apart.
namePrefix: dev-
nameSuffix: -alpha

labels:
  - includeSelectors: true    # selectors and Pods too: keeps dev's Pods apart from prod's
    pairs:
      env: dev
  - includeTemplates: true    # on the Pods too, but not on the selectors
    pairs:
      project: ecommerce-app
      tier: backend

commonAnnotations:
  team: finance
  maintainer: finance@ourcompany.org
  repository: https://git.example.com/ecommerce/nginx-app

images:
  - name: nginx       # every image called nginx, whatever its tag
    newTag: "1.28"

replicas:
  - name: nginx       # the base's Deployment, by its name in the base
    count: 2

resources:
  - ../../base
```

Build it, without touching the cluster:

```bash
kubectl kustomize manifests/kustomize/nginx-app-transformations/overlays/dev
```

The Deployment part of the output:

```yaml
kind: Deployment
metadata:
  annotations:
    maintainer: finance@ourcompany.org
    repository: https://git.example.com/ecommerce/nginx-app
    team: finance
  labels:
    app: nginx
    env: dev
    project: ecommerce-app
    tier: backend
  name: dev-nginx-alpha
spec:
  replicas: 2
  selector:
    matchLabels:
      app: nginx
      env: dev
  template:
    metadata:
      annotations:
        maintainer: finance@ourcompany.org
        repository: https://git.example.com/ecommerce/nginx-app
        team: finance
      labels:
        app: nginx
        env: dev
        project: ecommerce-app
        tier: backend
    spec:
      containers:
      - image: nginx:1.28
        name: nginx
        ports:
        - containerPort: 80
```

Every line that differs from the base came from one transformation. Taking them in turn:

### Names

`nginx` became `dev-nginx-alpha`, and the Service `nginx-svc` became `dev-nginx-svc-alpha`. The suffix can be anything that marks the copy: `-alpha`, `-v1`, a team's name. `-alpha` needs no quotes; a suffix that YAML could read as a number, like `-01`, does, as [Transformations](transformations.md#2-names-nameprefix-and-namesuffix) showed.

### Labels, in two groups

The labels come in two entries, because they have two jobs:

- **`env: dev`, with `includeSelectors: true`**, is in the selectors: the Deployment's `matchLabels`, and the Service's `selector`. That's what separates the two environments. Without it, both Deployments would select `app: nginx`, and each Service would send traffic to both environments' Pods.
- **`project` and `tier`, with `includeTemplates: true`**, are on the objects and the Pods, for finding and grouping them, but not in the selectors. They can change later without trouble.

`includeSelectors` is safe here because these overlays are applied fresh, with `env` in the selectors from the start. Added to a Deployment that already exists, it would change the selector, which Kubernetes doesn't allow: the `apply` fails with an error that the selector `field is immutable`, and the Deployment has to be deleted and created again. That's the trap that got `commonLabels` deprecated; [Transformations](transformations.md#3-labels-labels-and-why-not-commonlabels) has the details.

### Annotations

`team`, `maintainer`, and `repository` are on the Deployment, the Service, and the Pod template. Who owns the app, how to reach them, where the code lives: information for people, which every Pod now carries too. The repository URL is an example; use your own.

### Image

`nginx:1.27` became `nginx:1.28`. `images` matched the container by the image's name, `nginx`, whatever its tag, and replaced only the tag. Dev runs the newer version; prod, without an `images` entry, keeps the base's.

### Replicas

`replicas: 2`, where the base has `1`. Note the name in `replicas`: `nginx`, the base's name, not `dev-nginx-alpha`. Transformations refer to objects by the name they have in the base.

## 3. The prod overlay

[`overlays/prod/kustomization.yaml`](../../manifests/kustomize/nginx-app-transformations/overlays/prod/kustomization.yaml) changes much less:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization

labels:
  - includeSelectors: true    # selectors and Pods too: keeps prod's Pods apart from dev's
    pairs:
      env: prod

replicas:
  - name: nginx
    count: 4

resources:
  - ../../base
```

The base's names, `nginx` and `nginx-svc`, and its image, `nginx:1.27`. Four replicas, and `env: prod` in its selectors, the counterpart of dev's `env: dev`.

## 4. Apply both

```bash
kubectl apply -k manifests/kustomize/nginx-app-transformations/overlays/dev
kubectl apply -k manifests/kustomize/nginx-app-transformations/overlays/prod
kubectl get deployments,services -l app=nginx -L env
```

```text
service/dev-nginx-svc-alpha created
deployment.apps/dev-nginx-alpha created
service/nginx-svc created
deployment.apps/nginx created
NAME                              READY   UP-TO-DATE   AVAILABLE   AGE   ENV
deployment.apps/dev-nginx-alpha   2/2     2            2           15s   dev
deployment.apps/nginx             4/4     4            4           10s   prod

NAME                          TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)   AGE   ENV
service/dev-nginx-svc-alpha   ClusterIP   10.103.84.12    <none>        80/TCP    15s   dev
service/nginx-svc             ClusterIP   10.98.217.205   <none>        80/TCP    10s   prod
```

Two apps in one namespace, told apart by name and by `env`. `-L env` adds the label as a column. The Pods carry the Deployment's name too:

```bash
kubectl get pods -l app=nginx -L env
```

```text
NAME                               READY   STATUS    RESTARTS   AGE   ENV
dev-nginx-alpha-6f8d9c7b5d-2kq7x   1/1     Running   0          15s   dev
dev-nginx-alpha-6f8d9c7b5d-r9t4m   1/1     Running   0          15s   dev
nginx-5c7f8d6b9c-4hj2p             1/1     Running   0          10s   prod
nginx-5c7f8d6b9c-8mzx6             1/1     Running   0          10s   prod
nginx-5c7f8d6b9c-q7vln             1/1     Running   0          10s   prod
nginx-5c7f8d6b9c-xw3kd             1/1     Running   0          10s   prod
```

And each Service only reaches its own environment's Pods:

```bash
kubectl get endpointslices -l kubernetes.io/service-name=dev-nginx-svc-alpha
```

```text
NAME                        ADDRESSTYPE   PORTS   ENDPOINTS                 AGE
dev-nginx-svc-alpha-8x2lp   IPv4          80      10.244.0.41,10.244.0.42   15s
```

Two addresses, dev's two Pods. Without `env` in the selectors, it would list all six.

## 5. Where to look things up

The fields a `kustomization.yaml` can have change between versions: new ones are added, and old ones deprecated, like `commonLabels`, or `patchesStrategicMerge`, which [Bases and Overlays](bases-and-overlays.md#4-an-overlays-kustomization) mentioned. The reference for all of them, with examples and deprecation notes, is the [Kustomization reference](https://kubectl.docs.kubernetes.io/references/kustomize/kustomization/) on kubectl.docs.kubernetes.io. Check it when a field from an example doesn't build, or when a warning tells you a field is going away.

## Clean up

```bash
kubectl delete -k manifests/kustomize/nginx-app-transformations/overlays/dev
kubectl delete -k manifests/kustomize/nginx-app-transformations/overlays/prod
```

```text
service "dev-nginx-svc-alpha" deleted
deployment.apps "dev-nginx-alpha" deleted
service "nginx-svc" deleted
deployment.apps "nginx" deleted
```

The `dev` and `prod` namespaces from the last chapter weren't used here, and stay for the chapters to come.

## Best practices

- **Give copies in one namespace distinct names and selectors**: a `namePrefix` for the names, a label with `includeSelectors` for the selectors.
- **Keep selector labels few, and set them from the start.** Use `includeTemplates` for labels that only describe.
- **Use annotations for information about the app**, like its owner and its repository.
- **Change images and replica counts with `images` and `replicas`**, in the overlays, not in the base.
- **Refer to objects by their base names** in transformations, not by their prefixed names.
- **Check the Kustomization reference** for current fields and deprecations.

---

[← Transformations](transformations.md) · [↑ Contents](../../README.md) · [Generating ConfigMaps →](generating-configmaps.md)
