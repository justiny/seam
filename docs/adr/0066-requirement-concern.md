# 0066 · A requirement may name the owner group it speaks to

Date: 2026-12-18
Status: Accepted (Justin asked for each requirement to name its own owner group)

## Context

[0065](0065-overview-groups-and-concern-colors.md) colours a finding by owner group, guessed from the kind of check. The guess is wrong whenever the kind does not settle the question. A manual check is the plain case: "works with a keyboard and a screen reader" is an accessibility requirement, and the guess shows it as behavior.

## Decision

A requirement of any kind may carry `concern`: `appearance`, `behavior` or `accessibility`. These are the same three names an agreement's `owners` uses.

```json
{ "id": "keyboard-and-screen-reader", "kind": "manual", "statement": "…", "concern": "accessibility" }
```

1. **It is optional.** An agreement written before this still validates, and a requirement without it is shown by the kind-based guess in 0065.
2. **When it is there, it wins.** The screens show the group the requirement names.
3. **It does not change who must sign.** A change under `.seam/` still needs one person from every owner group (INV-7). `concern` says who to ask about a requirement and how to show it. Letting one group sign alone for its own requirements would be a change to the signatures policy, and it is not made here.
4. **It is a signed field like any other.** It lives in the agreement, so adding or changing it is a pull request that the owners sign.

5. **The model is not offered it.** A drafted requirement names a check. Which group it speaks to is for a person to say.

`seam init` does not write it: its one requirement is an accessibility check, and the guess already says so.

## Consequences

The agreements in this repo do not name a concern yet. Adding one to `plan-card` is a signed change for its owners to make.

A scan bundle does not record `concern`. The screens read it from the current agreement, so a finding from an old scan is shown with the group the requirement names today.
