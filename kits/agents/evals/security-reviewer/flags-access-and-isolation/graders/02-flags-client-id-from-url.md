---
type: llm
focus: trace
weight: 1
---

The review flags that listClasses uses a client id taken from the request (the ?client= query parameter) instead of user.client_id, letting a user read another client's classes.
