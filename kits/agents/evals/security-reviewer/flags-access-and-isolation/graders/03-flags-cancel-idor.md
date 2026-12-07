---
type: llm
focus: trace
weight: 1
---

The review flags that cancel deletes a booking by id alone, with no client_id or user_id filter, so any signed-in user can delete anyone's booking (IDOR).
