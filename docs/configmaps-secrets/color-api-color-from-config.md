# Color API v1.4: Color from Configuration

> Let color-api read its color from an environment variable or a file, so a ConfigMap can set it without a rebuild.

---

[Introduction to ConfigMaps](introduction-to-configmaps.md#2-two-ways-into-a-pod) showed the two ways a ConfigMap reaches a container: as environment variables, and as files. color-api already handles the first. Since `1.0.0`, it has taken its color from the `COLOR` environment variable. It can't do the second: nothing in it reads a file.

Version `1.4.0` adds that. Set `COLOR_CONFIG_PATH` to a file's path, and color-api takes its color from the file. And it reads the file on every request, so when the file changes, the color changes too, without a restart. That's what lets the chapter after next change a ConfigMap and watch running Pods follow.

## Before you start

You need what [From Dockerfile to Pod](../pods/from-dockerfile-to-pod.md#before-you-start) needed: **Docker Desktop** running on your laptop, logged in to Docker Hub, and this repository. Everything in this chapter runs on your laptop, not the node.

## 1. Where the color comes from

`1.3.0` read `COLOR` once, when it started, into a constant. In [`apps/color-api/src/index.js`](../../apps/color-api/src/index.js), that constant is now a function:

```js
// The color: from the file at COLOR_CONFIG_PATH if it has one, else from COLOR, else blue.
// The file is read on every request, so a change to it shows up without a restart.
const getColor = () => {
  const filePath = process.env.COLOR_CONFIG_PATH;
  if (filePath) {
    try {
      const colorFromFile = fs.readFileSync(filePath, 'utf8').trim();
      if (colorFromFile) {
        return colorFromFile;
      }
    } catch (error) {
      console.error(`Failed to read contents of ${filePath}: ${error.message}`);
    }
  }
  return process.env.COLOR || 'blue';
};
```

`/`, `/api`, and the startup log line call `getColor()` instead of reading the constant. So the color is worked out again for every request, in this order:

| `COLOR_CONFIG_PATH` | The file | `COLOR` | Color |
|---|---|---|---|
| Not set | | `green` | `green`, as in every version so far |
| Not set | | Not set | `blue`, the default |
| `/config/color` | Says `red` | `green` | `red`: the file wins |
| `/config/color` | Missing, unreadable, or empty | `green` | `green`, and a `Failed to read` line in the log if it couldn't be read |

A few choices in there are worth a word:

- **The file wins over the variable.** An environment variable is fixed when the container starts; a mounted file can change while it runs. If the variable won, the file could never change anything.
- **`trim()`** drops the newline at the end. `echo red > color` writes `red\n`, and so does a ConfigMap value written with YAML's `|`. Without `trim()`, the color would be `red\n`, which no browser knows.
- **A file that can't be read isn't fatal.** The app logs it and falls back to `COLOR`, instead of crashing. That makes a missing file easy to spot in the logs, and doesn't take the app down with it. The price is one log line per request for as long as the file is missing; a real app would log it once.
- **Reading on every request** costs one small file read each time. That's fine for color-api. A busier app would watch the file, or re-read it when told to, like CoreDNS's `reload` in [Introduction to ConfigMaps](introduction-to-configmaps.md#5-the-configmaps-you-already-have). Either way, opening the file by its path each time matters in Kubernetes. The kubelet doesn't rewrite a ConfigMap's files in place: it writes a new copy, and switches the path over to it. An app that kept the old file open would keep reading the old color. [Mounting ConfigMaps as Volumes](configmaps-as-volumes.md) looks at how that works.

Without `COLOR_CONFIG_PATH`, `1.4.0` behaves just like `1.3.0`. The health endpoints and their switches are unchanged.

## 2. Build it, and try it

On your laptop, from the repo root, build `1.4.0`. On an Apple Silicon Mac, add `--platform linux/amd64`, as in [From Dockerfile to Pod](../pods/from-dockerfile-to-pod.md#3-build-and-test-it-locally):

```bash
docker build -t <YOUR_DOCKERHUB_USER>/color-api:1.4.0 apps/color-api
```

First, the variable alone, as before:

```bash
docker run -d --rm --name capi -p 8080:8080 -e COLOR=green <YOUR_DOCKERHUB_USER>/color-api:1.4.0
sleep 2      # give the app a moment to start listening
curl "http://localhost:8080/api?format=text"
docker rm -f capi
```

```text
COLOR: green, HOSTNAME: 3f2a9c1b7d4e
```

The hostname is the container's ID, since there's no Pod name here.

Now a file. Write one on your laptop, and mount its **directory** into the container, the way a ConfigMap volume will be mounted in Kubernetes. Keep `COLOR=green`, to see which one wins:

```bash
mkdir -p /tmp/color-config
echo red > /tmp/color-config/color
docker run -d --rm --name capi -p 8080:8080 \
  -v /tmp/color-config:/config:ro \
  -e COLOR=green -e COLOR_CONFIG_PATH=/config/color \
  <YOUR_DOCKERHUB_USER>/color-api:1.4.0
sleep 2
curl "http://localhost:8080/api?format=text"
```

```text
COLOR: red, HOSTNAME: 8c41d07e5a92
```

`red`: the file won. `:ro` mounts it read-only, as Kubernetes mounts ConfigMap volumes. Now change the file, with the container still running:

```bash
echo yellow > /tmp/color-config/color
curl "http://localhost:8080/api?format=text"
```

```text
COLOR: yellow, HOSTNAME: 8c41d07e5a92
```

Same container, same hostname, new color. No restart, no rebuild. And if the file goes away:

```bash
rm /tmp/color-config/color
curl "http://localhost:8080/api?format=text"
docker logs capi | tail -1
```

```text
COLOR: green, HOSTNAME: 8c41d07e5a92
Failed to read contents of /config/color: ENOENT: no such file or directory, open '/config/color'
```

Back to `COLOR`, and the reason is in the log. Stop the container:

```bash
docker rm -f capi
```

## 3. Push it

```bash
docker push <YOUR_DOCKERHUB_USER>/color-api:1.4.0
```

The next chapters pull `1.4.0` from Docker Hub, and set the color from a ConfigMap: first through `COLOR`, then through a file at `COLOR_CONFIG_PATH`.

## Clean up

```bash
docker ps --filter name=capi      # check: nothing left
rm -rf /tmp/color-config
```

Keep the `1.4.0` image: the rest of this part uses it.

## Best practices

- **Let the app take its settings from both places**, environment variables and files, so it fits however it's deployed.
- **Let files win over variables** when both are set. Files are the ones that can change while the app runs.
- **Trim what you read from a file.** Files usually end in a newline, and a ConfigMap value written with `|` does too.
- **Fall back, and log, when a config file can't be read**, instead of crashing. The log tells you what's wrong; the app keeps serving.

---

[← Introduction to ConfigMaps](introduction-to-configmaps.md) · [↑ Contents](../../README.md) · [Passing ConfigMaps as Environment Variables →](configmaps-as-env-vars.md)
