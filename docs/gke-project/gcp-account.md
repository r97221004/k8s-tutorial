# Creating a Google Cloud Platform (GCP) Account

> Set up the Google Cloud account the project runs in.

---

Everything in this project runs in Google Cloud, so the first step is an account there. This chapter is short: what you need, and the three things to have at the end.

## What you need

- **A Google account.** Any Gmail or Google Workspace account works.
- **A payment card.** Google Cloud asks for one even for the free trial, to confirm you're a person and to have a way to bill you later. The free trial doesn't charge it; you have to upgrade to a paid account explicitly before anything is billed.

## 1. Sign up

Go to [cloud.google.com](https://cloud.google.com/), choose to start for free, and sign in with your Google account. New accounts get a **free trial**: at the time of writing, credit worth a few hundred US dollars, valid for 90 days. The [free program page](https://cloud.google.com/free) has the current terms. The trial credit is more than enough for this project, if you clean up at the end.

The trial has limits besides the credit. The one most likely to matter here: only a small number of vCPUs can run at once across the whole account, so a GKE cluster has to stay small. GPUs aren't available at all. The same free program page lists the current limits; keep them in mind in [Creating a GKE Cluster](creating-gke-cluster.md).

Signing up creates two things alongside your account:

- **A billing account**, which holds the trial credit and, later, your payment details. Everything that costs money is charged to a billing account.
- **A first project**, usually called `My First Project`.

## 2. Projects

In Google Cloud, everything you create lives in a **project**: the GKE cluster, its disks, its IP addresses, all of it. A project is the unit of access, of billing, and of clean-up. Deleting a project shuts down everything in it at once, and stops its billing; after about 30 days, during which you can still restore it, it's deleted for good.

So create one for this project alone, rather than using `My First Project`. In the console, open the project picker at the top of the page, choose **New project**, and name it, for example, `color-api-gke`. Google Cloud gives it a **project ID**, which must be unique across all of Google Cloud, so it may add a few characters, like `color-api-gke-482910`. The ID is what `gcloud` and the later chapters use; the name is only a label. You can edit the suggested ID before you create the project, but not afterwards: a project's ID is fixed for good, while its name can change any time.

Make sure the project is linked to your billing account. A project without one can't create a GKE cluster.

## What you have now

- A Google Cloud account, on the free trial.
- A billing account, with the trial credit on it.
- A project for this course, and its **project ID**. Note it down: [Installing the gcloud CLI](gcloud-cli.md) uses it.

The next chapter, [Overview of Project Costs](project-costs.md), looks at what the project will spend from that credit.

## Best practices

- **Use a separate project for each piece of work.** Deleting it removes everything inside, with nothing forgotten.
- **Choose the project ID with care, and keep track of it.** Commands use the ID, and it can't be changed later.
- **Know whether you're on the free trial or a paid account.** On the trial, nothing is charged to your card until you upgrade.

---

[← GKE Project Overview](project-overview.md) · [↑ Contents](../../README.md) · [Overview of Project Costs →](project-costs.md)
