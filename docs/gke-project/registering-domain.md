# Registering Our Website Domain

> Register a domain for the project.

---

color-api answers on two bare IP addresses, over `http`. The rest of this part gives it a real address: a domain name, an Ingress that routes by that name, and a certificate, so browsers connect over HTTPS. All of that starts with a domain you control, and this chapter registers one, with **Cloud Domains**, Google Cloud's registrar. In this chapter, you'll pick a name, register it with Cloud DNS as its DNS provider, verify your contact email, and turn off automatic renewal.

## Before you start: this one costs real money

Everything so far has been billed by the hour, and stopped costing when you deleted it. A domain is different:

- **It's paid by the year, upfront.** Registering commits you to the whole year, and nothing is refunded if you stop using it after a week. Typical prices are around 10 to 20 US dollars a year, depending on the ending, `.com`, `.dev`, and so on.
- **Don't count on the free trial's credit.** Google's free trial page doesn't say whether the credit covers domains, and the video course this tutorial follows found it doesn't. Domains show up on the bill under *Charges not specific to a project*, apart from the cluster's usage. Assume you'll pay for it.
- **Deleting the project doesn't delete the domain.** It stays registered, under your billing account, until it expires.

If you already own a domain, you may not need a new one: see [Already have a domain?](#already-have-a-domain) below. If you'd rather not pay at all, read this chapter and the next ones without running them. The Ingress chapters still explain everything; only the parts that use your name, the certificate above all, can't be followed along.

Commands run on your laptop, with `gcloud` set to the project, as in [Creating a GKE Cluster](creating-gke-cluster.md). If a command or page asks to enable the **Cloud Domains API**, accept.

## 1. Why a domain

Two of the next chapters need a name, not an IP:

- **An Ingress routes by host name**: requests for one name to one Service, another name to another. With two environments, that's a name for dev and one for prod.
- **A Google-managed certificate is issued for a name.** Google checks that the name points at your load balancer before issuing it; a bare IP can't get one.

A domain gives you one name you own, `<YOUR_DOMAIN>`, and any names under it, like `dev.<YOUR_DOMAIN>`. This chapter only registers it; the names come later, as the next chapters need them.

The tutorial writes `<YOUR_DOMAIN>` wherever your domain goes, as it does `<YOUR_DOCKERHUB_USER>` for your Docker Hub username, and uses `example.com` in sample output.

## 2. Pick a name

Search, and check the price, from the terminal first:

```bash
gcloud domains registrations get-register-parameters <YOUR_DOMAIN>
```

```text
availability: AVAILABLE
domainName: example.com
supportedPrivacy:
- PRIVATE_CONTACT_DATA
- PUBLIC_CONTACT_DATA
yearlyPrice:
  currencyCode: USD
  units: '12'
```

`AVAILABLE`, and the yearly price. If a name is taken, `gcloud domains registrations search-domains <WORD>` suggests some that aren't. Two things to look for before you choose:

- **`domainNotices: HSTS_PRELOADED`.** Some endings, like `.app`, `.dev`, and `.page`, are on a list built into browsers that says: this name is HTTPS-only. A browser won't open `http://` on them at all. The plan for the next chapters is to try the Ingress over plain `http` first, before the certificate exists, so for this project, an ending without that notice, like `.com`, is easier.
- **Premium names aren't offered.** Cloud Domains doesn't sell them, and only lists the endings on its [pricing page](https://cloud.google.com/domains/pricing).

Something short and unique to you works well: you'll type it often, and nothing about the project depends on what it says.

## 3. Register it in the console

The registration itself is easiest in the console: there's a contact form to fill in. Open **Network Services** → **Cloud Domains**, or search for *Cloud Domains* at the top, and click **Register domain**.

1. **Terms of service.** Domain registrations in Cloud Domains are handled by Squarespace, which took over Google Domains' registrations in 2023, so the first time, you're asked to accept Squarespace's terms for the project.
2. **Search and select.** Search for your name, check the price, and click **Select** next to it, then **Continue**.
3. **DNS configuration: Use Cloud DNS (Recommended).** Google Cloud creates a **Cloud DNS zone** for the domain, and sets the domain's name servers to it. That's what lets later chapters point names at the cluster's load balancers from this project, without a DNS provider of your own. The alternative, custom name servers, is for when your DNS lives elsewhere.
4. **Privacy.** *Privacy protection on* is the default, where the ending supports it: your contact details stay out of public lookups like WHOIS. Keep it if it's offered. Otherwise, *Limit your info available to the public*, offered for `.com` and `.net`, is the next best. Avoid *Make all contact info public*.
5. **Contact information.** Name, address, email, phone: required by ICANN, the body that oversees domain names, to reach the owner. Use an email address you can open now: the next step needs it. For generic endings like `.com`, only the registrant's contact is required since August 2025; administrative and technical contacts, if the form still offers them, are ignored. Country-code endings still need all three.
6. **Register.**

The registration shows as pending for a few minutes, then moves on.

## 4. Verify your email

After registering, you get an email from `no-reply@squarespace.com`, with a subject like *Action required: Please verify your email address*. Open it, and click **Verify email now**.

Do it soon: **you must verify within 15 days, or the domain becomes inactive**, as [Register a domain](https://cloud.google.com/domains/docs/register-domain) puts it, though you've paid for it. In practice, an inactive domain usually stops resolving, which would break everything the next chapters build on it. You only verify an email address once; registering another domain with the same address later skips this step.

## 5. Check it

Back on the **Cloud Domains** page, the domain's state turns to **Active** once it's registered and verified. From the terminal:

```bash
gcloud domains registrations describe <YOUR_DOMAIN> \
  --format='value(state,expireTime)'
```

```text
ACTIVE	2027-12-05T09:14:03Z
```

`ACTIVE`, and a year from today.

And the Cloud DNS zone that step 3 created:

```bash
gcloud dns managed-zones list
```

```text
NAME          DNS_NAME       DESCRIPTION  VISIBILITY
example-com   example.com.                public
```

The zone holds the domain's DNS records; for now, only the ones every zone starts with. Later chapters add records to it, pointing names at the cluster. The trailing dot in `example.com.` is how DNS writes a full name; it's the same name.

## 6. Turn off automatic renewal

Cloud Domains renews a domain automatically, a year later, for another year, as long as the billing account is active. For a course project, you probably don't want that. Open the domain's page in **Cloud Domains**, by clicking its name, and click **Disable auto-renewal**, then **Disable**. Or, from the terminal:

```bash
gcloud domains registrations configure management <YOUR_DOMAIN> \
  --preferred-renewal-method=renewal-disabled
```

The domain stays yours until its expiry date; it just won't be renewed. The list on the **Cloud Domains** page shows the change too. If you decide to keep it after all, **Enable auto-renewal** on the same page turns it back on.

Keep your domain's name at hand: the next chapters use it.

## Already have a domain?

If you own a domain from any registrar, you can use a name under it instead of buying a new one: `k8s.<YOUR_EXISTING_DOMAIN>`, say, with `dev.k8s.` and so on below it. What the next chapters need from a domain is only this: **the ability to add DNS records** for those names, pointing them at the cluster's load balancers. Two ways:

- **Keep your current DNS provider**, and add the records there by hand, when the chapters say to add them. Nothing to set up now.
- **Delegate the subdomain to Cloud DNS**: create a Cloud DNS zone for `k8s.<YOUR_EXISTING_DOMAIN>`, and add an `NS` record for that name at your current provider, listing the zone's name servers. From then on, Cloud DNS answers for everything under it, as it would for a domain registered here. The [Cloud DNS documentation](https://cloud.google.com/dns/docs/zones) covers creating a zone.

Either way, read `<YOUR_DOMAIN>` in the next chapters as your subdomain, skip sections 2 to 6, and the domain costs nothing more. Avoid a name already in use, like your website's own: the next chapters point it at the cluster.

## Costs

- **The domain**: its yearly price, once, billed to the billing account. Not refundable, and not affected by deleting the project or the cluster.
- **The Cloud DNS zone**, a registered domain's or a delegated subdomain's: about 0.20 US dollars a month, plus a small charge per million queries, as on the [Cloud DNS pricing page](https://cloud.google.com/dns/pricing). Small, but it runs until the zone is deleted, and deleting it stops the domain resolving. [Project Cleanup](project-cleanup.md) comes back to it.

## Best practices

- **Know a domain's cost model before you buy**: a year upfront, not by the hour.
- **Check the notices before choosing an ending**: an HSTS-preloaded one only ever works over HTTPS.
- **Use Cloud DNS as the DNS provider** when the rest of the project is in Google Cloud: the zone lives next to everything that will point at it.
- **Keep privacy protection on**, and never publish your contact details without a reason.
- **Verify the contact email right away**: an unverified domain goes inactive after 15 days.
- **Turn off auto-renewal for anything temporary**, and turn it on for anything that matters.

---

[← Allowing External Traffic into Color API Pods](allowing-external-traffic.md) · [↑ Contents](../../README.md) · [Allocating Static IPs for Ingress →](static-ips.md)
