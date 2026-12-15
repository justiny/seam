# 0032 · Inspect a signed requirement and trace its decisions

## Decision

Open the current agreement from Findings, Components, Reviews or History. Keep it under Components. The return link accepts known local screens and retains their query parameters. A proposed value stays in Reviews. The agreement reads the signed files in the local checkout.

History opens on Decisions. All activity retains scans and comments. Both views share scope and actor filters. A request for changes can precede a later approval, so keep both events. Read reviews of unmerged proposals that touch signed files as well. This adds GitHub reads for unmerged pulls, including closed attempts.

## What the records establish

| Question | Evidence and limits |
| --- | --- |
| Which agreement applies? | The contract path identifies the component. The requirement ID selects its current terms. Show the current owners, scenario exceptions and rules for that contract. A saved draft has no reliable link to a published pull through its title. |
| What changed? | Read the requirement across versions of its file. Use the full commit ID to open the matching ledger entry. A short hash is only a display label. |
| Who acted? | Follow a commit to a pull only when GitHub returns one association. Show review state, login and reviewed commit. A review on an earlier head cannot establish approval of a later one. The author and current owners alone cannot establish who signed. For delegated merges, use the rule from the parent commit. |
| What passed? | Read the latest bundle and require the contract ID and revision, checked scenario, requirement ID and check kind to match uniquely. Reject scans that predate or coincide with the recorded requirement change. Show manual checks, pending rollout, missing observations and missing captures explicitly. |
| What can a reader verify independently? | Link each scan by its indexed run ID. The live preview renders the current target. The recorded build identifies the implementation observed. The scan cannot establish which pull caused the result or how a customer experienced it. |

If a newer scan omits a requirement, leave its latest verification unresolved. Earlier indexed runs remain available under All activity. This view does not reconstruct historical policy or infer relationships from titles or nearby dates.

## Review

[Current agreement](0032/agreement.png) · [Phone layout](0032/phone.png) · [Decisions](0032/history.png)

The screenshots use a local fixture and fake GitHub reviews. Browser tests cover keyboard navigation, direct links, narrow and wide layouts, accessibility, unmerged proposals, delegated authority, ambiguous pull associations and a later scan after a failing build.
