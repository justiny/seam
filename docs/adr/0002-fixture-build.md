# ADR 0002: How the pilot fixture is built

Date: 2026-12-13
Status: Accepted
Phase: P0

## Context

P0's card asks for a static app in HTML, CSS and TypeScript that builds with one command and serves `/seam-build.json`. It leaves the build tool, the token file shape, the output layout and the dirty-tree behaviour open. ADR 0001 listed three of these as still open.

## Decisions

1. **Build tool: the TypeScript compiler and one Node script. No bundler.** `npm run build` in `examples/checkout` typechecks the scripts, runs `scripts/build.ts`, then compiles `src/` to ES modules the page loads directly. Checked on the day: `npm view typescript` reported 7.0.2 as `latest`, and the config follows what that version's `tsc --init` writes. Node ran a `.ts` file directly with no flag, so the scripts need no compile step.
2. **Token file shape: nested objects with string values.** `space.6` is `{ "space": { "6": "24px" } }` and compiles to `--space-6`. The path joined with hyphens is the custom property name. This is not the W3C design tokens format. P3 owns `resolveToken` and can change the shape.
3. **`tokens.css` is generated into `dist/` and not committed.** The source of truth stays `tokens/tokens.json` at the repo root.
4. **Output layout assumes the site is served from the domain root.** `dist/checkout/index.html` answers `/checkout`, and assets use root-absolute URLs. `/seam-build.json` is root-absolute in the plan already. A host that serves under a sub-path would need a change, which P11 decides.
5. **Dirty tree: the build still reports HEAD and prints a warning.** The exit check fixes the shape at `{ "sha": "<commit>" }`, so no extra field is added. A build outside a git commit fails. Deployed builds come from clean CI checkouts, so the warning only appears locally.
6. **Fixture selection: `?fixture=<name>` loads `/fixtures/<name>.json` from an allowlist of `plans` and `plans-long`.** No parameter means `plans`. An unknown name shows an error and renders no cards. The scenario list in the addendum names fixtures by file path, so P3 must map one to the other.
7. **`.gitignore` lives inside `examples/checkout/`.** Both ignored folders (`node_modules/`, `dist/`) are there, so no path outside the card is touched.
8. **A small static server, `npm run serve`, is included.** It uses Node's standard library, binds to `127.0.0.1` and serves `dist/`. The exit checks need something to answer `/checkout`, and P9 needs to serve the fixture in CI.
9. **Dependencies sit in the fixture's own `package.json` with its own lockfile.** They are `typescript` and `@types/node`, both dev-only. P1 creates the root workspace and may hoist them.

## Not decided here

- **Node version.** A2 says the current Node LTS. On 2026-12-13 nodejs.org listed v26 ("Lithium") as the newest LTS line. This machine runs v24.22.1 ("Krypton"), an older LTS line. P0 ran on v24 and pins nothing. P1 owns the toolchain and should settle it.
- **Fonts.** The fixture uses the system font stack. P5 owns bundled fonts.
