# ADR 0004: The repo is public

Date: 2026-12-13
Status: Accepted (Justin)
Phase: P1

## Context

A8 defaulted to a public repo and was marked OPEN. P1's CI exit check needs a GitHub repo.

## Decision

The repo is public at `justiny/seam`. Hosted runners are free and branch protection works on GitHub Free. A9 follows: the Spark is not a runner.

## Consequences

- Workflows must stay safe for a public repo: `contents: read` by default, no secrets in jobs that run pull request code.
- The plan, the decision records and the fixture are publicly visible.
