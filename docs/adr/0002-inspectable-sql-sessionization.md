# ADR 0002: Keep session reconstruction in inspectable SQL

## Decision

The hybrid sessionizer lives in declarative SQL files and is evaluated against a naive time-only baseline.

## Consequences

Reviewers can inspect grouping logic and regression gates directly. The approach is database-coupled, so large production deployments need workload benchmarking, tenant partitioning, and careful vector-index behavior.

## Alternatives rejected

A hidden application-side grouping service was rejected because it would make correctness harder to audit and reproduce in CI.
