// Where a component is used, from two sources that are kept apart and labelled: the
// scenarios its contract lists, and the files that import its source. The import list is a
// plain text scan. It finds static imports written with a relative path, and nothing else.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import type { Contract } from "./contract.ts";
import { loadScenarios, type Scenario } from "./scenarios.ts";
import { SCENARIOS_PATH } from "./workspace.ts";

export type Usage =
  | { kind: "scenario"; scenario: string; configured: Scenario | null }
  | { kind: "import"; file: string; line: number };

const SOURCE = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs"]);
const SKIP = new Set(["node_modules", "dist", "seam-bundles", "seam-proposals", "seam-decisions"]);
const SPECIFIER =
  /\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/;

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".") || SKIP.has(name)) continue;
    const path = join(dir, name);
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isDirectory()) sourceFiles(path, found);
    else if (stat?.isFile() && SOURCE.has(extname(name))) found.push(path);
  }
  return found;
}

/** A path without its extension, so `./PlanCard.js` matches `PlanCard.ts`. */
const stem = (path: string) =>
  SOURCE.has(extname(path)) ? path.slice(0, -extname(path).length) : path;

export function listUsages(root: string, contract: Contract): Usage[] {
  const scenarios = loadScenarios(resolve(root, SCENARIOS_PATH));
  const configured = new Map(
    (scenarios.ok ? scenarios.scenarios : []).map((scenario) => [scenario.id, scenario]),
  );
  const usages: Usage[] = contract.scenarios.map((id) => ({
    kind: "scenario",
    scenario: id,
    configured: configured.get(id) ?? null,
  }));

  // `source.code` is `<file>#<export>`. Only the file matters here.
  const target = resolve(root, contract.source.code.split("#")[0] ?? "");
  if (!existsSync(target)) return usages;
  for (const file of sourceFiles(resolve(root))) {
    if (file === target) continue;
    const lines = readFileSync(file, "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      const match = SPECIFIER.exec(line);
      const specifier = match?.[1] ?? match?.[2] ?? match?.[3];
      if (specifier === undefined || !specifier.startsWith(".")) continue;
      if (stem(resolve(dirname(file), specifier)) !== stem(target)) continue;
      usages.push({
        kind: "import",
        file: relative(resolve(root), file).split(sep).join("/"),
        line: index + 1,
      });
    }
  }
  return usages;
}
