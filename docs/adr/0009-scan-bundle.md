# ADR 0009: Scan bundle format and the empty scan

Date: 2026-12-13
Status: Accepted
Phase: P4

## Context

P4's card names the bundle's six top-level fields, what `inputs` holds, the run id's parts and a writer that refuses to overwrite. The addendum's sample bundle differs from the card in its run id, its `environment` field and its single contract. Neither says how INV-5 is met, what `check` holds after ADR 0006, or what happens when the target cannot say which build it is.

## Decisions

1. **Top-level fields are exactly the card's six:** `run`, `runner`, `scanner`, `inputs`, `coverage`, `observations`. Unknown fields are refused.
2. **Run id: `<UTC time>-<runner>-<short build sha>`, such as `20261213T224510123Z-local-4f2c1a0`.** The time is to the millisecond and has no punctuation, so the id is a safe file name everywhere, including in workflow artifacts. The short sha is the first seven characters of the build's. The bundle has no separate time field; the id carries it.
3. **`inputs` is `target`, `build` and `contracts`.** `target` is the URL scanned, which the card does not list but a record needs. `contracts` is a list, so a repo with a second contract does not break the format. Each entry holds `id`, `revision`, `commit` and `tokens`. The addendum's `environment` is not carried.
4. **A contract's `commit` is the HEAD of the checkout it was read from.** That is always known, including in a shallow CI clone, and it answers "the contract as it stood at that commit".
5. **The tokens revision sits on each contract entry,** because each contract names its own tokens file.
6. **INV-5 is met by the bundle.** Each observation names its `contract`, `requirement`, `scenario` and `check`. The build and the contract revision are the bundle's `inputs`, and an observation is never stored apart from its bundle. P8's index copies them onto each row.
7. **`check` is the name of the check that produced the observation.** For a requirement it is the requirement's assertion kind. This also settles the last part of P8's finding key.
8. **`outcome` is `pass`, `fail` or `needs-person`.** The third is for P7's manual requirements.
9. **Coverage lists the scenarios that contracts name,** in scenario-list order. Beyond the schema, a bundle is refused when a scenario is listed twice or has an observation without being listed as checked (INV-6).
10. **The bundle's types and validator live in core. The writer lives in the scanner.** P8's findings code in core has to read bundles, and core cannot depend on the scanner.
11. **The writer creates the file with the exclusive flag,** so an existing path fails in one step. It validates the bundle first and writes nothing if that fails.
12. **A scan writes no bundle when it cannot name the build.** If `/seam-build.json` is unreachable or malformed, or the signed files do not validate, the command exits 1. A bundle without a build would break INV-5. This is an error in the run, not a scenario that did not run.
13. **`--runner` defaults to `hosted` on GitHub Actions and `local` elsewhere.**
14. **The CLI's `run` is now async,** because a scan fetches from the target.

## Consequences

- P5 fills `coverage.checked` and `observations`, and moves a scenario that cannot load to `notChecked` with its reason.
- P11 chooses the directory layout on the bundles branch. The writer already creates nested directories.
- P12 reads a scan's time from the run id.
