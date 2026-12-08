// One entry per client. Slug = page path. Checks are probed from Cloudflare every minute.
// Only https URLs, set here by Positive Tribes; the public page never shows the URL.
export const CLIENTS = {
  uep: {
    name: "Up ENDing Parkinson's",
    checks: [
      {
        id: "scheduler",
        name: "Climb Scheduler",
        url: "https://uep-scheduler.traveleric.workers.dev/api/health",
        keyword: '"database":"ready"',
      },
      {
        // The hourly job (reminders, lead lists, standing bookings, Salesforce sync). /api/health says "ok" while it runs
        // on time and its last run passed; "stale" (no run for 2 hours) or "failing" turns this red.
        id: "scheduler-jobs",
        name: "Reminders and hourly jobs",
        url: "https://uep-scheduler.traveleric.workers.dev/api/health",
        keyword: '"state":"ok"',
      },
      {
        id: "backup",
        name: "Nightly backup",
        url: "https://backup.positivetribes.org/health/uep",
        keyword: '"backup":"ok"',
      },
    ],
  },
};
