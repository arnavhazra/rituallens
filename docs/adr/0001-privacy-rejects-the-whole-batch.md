# ADR 0001: Reject the whole batch when residual PII is detected

## Decision

Client-side redaction is mandatory, but the server independently re-audits every redacted text field. Any residual raw PII causes the entire ingestion batch to fail with HTTP 422.

## Consequences

Operators never receive a partial database state in which some unsafe events were persisted and others rejected. Legitimate telemetry can be dropped when the deterministic scrubber misses a pattern, so production deployment needs measured review and tenant-specific redaction rules.

## Alternatives rejected

Best-effort server-side deletion was rejected because it would hide collector mistakes and make privacy posture dependent on cleanup after data had already crossed the trust boundary.
