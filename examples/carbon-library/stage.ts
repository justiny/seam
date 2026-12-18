// Stages a Seam workspace for Carbon under .targets/carbon-workspace: contracts, scenarios,
// tokens and the stylesheet the binding check reads. The real CLI then runs inside it.
//
// The workspace is its own git repo, because `seam scan` names the commit it ran from.

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Contract, Scenario } from "@seam/core";
import postcss from "postcss";
import { type Component, components } from "./components.ts";
import { carbon, repoRoot, storybook, workspace } from "./paths.ts";

const STYLES = "node_modules/@carbon/styles/css/styles.css";
const VIEWPORTS = { desktop: "1280x800", phone: "390x844" } as const;

/** Carbon's white theme as a Seam token file: `cds.text-primary` compiles to `--cds-text-primary`. */
function tokens(css: postcss.Root): Record<string, string> {
  const found: Record<string, string> = {};
  css.walkRules(".cds--white", (rule) => {
    rule.walkDecls(/^--cds-/, (declaration) => {
      found[declaration.prop.slice("--cds-".length)] = declaration.value.trim();
    });
  });
  // Carbon compiles its spacing scale to literal lengths, so no custom property names it.
  // This one is from @carbon/layout, so a rendered check has something to compare with.
  found["spacing-05"] = "1rem";
  return found;
}

interface Story {
  id: string;
  title: string;
}

function stories(): Story[] {
  const index: { entries: Record<string, { type: string; title: string }> } = JSON.parse(
    readFileSync(join(storybook, "index.json"), "utf8"),
  );
  return Object.entries(index.entries).flatMap(([id, entry]) =>
    entry.type === "story" ? [{ id, title: entry.title }] : [],
  );
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * With --all: one contract for each story title the hand-written list leaves out, with one
 * scenario per story and one requirement, that axe finds nothing. Nobody chose these. They
 * show what every story costs to scan, and what a whole library looks like in the screens.
 */
function generated(all: readonly Story[]): { contracts: Contract[]; scenarios: Scenario[] } {
  const taken = new Set(components.map((component) => component.story));
  const byTitle = new Map<string, Story[]>();
  for (const story of all) {
    if (taken.has(story.id)) continue;
    byTitle.set(story.title, [...(byTitle.get(story.title) ?? []), story]);
  }
  const contracts: Contract[] = [];
  const scenarios: Scenario[] = [];
  for (const [title, group] of byTitle) {
    const ids = group.map((story) => slug(story.id));
    contracts.push({
      id: `${slug(title.replace(/^Components\//, ""))}-stories`,
      revision: 1,
      source: { code: "carbon/packages/react/src/components", tokens: "tokens/carbon.json" },
      owners: { appearance: ["justiny"], behavior: ["justiny"], accessibility: ["justiny"] },
      scenarios: ids,
      requirements: [{ id: "axe-clean", kind: "axe" }],
    });
    for (const story of group) {
      scenarios.push({
        id: slug(story.id),
        route: `/iframe.html?id=${story.id}&viewMode=story`,
        locator: "#storybook-root",
        state: "default",
        fixture: "default",
        viewport: VIEWPORTS.desktop,
        theme: "light",
      });
    }
  }
  return { contracts, scenarios };
}

function contract(component: Component): Contract {
  return {
    id: component.id,
    revision: 1,
    source: {
      code: `carbon/${component.code}`,
      tokens: "tokens/carbon.json",
      styles: ["styles/carbon.css"],
      parts: {
        root: component.locator.replace("#storybook-root ", "").replace(/^[a-z]+(?=\.)/, ""),
        ...component.parts,
      },
    },
    owners: { appearance: ["justiny"], behavior: ["justiny"], accessibility: ["justiny"] },
    scenarios: Object.keys(VIEWPORTS).map((size) => `${component.id}-${size}`),
    requirements: component.requirements,
  };
}

function scenarios(component: Component): Scenario[] {
  return Object.entries(VIEWPORTS).map(([size, viewport]) => ({
    id: `${component.id}-${size}`,
    route: `/iframe.html?id=${component.story}&viewMode=story`,
    locator: component.locator,
    state: "default",
    fixture: "default",
    viewport,
    theme: "light",
  }));
}

const all = stories();
const known = new Set(all.map((story) => story.id));
const missing = components.filter((component) => !known.has(component.story));
if (missing.length > 0) {
  throw new Error(`No such story: ${missing.map((component) => component.story).join(", ")}`);
}
const extra = process.argv.includes("--all") ? generated(all) : { contracts: [], scenarios: [] };

rmSync(workspace, { recursive: true, force: true });
const write = (path: string, value: unknown) => {
  mkdirSync(resolve(workspace, path, ".."), { recursive: true });
  writeFileSync(resolve(workspace, path), `${JSON.stringify(value, null, 2)}\n`);
};
const css = readFileSync(resolve(repoRoot, STYLES), "utf8");
write("tokens/carbon.json", { cds: tokens(postcss.parse(css)) });
mkdirSync(resolve(workspace, "styles"), { recursive: true });
cpSync(resolve(repoRoot, STYLES), resolve(workspace, "styles/carbon.css"));
write(
  ".seam/owners.json",
  JSON.parse(readFileSync(resolve(repoRoot, ".seam/owners.json"), "utf8")),
);
write(".seam/scenarios.json", [...components.flatMap(scenarios), ...extra.scenarios]);
for (const staged of [...components.map(contract), ...extra.contracts]) {
  write(`.seam/contracts/${staged.id}.json`, staged);
}
// So the Code view can open Carbon's source without a copy of it.
symlinkSync(carbon, resolve(workspace, "carbon"));
writeFileSync(resolve(workspace, ".gitignore"), "seam-bundles/\nseam.db\ncarbon\n");

const git = (...args: string[]) => execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
git("init", "--quiet", "--initial-branch", "main");
git("add", ".");
git(
  "-c",
  "user.name=Seam spike",
  "-c",
  "user.email=spike@example.test",
  "commit",
  "--quiet",
  "-m",
  "Stage the Carbon workspace",
);
const count = components.length + extra.contracts.length;
const scenes = components.length * 2 + extra.scenarios.length;
console.log(`Staged ${count} contracts and ${scenes} scenarios in ${workspace}`);
