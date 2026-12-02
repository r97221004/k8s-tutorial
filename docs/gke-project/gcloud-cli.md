# Installing the gcloud CLI

> Install and set up Google Cloud's command-line tool.

---

The [console](gcp-console.md) is good for looking. For doing, this project uses **`gcloud`**, Google Cloud's command-line tool: it creates the cluster, reserves IP addresses, and, in [Connecting kubectl and GKE](connecting-kubectl.md), gives `kubectl` its credentials. In this chapter you'll install it on your laptop, log in, and point it at the project.

## Before you start

You need the project from [Creating a Google Cloud Platform (GCP) Account](gcp-account.md), with its **project ID**, and the two APIs enabled in [Overview of GCP's UI Console](gcp-console.md#3-enable-the-apis). Everything in this chapter runs on your laptop.

## 1. Install it

The [official install guide](https://cloud.google.com/sdk/docs/install) has a way for every system. In short:

- **macOS**, with Homebrew:

  ```bash
  brew install --cask gcloud-cli
  ```

  Or download the archive from the guide, unpack it, and run its `install.sh`.
- **Windows**: download and run the installer from the guide.
- **Ubuntu**: from Google's own `apt` repository, in three steps, below.

The guide also covers other Linux systems, like Debian, Red Hat, and Fedora.

### On Ubuntu

**First, the tools** `apt` needs to fetch from another repository:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates gnupg curl
```

**Then, tell `apt` about Google's repository.** Two short variables keep the commands readable:

```bash
REPO=https://packages.cloud.google.com/apt
KEY=/usr/share/keyrings/cloud.google.gpg

curl -fsSL "$REPO/doc/apt-key.gpg" | sudo gpg --dearmor -o "$KEY"
echo "deb [signed-by=$KEY] $REPO cloud-sdk main" | sudo tee /etc/apt/sources.list.d/google-cloud-sdk.list
```

The first command saves Google's signing key. The second adds the repository, and `signed-by` ties it to that key, so `apt` only trusts packages from it that Google signed.

**Last, install it:**

```bash
sudo apt-get update
sudo apt-get install -y google-cloud-cli
```

### Check it

On any system, open a new terminal afterwards, so `gcloud` is on your `PATH`, and check:

```bash
gcloud version
```

```text
Google Cloud SDK 594.0.1
bq 2.1.41
core 2026.11.16
gcloud-crc32c 1.0.0
gsutil 5.38
```

Your numbers will differ; any recent version will do. `gcloud` comes with a few companions, like `bq` for BigQuery and `gsutil` for Cloud Storage, which this project doesn't use.

## 2. Log in, and choose the project

`gcloud init` does the setup in one go:

```bash
gcloud init
```

It asks, in turn:

1. **To log in.** It opens a browser, where you sign in with the Google account from the first chapter and allow access. The terminal picks it up from there. On an Ubuntu machine without a desktop, there's no browser to open: run `gcloud init --no-launch-browser`, and it prints a link to open on another machine instead, and asks for the code that page gives you.
2. **Which project to use.** Pick the one you created for this course, by its ID.
3. **A default region and zone**, if it offers to set them. Choose one close to you, for example `asia-east1` (Taiwan) or `europe-west1` (Belgium). Some later commands need a location, and a default saves typing it.

The answers are saved as a **configuration**. Look at it:

```bash
gcloud config list
```

```text
[compute]
region = asia-east1
zone = asia-east1-b
[core]
account = you@example.com
project = color-api-gke-482910

Your active configuration is: [default]
```

`account` and `project` are what matter: every `gcloud` command from now on acts as that account, on that project, unless told otherwise. To change one later, without running `init` again:

```bash
gcloud config set project <YOUR_PROJECT_ID>
gcloud config set compute/region asia-east1
```

A quick check that the login and the project work together:

```bash
gcloud services list --enabled --filter='name:container'
```

```text
NAME                       TITLE
container.googleapis.com   Kubernetes Engine API
```

The Kubernetes Engine API, enabled in [the last chapter](gcp-console.md#3-enable-the-apis), seen from your laptop. As there, the filter matches part of a name, so there may be a few more lines.

## 3. Keep it up to date

`gcloud` is updated often. If you installed it from the archive or the Windows installer, update it with:

```bash
gcloud components update
```

With Homebrew, `brew upgrade --cask gcloud-cli` updates it. With `apt` or `dnf`, update it the same way as other packages from that source, instead. On Ubuntu:

```bash
sudo apt-get update && sudo apt-get install --only-upgrade google-cloud-cli
```

`gcloud` also installs extra **components** on demand. [Connecting kubectl and GKE](connecting-kubectl.md) adds the one `kubectl` needs to log in to GKE. With the `apt` install, components are `apt` packages too, and `gcloud components install` refuses, pointing you to `apt` instead. Most are named `google-cloud-cli-` and the component, like `google-cloud-cli-gke-gcloud-auth-plugin`; `kubectl` is the exception, and is just `kubectl`.

## Best practices

- **Install `gcloud` from the official guide, or a package manager it lists.**
- **Check `gcloud config list`** before commands that create things: the active project is where they'll land.
- **Set a default region**, so commands don't need it every time, and so resources don't end up scattered across regions.
- **Keep `gcloud` up to date.** GKE changes often, and old versions fall behind.

---

[← Overview of GCP's UI Console](gcp-console.md) · [↑ Contents](../../README.md) · [Exploring the GKE UI Console →](gke-console.md)
