---
paths:
  - "src/worker/sources/**"
  - "test/worker/sources/**"
---

# Writing a source adapter

Before any code: read the source's current official documentation and terms, then add its row to `SOURCES.md` with limits, links and the date checked.

Each adapter is one isolated folder: `src/worker/sources/<id>/`. Turning one off must not affect the others. It must have:

- The `SourceAdapter` contract from `docs/SPEC.md`
- A hostname on the fixed outbound allowlist. Build URLs from encoded parts; never from a URL the user typed. Do not follow redirects to other hosts
- An 8-second timeout and a response-size limit
- One retry with jitter on 5xx. No immediate retry on 429; record when it may be asked again
- Zod validation of the response. An unexpected shape is `unavailable`, never `empty`
- A real captured response as the test fixture, with personal data removed, and tests for ok, empty, 429, 5xx, timeout and malformed
- `not_configured` when its key is missing, without revealing the secret's value

When a source fails, serve an expired cache row if there is one and label its age. Always offer an "Open at source" link.
