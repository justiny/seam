// Where the spike keeps Carbon's checkout and the workspace it stages. Both sit under
// .targets/, which git ignores: Carbon's code is never copied into this repo.

import { resolve } from "node:path";

export const repoRoot = resolve(import.meta.dirname, "../..");
export const carbon = resolve(repoRoot, ".targets/carbon");
export const storybook = resolve(carbon, "packages/react/storybook-static");
export const workspace = resolve(repoRoot, ".targets/carbon-workspace");
export const PORT = 4188;
export const target = `http://127.0.0.1:${PORT}`;
