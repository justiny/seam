# 0062 · Scan code its owner has not marked for Seam

Date: 2026-12-18
Status: Proposed (Justin chose "fix part lookup, token binding and Storybook targets" after the Carbon spike; he has not read this record)

The [Carbon spike](../research/carbon-library.md) pointed the scanner at a library Seam did not write. It worked only behind a small server that hid three assumptions, and no measured check could find a part. This removes those assumptions. It revises assumptions A4 and A11, decision 5 of [0011](0011-binding-check.md) and the route rule in [0008](0008-scenarios-and-tokens.md). It changes no signed file. The fixture's contract and scenarios behave as before.

## Whose decision does it help?

A team that adopts someone else's design system and wants to sign what it expects of it. They cannot add attributes to a library they do not own, and they should not need a custom server to scan it.

## Decision

1. **A part is found in three steps.** First the mark, `data-seam-part`. Then the selector the contract gives the part in `source.parts`, on the root itself or inside it. Then, for `root` only, the element the scenario's locator found. The mark wins, so marked code reads as it did. The binding check already used `source.parts` to find a part's rule. The rendered checks, the accessible name and the failure screenshot now use the same map.
2. **A part can be a variant of the root.** A selector that matches the root names the root. Carbon declares a button's fill on `.cds--btn--primary`, so the contract gives it a part of its own and both the binding and the rendered check find it.
3. **A route may hold a query string.** A Storybook story's address is `/iframe.html?id=<story>`. The fixture name is still added to the query. A fragment is still refused.
4. **A scan can be told the build.** `seam scan --build <sha>` names the commit for a target that serves no `/seam-build.json`. It must be a full SHA. With it, the target is not asked. Every observation still names its build (INV-5). The person running the scan now vouches for it, where the target did before.
5. **A binding may carry a fallback.** `var(--token, 16px)` passes. ADR 0011 called it a literal, because part of the value does not come from the token. But the fallback applies only where the token is not defined at all, and compiled stylesheets write one as a matter of course. The whole value must still be one `var()`: inside `calc()`, or beside another value, it is a literal as before.

## Not done

- **Bindings through another variable.** Carbon's tile sets padding with a component-level custom property that is defined elsewhere from the spacing token. The check reports `other token` and fails. Following the chain is a larger change.
- **Sass and other sources.** The check reads CSS. Carbon's spacing scale compiles to literal lengths, so a binding to it can only be read from Sass.
- **A selector declared in two rules.** Every declaration of the property must use the token (0011, decision 4). A reset rule such as `.cds--btn { padding: 0 }` fails a padding binding on the same selector.
- **A deployed scan stating its own build.** The hosted workflow still reads the build file. `--build` is for a scan a person runs.

## Consequences

- A selector in `source.parts` now does two jobs: it names a stylesheet rule exactly, and it finds an element. `.card h2` works for both. A selector that only makes sense in a stylesheet, such as one with a pseudo-element, finds no element and the part reads as not found.
- A wrong `--build` produces a bundle that names the wrong commit. Nothing checks it.
- With these, the spike needs no server of its own: any static file server, real story addresses and `--build`. Its ten hand-written contracts go from 50 of 58 checks passing to 52. The two that changed were Seam's limits, not Carbon's faults.
- How to test it: unit tests for part lookup in unmarked code and for the mark winning, for fallbacks, for a route with a query, and for a stated build.
