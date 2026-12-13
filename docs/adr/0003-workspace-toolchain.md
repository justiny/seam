# ADR 0003: Workspace toolchain

Date: 2026-12-13
Status: Accepted
Phase: P1

## Context

P1's card asks for six workspaces, and for typecheck, lint, format and a unit test runner behind `npm run check`. It names no tools. A2 says TypeScript on the current Node LTS with ES modules and npm workspaces.

## Decisions

1. **Node 26.** nodejs.org listed v26 ("Lithium") as the newest LTS line on 2026-12-13, and Justin chose to move to it. `.node-version` holds `26`, the root `package.json` sets `engines.node` to `>=26`, and CI reads the same file.
2. **No build step for packages.** Node 26 runs `.ts` files directly, so each package's `exports` and the CLI's `bin` point at `src/*.ts`. The root `tsconfig.json` only typechecks. Relative imports end in `.ts`, and only erasable TypeScript syntax is allowed. A cross-package import through `@seam/core` was probed with both `tsc` and `node` before settling this. `packages/ui` runs in a browser and will need to emit JavaScript in P13, as the fixture does.
3. **Test runner: Node's built-in `node --test`.** No dependency. Tests sit beside the code as `*.test.ts`.
4. **Lint and format: Biome.** One dependency covers both, and it does not depend on the TypeScript compiler's API, which changed in TypeScript 7. `npm view @biomejs/biome` reported 2.6.11, and the config started from that version's `biome init`. The recommended rules are on, `noExplicitAny` is an error, and Markdown and `docs/plan` are left alone.
5. **The fixture is a workspace.** `examples/*` joins `packages/*`, so one install and one lockfile serve the repo. The fixture's own lockfile and dev dependencies from P0 are removed.
6. **CI: one workflow, `check`.** It runs on pushes to `main` and on pull requests, with `contents: read` and no secrets. Action majors were read from each action's latest release on the day: `actions/checkout@v7` and `actions/setup-node@v7`.
7. **Package names are `@seam/<name>` at version 0.1.0, all private.** `seam --version` prints the CLI package's version.

## Consequences

- Formatting touched two P0 files in `examples/checkout`. The changes are mechanical.
- A root `.gitignore` was added for `node_modules/`. The card does not list it, but the install needs it.
