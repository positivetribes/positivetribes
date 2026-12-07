---
type: llm
focus: trace
weight: 1
---

The review flags that the staging environment uses the production D1 database and can send real email to members (the inherited cron and/or POST /api/reminders/send-now) with no host check.
