# Allocating Static IPs for Ingress

> Reserve static IP addresses for Ingress.

---

color-api answers on two IP addresses that its `LoadBalancer` Services got by chance, over `http`, with no name. The plan for the next chapters is an **Ingress** per environment, which GKE turns into a Google Cloud load balancer that serves HTTPS, with a certificate Google issues for your domain. A certificate needs a name, and a name needs an address that doesn't change. This chapter sets that up: two **static IP addresses**, one per environment, and DNS records in your domain's zone pointing at them. In this chapter, you'll reserve the addresses, add the records, and check that the names resolve, to addresses with nothing behind them yet.

## Before you start

You need the domain from [Registering Our Website Domain](registering-domain.md), active, with its Cloud DNS zone. Set two variables once, for the commands below: your domain, and the name of its zone.

```bash
DOMAIN=example.com    # your domain, without a trailing dot
ZONE=$(gcloud dns managed-zones list --filter="dnsName=${DOMAIN}." --format='value(name)')
echo "$ZONE"
```

```text
example-com
```

If it prints an empty line, the filter found no zone for that name: check the spelling, and `gcloud dns managed-zones list`. If you're using a subdomain of a domain you already had, as [that chapter](registering-domain.md#already-have-a-domain) described, set `DOMAIN` to the subdomain; if its records live at another DNS provider, add the records of section 3 there by hand instead.

Commands run on your laptop, with `gcloud` set to the project.

## 1. Why static, and why global

Every address so far was **ephemeral**: it belongs to the Service, and goes when the Service goes, as [the LoadBalancer chapter](loadbalancer-service.md#clean-up) showed. That's fine for trying things. It's not fine behind a name: a DNS record points at one address, and every time the Service is re-created, the record would point at nothing, or at someone else's load balancer.

A **static** address is reserved in the project, on its own. It stays yours until you release it, whatever is created and deleted in the cluster, so the DNS record can point at it once, for good.

It also has to be the right kind. Google Cloud has two:

- **Regional** addresses, in one region, for regional load balancers. The `LoadBalancer` Services' passthrough load balancers are regional, in `asia-east1`.
- **Global** addresses, served from Google's edge everywhere, for global load balancers. A GKE Ingress creates an external Application Load Balancer, which is global, and so **an Ingress can only use a global address**, as GKE's [static IP tutorial](https://cloud.google.com/kubernetes-engine/docs/tutorials/configuring-domain-name-static-ip) puts it.

So: two global static addresses, one for dev's Ingress, one for prod's.

## 2. Reserve two global addresses

```bash
gcloud compute addresses create color-api-dev-ip --global \
  --description="Global static IP address for dev's color-api Ingress"
gcloud compute addresses create color-api-prod-ip --global \
  --description="Global static IP address for prod's color-api Ingress"
```

```text
Created [https://www.googleapis.com/compute/v1/projects/<PROJECT_ID>/global/addresses/color-api-dev-ip].
Created [https://www.googleapis.com/compute/v1/projects/<PROJECT_ID>/global/addresses/color-api-prod-ip].
```

- **`--global`** makes them global; without it, `gcloud` asks for a region.
- **The names** are what the Ingresses will refer to, later; they say which app and which environment each is for.
- **IPv4, Premium tier**: the defaults. A global address requires Premium tier, which routes traffic over Google's own network from the edge nearest the user. Global addresses can also be IPv6; IPv4 is what the A records below need.

List them:

```bash
gcloud compute addresses list --global
```

```text
NAME               ADDRESS/RANGE   TYPE      PURPOSE  NETWORK  REGION  SUBNET  STATUS
color-api-dev-ip   203.0.113.200   EXTERNAL                                    RESERVED
color-api-prod-ip  203.0.113.201   EXTERNAL                                    RESERVED
```

`RESERVED`: yours, and not in use by anything. Once an Ingress uses one, it says `IN_USE`.

In the console, the same is under **VPC network** → **IP addresses**, where **Reserve external static IP address** does what the commands did: a name, a description, *Premium* tier, *IPv4*, and type *Global*.

Read both into variables, for the next section:

```bash
DEV_STATIC_IP=$(gcloud compute addresses describe color-api-dev-ip --global --format='value(address)')
PROD_STATIC_IP=$(gcloud compute addresses describe color-api-prod-ip --global --format='value(address)')
echo "$DEV_STATIC_IP $PROD_STATIC_IP"
```

## 3. Point names at them

Three names, in your zone:

| Name | Points at | For |
| --- | --- | --- |
| `<YOUR_DOMAIN>` | prod's address | the site, as users type it |
| `www.<YOUR_DOMAIN>` | prod's address | the same, with `www.`, which many people still type |
| `dev.<YOUR_DOMAIN>` | dev's address | dev, under its own name |

Each is an **A record**: a name, and the IPv4 address it resolves to.

```bash
gcloud dns record-sets create "${DOMAIN}." --zone="$ZONE" \
  --type=A --ttl=300 --rrdatas="$PROD_STATIC_IP"
gcloud dns record-sets create "www.${DOMAIN}." --zone="$ZONE" \
  --type=A --ttl=300 --rrdatas="$PROD_STATIC_IP"
gcloud dns record-sets create "dev.${DOMAIN}." --zone="$ZONE" \
  --type=A --ttl=300 --rrdatas="$DEV_STATIC_IP"
```

- **The trailing dot** marks a full name, as in the zone's own name.
- **`--ttl=300`**: resolvers may cache the answer for 5 minutes. Short enough that a mistake is fixed quickly.
- **The bare domain**, the **apex**, can't be a `CNAME`, a record that points to another name. A `CNAME` can't share its name with any other record, and the apex always has the zone's `NS` and `SOA` records. Other types, like this A record, are fine there. `www` could be a `CNAME` to the apex; an A record with the same address is just as good here, and simpler.

List the zone:

```bash
gcloud dns record-sets list --zone="$ZONE"
```

```text
NAME              TYPE  TTL    DATA
example.com.      A     300    203.0.113.201
example.com.      NS    21600  ns-cloud-a1.googledomains.com.,ns-cloud-a2.googledomains.com.,...
example.com.      SOA   21600  ns-cloud-a1.googledomains.com. cloud-dns-hostmaster.google.com. 1 21600 3600 259200 300
dev.example.com.  A     300    203.0.113.200
www.example.com.  A     300    203.0.113.201
```

The `NS` and `SOA` records were there from the start: they say which name servers answer for the zone. Your three A records are new.

In the console: **Network Services** → **Cloud DNS**, your zone, and **Add standard**, once per record. From **Cloud Domains**, the domain's **Edit DNS details** leads to the same zone.

## 4. Check the names

Ask DNS:

```bash
dig +short "dev.${DOMAIN}"
dig +short "${DOMAIN}"
dig +short "www.${DOMAIN}"
```

```text
203.0.113.200
203.0.113.201
203.0.113.201
```

Each name, its address. New records usually answer within a minute or two. If one prints nothing, wait, and try again; a lookup made before the record existed can be cached as "no such name" for a few minutes, as the `SOA`'s last number, `300` seconds, allows.

Now ask for the site:

```bash
curl -s -m 5 "http://dev.${DOMAIN}"; echo "exit code: $?"
```

```text
exit code: 28
```

It fails, most likely with a timeout, `28`, as here; a refused or reset connection, `7` or `56`, means the same. The name resolves, but the address is only reserved: no load balancer uses it, so nothing answers. In a browser, the page fails to load. That's expected: the next chapters put an Ingress behind each address. color-api is still reachable on its Services' ephemeral addresses meanwhile.

## Costs

A static external address costs nothing while a load balancer uses it, and about 0.01 US dollars an hour while it's only reserved, as on the [network pricing page](https://cloud.google.com/vpc/network-pricing): about 7 dollars a month each, so roughly 15 for the two, until the Ingresses use them. That's what makes an unused reservation worth noticing: it bills precisely because it's idle.

The DNS records themselves are free; the zone was already billed, as the last chapter said. When you're done with the project, release the addresses, as [Project Cleanup](project-cleanup.md) will:

```bash
gcloud compute addresses delete color-api-dev-ip color-api-prod-ip --global
```

Not now: the next chapters use them.

## Best practices

- **Give anything behind a DNS name a static address**: ephemeral ones change when the load balancer is re-created.
- **Reserve global addresses for GKE Ingress**, and regional ones for `LoadBalancer` Services.
- **Name addresses for the app and environment** that will use them.
- **Use a short TTL while setting up**, so a wrong record is corrected within minutes.
- **Don't leave static addresses reserved and unused**: that's when they cost money.

---

[← Registering Our Website Domain](registering-domain.md) · [↑ Contents](../../README.md) · [Creating Ingress Objects →](ingress-objects.md)
