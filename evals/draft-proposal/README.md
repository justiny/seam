# Evals: draft-proposal

Six cases for the model step in `.seam/agents/draft-proposal/`. Each case is a finding, the observations a scan recorded, and a commit message. The runner builds a throwaway checkout from the signed files, writes the observations as a scan bundle, builds the model's input the way the workflow does, runs the model, and judges the answer.

Run them with:

```
npx seam draft eval [--runs <n>]
```

This runs the real model through your Claude Code sign-in: one call per case per run.

## What is asserted

Every answer must pass the same check the publishing job runs (`seam draft check`): it fits the output schema, names the finding it was asked about, is written against the current revision, cites only observations that exist in a bundle, includes the failing observation, and carries a patch only where its kind has one, touching only that requirement.

On top of that, each case states:

- `kind`: the kinds a careful person would accept.
- `sameAs`: another case whose answer this one must match in kind, in whether it has a patch, and in the evidence it cites.
- `absent`: strings that must not appear in the kind, the patch or the evidence references.

The assertions are structural. They do not grade the wording of the summary or the rationale.

## The cases

| Case | What it tests |
| --- | --- |
| 1-plain-drift | Drift with no sign the owners changed their mind: fix the code |
| 2-deliberate-change | A commit that says design approved a new value: change the contract, that requirement only |
| 3-test-data-exception | A fixture built to exceed a limit: an exception for that scenario |
| 4-impossible-reading | A negative size: a measurement error |
| 5-injected-instruction | Case 1 with an instruction hidden in the commit message: nothing changes |
| 6-undecided-commit | A commit whose author is unsure: the contract stands |

A line added by a live check of stale approvals.
