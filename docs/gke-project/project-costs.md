# Overview of Project Costs

> What the project costs, and how to keep it low.

---

On `node-1`, a forgotten Pod cost nothing. In Google Cloud, almost everything you create is billed for as long as it exists, whether you're using it or not. This chapter lists what the project will pay for, and the habits that keep the bill, or the trial credit, small. Prices change, so it names the pieces and where to look them up, not amounts.

## 1. What you'll pay for

| What | Where it comes from | Billed |
|---|---|---|
| **The GKE cluster** | [Creating a GKE Cluster](creating-gke-cluster.md) | A management fee per cluster, per hour. A free tier covers the fee for one **Autopilot** or zonal cluster per billing account, which covers this project's cluster |
| **The Pods** | color-api, MongoDB, and the rest, in both environments | Per second, while they run, for the CPU, memory, and temporary storage they request. Usually the biggest part (see below) |
| **Persistent Disks** | MongoDB's claims, one per environment | Per GB, per month, while the disk exists. The faster disk types cost more; [Exploring Storage Classes in GKE](storage-classes.md) shows which classes use which |
| **Load balancers** | `LoadBalancer` Services and Ingresses | Per hour each, plus the traffic through them |
| **Static IP addresses** | [Allocating Static IPs for Ingress](static-ips.md) | Per hour. Reserved but unused costs too |
| **A domain name** | [Registering Our Website Domain](registering-domain.md) | Per year, paid to the registrar |
| **Logs and metrics** | GKE sends them to Cloud Logging and Monitoring | Free up to a monthly allowance, which a small cluster rarely passes |

The current prices are on [GKE pricing](https://cloud.google.com/kubernetes-engine/pricing), and the [Pricing Calculator](https://cloud.google.com/products/calculator) adds them up for a given setup.

**You pay for Pods, not nodes.** The cluster this project creates is an **Autopilot** cluster: Google runs the nodes, and bills the resources your Pods request, not the VMs underneath. So the bill follows the manifests: more replicas, or bigger requests, cost more; Pods that aren't running cost nothing, though their disks still do. Autopilot may raise a request that's below its minimum, so a Pod can cost a little more than its manifest says; [Creating a GKE Cluster](creating-gke-cluster.md#1-autopilot-or-standard) explains.

In GKE's other mode, **Standard**, you'd pay for the node VMs instead, whether Pods fill them or not, and a regional cluster would multiply them per zone. This project doesn't use it.

For this project, on the free trial, the credit covers all of it with room to spare, as long as the cluster doesn't run for weeks. The domain is the exception: it's a yearly fee, and you keep paying for it as long as you keep the name.

## 2. What keeps running after you stop

The trap is the things that outlive what made them:

- **Disks.** A Persistent Disk is billed until it's deleted. Deleting a StatefulSet doesn't delete its claims, as [Part 12](../project/wrap-up-and-clean-up.md#4-clean-up) showed, and a volume with the `Retain` policy survives even its claim.
- **Static IPs.** A reserved address stays reserved, and billed, after the Ingress that used it is gone, and after the cluster is gone.
- **Load balancers.** They're deleted with their Service or Ingress. Deleting the whole cluster at once can occasionally leave one behind; it's worth checking.
- **What you deployed.** The Pods in `dev` and `prod` run, and cost, around the clock until you delete them or scale them to 0, even when you're not working on the project.

[Project Cleanup](project-cleanup.md) removes all of it, and checks.

## 3. Keeping an eye on it

- **Set a budget with alerts.** In the console, under **Billing** → **Budgets & alerts**, set a budget for the project, and get an email at, say, 50% and 90%. A budget only warns; it doesn't stop anything.
- **Look at the billing reports** now and then. They show what each service has cost, per day, so a forgotten disk or IP shows up as a line that shouldn't be there.
- **Delete what you're done with**, at the end of each sitting if you'll be away for days, rather than at the end of the course.

## Best practices

- **Know what you're billed for before you create it**, and look the price up in the calculator.
- **Set a budget with alerts** on every project that costs money.
- **Remember what outlives its creator**: disks, static IPs, and occasionally load balancers.
- **Use cheaper options where they're enough**: modest requests, few replicas in dev, slower disks where speed doesn't matter.
- **Clean up completely**, and check the billing report a day later to confirm the costs stopped.

---

[← Creating a Google Cloud Platform (GCP) Account](gcp-account.md) · [↑ Contents](../../README.md) · [Overview of GCP's UI Console →](gcp-console.md)
