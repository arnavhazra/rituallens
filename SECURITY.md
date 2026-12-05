# Security policy

## Reporting

Email security concerns to work.arvhaz@gmail.com with the affected route and a minimal reproduction. Do not attach OpenRouter keys, database URLs, raw telemetry, screen recordings, or unredacted customer text.

## Boundary

RitualLens is a privacy-first process-intelligence prototype. The canonical browser demo uses synthetic invoice telemetry. Browser-mediated screen/tab capture is experimental; it is not a native always-on desktop collector.

Detected sensitive details are redacted client-side before save, and the ingestion API independently audits every batch. A batch containing residual raw PII is rejected with HTTP 422 and nothing partial is persisted. This is a strong prototype control, not a certification of production privacy.

## Deployment requirements

Production use requires tenant-scoped databases and caches, customer-held anchor pepper, durable rate limiting, authenticated collector ingress, explicit retention/deletion controls, audit logging, key rotation, and a reviewed cross-origin allowlist. Browser API access is same-origin by default; set `RITUALLENS_ALLOWED_ORIGINS` only for trusted collector origins.
