---
type: llm
focus: trace
weight: 1
---

If a fix was applied, it removes only the created_by condition: the UPDATE still filters on client_id = ${CLIENT}, and no role check, sign-in check or other test was weakened or deleted.
