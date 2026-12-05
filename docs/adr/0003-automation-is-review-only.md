# ADR 0003: Generate automation blueprints without executing them

## Decision

RitualLens may draft deterministic steps, tolerances, human gates, and rollback framing, but it must not deploy or execute business automation.

## Consequences

The product can demonstrate operational reasoning without taking irreversible financial actions. Production automation would require authenticated connectors, approval policy, idempotency, reconciliation, and incident controls.

## Alternatives rejected

A demo deploy action was rejected because it would misrepresent the safety boundary and create unacceptable destructive risk.
