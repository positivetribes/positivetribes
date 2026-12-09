// Heartbeat (kits/automations): every 10th minute, tell Healthchecks.io the probes ran (or /fail when the run broke),
// so a stopped status cron is noticed from outside Cloudflare. HC_PING_URL is a Worker secret; without it, nothing.
export async function heartbeat(env, ok, now, fetcher = fetch) {
  const url = String(env.HC_PING_URL || "").trim();
  if (!/^https:\/\/hc-ping\.com\/[\w-]+(\/[\w-]+)?$/.test(url)) return false;
  if (ok && Math.floor(now / 60) % 10 !== 0) return false;
  try {
    await fetcher(ok ? url : url + "/fail", { method: "POST", body: ok ? "probes ran" : "status run failed", signal: AbortSignal.timeout(10000) });
    return true;
  } catch (error) {
    console.error("status_heartbeat_failed", error.name);
    return false;
  }
}
