# Project Cleanup

> Delete everything the project created, so it stops costing money.

---

The project is done: two environments, a database each, color-api behind HTTPS on your own domain. Everything it runs is billed by the hour, and keeps being billed until it's deleted, whether anyone uses it or not. This chapter deletes it all, in an order that lets GKE clean up after itself, and checks that nothing is left. In this chapter, you'll delete the apps, the shared config, and the namespaces, remove the DNS records and release the static addresses, decide what to do with the domain and its DNS zone, delete the cluster, and confirm the project is empty.

## Before you start

Set the variables the commands use, as in the last chapters:

```bash
DOMAIN=example.com    # your domain
ZONE=$(gcloud dns managed-zones list --filter="dnsName=${DOMAIN}." --format='value(name)')
```

And make sure `kubectl` still talks to the project's cluster:

```bash
kubectl config current-context
```

```text
gke_color-api-gke-482910_asia-east1_demo-cluster
```

Commands run from the repository's root.

## 1. Why the order matters

The quickest cleanup would be to delete the cluster. It would also leave things behind, still billed. GKE's guide to [deleting a cluster](https://cloud.google.com/kubernetes-engine/docs/how-to/deleting-a-cluster) says so:

- **It keeps persistent disks.** MongoDB's two disks would outlive the cluster, billed for as long as they exist.
- **It only attempts to delete load balancers**, and recommends deleting the objects that created them first.

So the order is: the Kubernetes objects first, so that GKE removes what each one created in Google Cloud, the load balancers, the certificates, the disks; then what you created by hand, the DNS records and the static addresses; and the cluster last.

## 2. Delete color-api

```bash
kubectl delete -k manifests/gke-project/color-api/dev
```

```text
service "color-svc-np" deleted
deployment.apps "color-api" deleted
managedcertificate.networking.gke.io "dev-mc" deleted
ingress.networking.k8s.io "dev-ingress" deleted
networkpolicy.networking.k8s.io "allow-external" deleted
```

This one takes a few minutes. The Ingress has a finalizer, a hold that keeps it from disappearing until the GKE Ingress controller has deleted its load balancer, and `kubectl delete` waits for it. Deleting the ManagedCertificate deletes the certificate in Google Cloud, too. Then prod:

```bash
kubectl delete -k manifests/gke-project/color-api/prod
```

If you skipped [retiring the `LoadBalancer` Services](testing-ingress-traffic.md#6-retire-the-loadbalancer-services), they're no longer in the build, so `delete -k` leaves them. Delete them by name:

```bash
kubectl delete service color-svc -n dev --ignore-not-found
kubectl delete service color-svc -n prod --ignore-not-found
```

## 3. Delete MongoDB and the shared config

```bash
kubectl delete -k manifests/gke-project/color-db/dev
kubectl delete -k manifests/gke-project/color-db/prod
```

```text
configmap "mongodb-init-colordb-bbmk7d66fh" deleted
service "mongodb-svc" deleted
statefulset.apps "mongodb-ss" deleted
networkpolicy.networking.k8s.io "allow-color-api" deleted
...
```

Quicker: no load balancers here. Then the Secrets and the namespace-wide policy:

```bash
kubectl delete -k manifests/gke-project/shared-config/dev
kubectl delete -k manifests/gke-project/shared-config/prod
```

```text
secret "mongodb-colordb-creds" deleted
secret "mongodb-root-creds" deleted
networkpolicy.networking.k8s.io "deny-ingress" deleted
...
```

## 4. What's left in the namespaces

```bash
kubectl get all,configmaps,secrets,networkpolicies,ingresses,managedcertificates,pvc -n dev
```

```text
NAME                         DATA   AGE
configmap/kube-root-ca.crt   1      9d

NAME                                              STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
persistentvolumeclaim/mongodb-data-mongodb-ss-0   Bound    pvc-5b7e2c41-9d3a-4f6e-8c21-7a0d4e9b3f15   10Gi       RWO            standard-rwo   <unset>                 9d
```

Two things:

- **`kube-root-ca.crt`**, a ConfigMap Kubernetes puts in every namespace, with the cluster's certificate authority. It isn't yours, and goes with the namespace.
- **MongoDB's claim.** A StatefulSet's claims stay when it's deleted, as [Part 3's costs](mongodb-statefulset-3.md#costs-what-keeps-running) explained, so the data survives. Here, it shouldn't: its disk is still billed.

`-n prod` shows the same, with prod's claim on `premium-rwo`.

## 5. Delete the namespaces

Deleting a namespace deletes everything still in it, the claims included:

```bash
kubectl delete -f manifests/gke-project/namespaces/
```

```text
namespace "dev" deleted
namespace "prod" deleted
```

It returns once both are gone. With the claims deleted, their volumes go too: GKE's storage classes use the reclaim policy `Delete`, as [Exploring Storage Classes in GKE](storage-classes.md) showed, so deleting a claim deletes its volume, and the disk behind it. Check, in Kubernetes and in Google Cloud:

```bash
kubectl get pv
gcloud compute disks list --filter="name~^pvc-"
```

```text
No resources found
Listed 0 items.
```

No volumes, no `pvc-` disks. If a disk is still listed, wait a minute, and check again; deleting the disk follows the claim, a little later. **Compute Engine** → **Storage** → **Disks** in the console shows the same; the nodes' own boot disks may still be listed, until the cluster goes.

If nginx from [Deploying an Nginx-based Website](nginx-website.md#clean-up) still runs in `default`, delete it as that chapter did.

## 6. What GKE removed, and what it didn't

The Ingresses, the certificates, and the `LoadBalancer` Services each had Google Cloud resources, which GKE deleted with them. Check:

```bash
gcloud compute forwarding-rules list
gcloud compute ssl-certificates list
gcloud compute network-endpoint-groups list
```

```text
Listed 0 items.
Listed 0 items.
Listed 0 items.
```

No load balancers' entry points, no certificates, no endpoint groups. In the console: **Network Services** → **Load balancing**, and **Certificate Manager** → **Classic Certificates**, both empty.

The static addresses are still there, and the DNS records pointing at them: you created both yourself, so nothing deletes them for you. The next section takes them, records first.

## 7. The DNS records, the addresses, and the domain

### The records first

The three A records point at the static addresses. Delete the records before releasing the addresses: the other way round, your names would point, for a while, at addresses that may go to someone else next.

```bash
gcloud dns record-sets delete "${DOMAIN}." --zone="$ZONE" --type=A
gcloud dns record-sets delete "www.${DOMAIN}." --zone="$ZONE" --type=A
gcloud dns record-sets delete "dev.${DOMAIN}." --zone="$ZONE" --type=A
```

If you used a subdomain of a domain you already had, with its records at another DNS provider, delete them there.

### Then the addresses

```bash
gcloud compute addresses list --global
```

```text
NAME               ADDRESS/RANGE   TYPE      PURPOSE  NETWORK  REGION  SUBNET  STATUS
color-api-dev-ip   203.0.113.200   EXTERNAL                                    RESERVED
color-api-prod-ip  203.0.113.201   EXTERNAL                                    RESERVED
```

`RESERVED` again, and that's when they cost the most, as [Allocating Static IPs for Ingress](static-ips.md#costs) said. Release them:

```bash
gcloud compute addresses delete color-api-dev-ip color-api-prod-ip --global
```

It asks to confirm; answer `Y`. In the console, **VPC network** → **IP addresses**, select both, and **Release static address** does the same.

### The DNS zone

The zone is billed monthly, about 0.20 US dollars, and now holds only its own `NS` and `SOA` records. Two choices:

- **Keep it** if you might use the domain again before it expires. Nothing more to do.
- **Delete it** if you're done with the domain. A zone can only be deleted once it holds nothing but those two records, which is the case now:

  ```bash
  gcloud dns managed-zones delete "$ZONE"
  ```

  The domain then stops resolving at all, as the registration chapter warned. If you change your mind, the domain's **Edit DNS details** page in **Cloud Domains** can set it up with a new zone.

For a delegated subdomain, deleting its zone means deleting its `NS` record at your DNS provider, too.

### The domain

The domain itself can't be stopped: you paid for its year when you registered it, and it stays yours until it expires. If you turned off auto-renewal in [Registering Our Website Domain](registering-domain.md#6-turn-off-automatic-renewal), it won't be billed again. Check:

```bash
gcloud domains registrations describe "$DOMAIN" \
  --format='value(managementSettings.preferredRenewalMethod)'
```

```text
RENEWAL_DISABLED
```

Cloud Domains can also delete a registration outright, but that refunds nothing, and gives the name up for good; letting it expire does the same, a year later, with the option to change your mind.

## 8. Delete the cluster

With nothing left in it, the cluster goes:

```bash
gcloud container clusters delete demo-cluster --region asia-east1
```

It asks to confirm, then takes about five to ten minutes. In the console, **Kubernetes Engine** → **Clusters**, the cluster's **Delete**, and typing its name to confirm, does the same, as [Creating a GKE Cluster](creating-gke-cluster.md) pointed out.

Your laptop's kubeconfig still has the cluster's context, which now leads nowhere. Remove it, and its cluster and user entries, by name:

```bash
kubectl config delete-context gke_<PROJECT_ID>_asia-east1_demo-cluster
kubectl config delete-cluster gke_<PROJECT_ID>_asia-east1_demo-cluster
kubectl config delete-user gke_<PROJECT_ID>_asia-east1_demo-cluster
```

With your project ID, as in [Connecting kubectl and GKE](connecting-kubectl.md). Any other contexts, like `node-1`'s, stay as they are.

## 9. Check that nothing is left

```bash
gcloud container clusters list
gcloud compute instances list
gcloud compute disks list
gcloud compute addresses list
gcloud compute forwarding-rules list
```

Each should say `Listed 0 items.` The nodes, and their boot disks, went with the cluster. A day or two later, open **Billing** → **Reports**, filtered to the project: the daily cost should drop to nothing, apart from the DNS zone if you kept it. The budget from [Overview of Project Costs](project-costs.md#3-keeping-an-eye-on-it), if you set one, keeps watching.

### Or delete the whole project

Deleting the project deletes everything in it at once, whatever you missed. In the console, open the project picker at the top, **⋮** → **Manage resources**, select the project, `color-api-gke`, and **Delete**, typing its ID to confirm. Or:

```bash
gcloud projects delete <PROJECT_ID>
```

Billing stops, and the project is shut down; it can be restored for 30 days, and is fully deleted after that, as Google Cloud's guide to [managing projects](https://cloud.google.com/resource-manager/docs/creating-managing-projects) says. The domain is the exception: deleting the project doesn't delete a registration, as [the registration chapter](registering-domain.md#before-you-start-this-one-costs-real-money) warned. It stays registered until it expires.

The images on Docker Hub, `color-api:2.0.0` and `2.1.0-dev`, aren't in Google Cloud, and cost nothing there. Delete them from Docker Hub if you like.

## Costs

After this chapter: nothing billed by the hour. What remains is the domain, already paid for its year, and, if you kept it, the DNS zone, about 0.20 US dollars a month.

## Best practices

- **Delete the Kubernetes objects before the cluster**, so GKE removes the load balancers, certificates, and disks they created.
- **Delete StatefulSets' claims explicitly**, or with their namespace: deleting a StatefulSet keeps them, and their disks.
- **Release static addresses yourself**: nothing else will, and unused ones cost the most.
- **Clean up DNS records that point at released addresses**: someone else may get those addresses next.
- **Check with `gcloud ... list`**, and with the billing report a day later, rather than assuming.
- **Delete the project** when you're done with all of it: it's the one step that can't miss anything, except the domain.

---

[← Testing Ingress Traffic from the Web](testing-ingress-traffic.md) · [↑ Contents](../../README.md) · [Introduction to Security in Kubernetes →](../security/introduction-to-security.md)
