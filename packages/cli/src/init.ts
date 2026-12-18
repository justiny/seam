// `seam init`: the first files for a project that has a Storybook and no `.seam/` folder.
//
// A Storybook already lists every component and every state somebody thought worth showing.
// This turns that list into one agreement per component and one scenario per story. Each
// agreement starts with a single requirement nobody has to argue about: an automated
// accessibility check finds nothing. People add the rest, and sign it.

import type { Contract, Owners, Scenario } from "@seam/core";

/** One story from a Storybook's `index.json`. */
export interface Story {
  id: string;
  /** The component's place in the sidebar, such as `Components/Button`. */
  title: string;
  /** The story file, relative to the Storybook's project. */
  importPath: string;
}

export interface Starter {
  /** Repo-relative path to contents, in the order they are written. */
  files: Map<string, unknown>;
  contracts: number;
  scenarios: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The stories in a Storybook's `index.json` (Storybook 7 and later). Throws when it is not one. */
export function stories(index: unknown): Story[] {
  const entries = isRecord(index) ? index.entries : undefined;
  if (!isRecord(entries)) {
    throw new Error(
      "This is not a Storybook index: it has no entries. Seam reads the index.json that Storybook 7 and later write.",
    );
  }
  const found: Story[] = [];
  for (const [id, entry] of Object.entries(entries)) {
    if (!isRecord(entry) || entry.type !== "story") continue;
    const { title, importPath } = entry;
    if (typeof title !== "string" || typeof importPath !== "string") continue;
    found.push({ id, title, importPath });
  }
  if (found.length === 0) throw new Error("This Storybook lists no stories.");
  return found;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * The starter files. `owner` signs for every group until the team names more people.
 * `tokens` is the project's tokens file, or undefined to start with an empty one.
 */
export function starter(all: readonly Story[], owner: string, tokens?: string): Starter {
  const tokensPath = tokens ?? ".seam/tokens.json";
  const byTitle = new Map<string, Story[]>();
  for (const story of all) byTitle.set(story.title, [...(byTitle.get(story.title) ?? []), story]);

  const contracts = new Map<string, Contract>();
  const scenarios = new Map<string, Scenario>();
  for (const [title, group] of byTitle) {
    const id = slug(title);
    const first = group[0];
    if (id === "" || first === undefined)
      throw new Error(`The story title "${title}" has no letters or digits.`);
    if (contracts.has(id)) throw new Error(`Two story titles both become the agreement "${id}".`);
    for (const story of group) {
      const scenario = slug(story.id);
      if (scenarios.has(scenario))
        throw new Error(`Two stories both become the scenario "${scenario}".`);
      scenarios.set(scenario, {
        id: scenario,
        route: `/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`,
        locator: "#storybook-root",
        state: "default",
        fixture: "default",
        viewport: "1280x800",
        theme: "light",
      });
    }
    contracts.set(id, {
      id,
      revision: 1,
      source: { code: first.importPath.replace(/^\.\//, ""), tokens: tokensPath },
      owners: { appearance: [owner], behavior: [owner], accessibility: [owner] },
      scenarios: group.map((story) => slug(story.id)),
      requirements: [{ id: "axe-clean", kind: "axe" }],
    });
  }

  const owners: Owners = {
    // One person starts in every group, which the policy otherwise refuses.
    allowOverlap: true,
    owners: { appearance: [owner], behavior: [owner], accessibility: [owner] },
  };
  const files = new Map<string, unknown>([[".seam/owners.json", owners]]);
  if (tokens === undefined) files.set(tokensPath, {});
  files.set(".seam/scenarios.json", [...scenarios.values()]);
  for (const [id, contract] of contracts) files.set(`.seam/contracts/${id}.json`, contract);
  return { files, contracts: contracts.size, scenarios: scenarios.size };
}
