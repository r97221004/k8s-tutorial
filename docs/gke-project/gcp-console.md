# Overview of GCP's UI Console

> Find your way around the Google Cloud console.

---

The **Google Cloud console**, at [console.cloud.google.com](https://console.cloud.google.com/), is the web interface to everything in your account. Most of this project runs from the command line, but the console is where you check what exists, what it costs, and turn services on. This chapter is a short tour, and one job: enabling the two APIs GKE needs.

## Before you start

You need the account and the project from [Creating a Google Cloud Platform (GCP) Account](gcp-account.md).

## 1. The top bar

Every page of the console shares the same bar at the top:

- **The project picker**, next to the Google Cloud logo. Everything the console shows belongs to the project selected here. Check it first, every time: the most common console mistake is creating something in the wrong project. Pick the one you made for this course.
- **The search box.** The quickest way to anything: type `Kubernetes Engine`, `Billing`, or an API's name, rather than hunting through menus.
- **The Cloud Shell button**, the `>_` icon. See section 4.
- **The free trial banner**, above it all while you're on the trial. It shows the credit left and the days remaining, a quick check on [what the project costs](project-costs.md).

The **navigation menu**, the ☰ icon on the left, lists every product. Pin the ones you use, like **Kubernetes Engine**, **Compute Engine**, **VPC network**, and **Billing**, so they stay at the top.

## 2. The home page

The welcome page shows which project you're working in, and whether you're on the free trial. The **dashboard** of a project has cards for its resources, its billing so far, and recent activity. It's a good first stop to see that a project is empty, or what's still running in it.

## 3. Enable the APIs

In Google Cloud, each service is an **API** that's off in a new project until you enable it. GKE needs two:

| API | Name in `gcloud` | Why |
|---|---|---|
| **Compute Engine API** | `compute.googleapis.com` | GKE's nodes, disks, load balancers, and IP addresses are all Compute Engine resources |
| **Kubernetes Engine API** | `container.googleapis.com` | GKE itself: creating and managing clusters |

For each, search for its name, open its page, and choose **Enable**. Enabling takes a minute or so. When it's done, the page shows **API Enabled**, and a **Manage** button instead.

The Kubernetes Engine API depends on the Compute Engine API, so enabling it turns the other one on too, along with a few more it relies on. If Compute Engine already says **API Enabled** when you get to it, that's why.

Enabling an API is free. What costs money is what you create with it.

## 4. Cloud Shell

**Cloud Shell** is a small Linux machine that Google Cloud runs for you, opened in a terminal at the bottom of the console. It comes with `gcloud`, `kubectl`, and other tools already installed, and logged in as you. It's free.

It's handy for a quick command without installing anything. The APIs from section 3, for example, can be enabled from it in one line:

```bash
gcloud services enable compute.googleapis.com container.googleapis.com
gcloud services list --enabled --filter='name:(compute OR container)'
```

```text
NAME                       TITLE
compute.googleapis.com     Compute Engine API
container.googleapis.com   Kubernetes Engine API
```

The filter matches any name containing `compute` or `container`, and enabling GKE pulls in related APIs, so the list may have a few more lines. What matters is that these two are in it.

This project still installs `gcloud` on your laptop, in [Installing the gcloud CLI](gcloud-cli.md), because that's where everything else is: the repository, your editor, and Docker, for building color-api's images. Cloud Shell keeps your home directory between sessions, but the machine behind it stops when you close it or leave it idle, and it's no place to build and push images from day to day.

## Best practices

- **Check the selected project** before creating anything in the console.
- **Use the search box** rather than the menus.
- **Enable only the APIs you need.** Each one is a door into the project.
- **Use Cloud Shell for quick commands**, and a local setup for real work.

---

[← Overview of Project Costs](project-costs.md) · [↑ Contents](../../README.md) · [Installing the gcloud CLI →](gcloud-cli.md)
