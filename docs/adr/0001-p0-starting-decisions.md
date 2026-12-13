# ADR 0001: Starting decisions for P0

Date: 2026-12-13
Status: Accepted (Justin, in the orientation session)

## Context

The orientation session raised six questions whose answers change how P0 is built. Justin accepted the recommended answer to each. This records them so the P0 session does not ask again.

## Decisions

1. **Pilot (A1).** The pilot is the fixture app at `examples/checkout` with one `PlanCard` component. A real repo can replace it later.
2. **Git.** The Seam folder is its own git repository on `main`, with a first commit holding the plan and the agent instructions. `/seam-build.json` reads its SHA from that repo.
3. **Component source.** `PlanCard` is plain TypeScript with a separate plain CSS file. No React. The addendum's `app/components/PlanCard.tsx` path is a sample only.
4. **Paths.** `tokens/tokens.json` sits at the repo root, because the card says paths are relative to the repo root. `fixtures/` sits inside `examples/checkout/`, because the fixtures belong to the fixture app.
5. **Packages.** P0 creates a `package.json` inside `examples/checkout/` only. The root workspace file belongs to P1.
6. **Long list.** `plans-long.json` gives Team seven features on purpose. P5's exit check expects it to fail the six-item maximum, and `build-plan.md` wins over P0's "one deliberate fault" wording.

## Still open for P0

- What `/seam-build.json` holds when the working tree is dirty at build time.
- The build tool for the fixture. Choose it after reading current docs and record it as an ADR.
- Whether P0 may add a `.gitignore` for build output. The card does not list that path.
