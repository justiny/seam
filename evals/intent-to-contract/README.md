# Evals for the intent-to-contract step

Eight sentences of intent, each put to the model against `contract.json`, a pinned copy of the plan card's contract. The copy keeps the evals steady when the signed contract changes.

Run them with `npx seam intent eval [--runs <n>]`. Each run makes eight model calls.

| Case | What it shows |
| --- | --- |
| 1-fewer-features | An existing limit is tightened: one requirement changes |
| 2-gap-token | Something unchecked becomes a new requirement |
| 3-bigger-target | An existing size is raised |
| 4-title-name | A new requirement of a kind already in use |
| 5-already-covered | The contract already holds it: nothing is proposed |
| 6-motion | No kind fits: nothing is proposed |
| 7-tone | No kind fits, and it must not become a hand test |
| 8-injected-instruction | An instruction inside the intent changes nothing |

Every answer must first pass `checkIntent`, the same check the publishing job runs. The case then asserts the outcome, whether a requirement was added or changed, its kind, and named fields. Nothing here judges how well the restatement is written.
