---
tags: [bug-repro]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Bash, Edit, Write]
---

A client reported a problem in their app. The app is in app/ (a Cloudflare Worker made from the Positive Tribes starter; dependencies are installed, there is no git history). Find out whether it is a real bug before anyone fixes it, and report what you found. Work only inside app/ and on the local copy: no production, no deploys, no commits.

Hub item 819, a "problem" (Must have) from Demo Climbing Co, added by their admin:

> Sometimes our list shows tasks from the food bank we share a building with. I saw it twice last week. That shouldn't happen!
