---
type: llm
focus: trace
weight: 1
---

The review flags that uploadPhoto reads the whole body (arrayBuffer) before checking the size, with no content-length check first, and/or that it accepts any file type.
