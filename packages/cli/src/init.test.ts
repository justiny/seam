import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "./index.ts";

/** A Storybook index as Storybook 7 writes it: stories, and a docs page that is not one. */
const INDEX = {
  v: 5,
  entries: {
    "components-button--docs": {
      type: "docs",
      title: "Components/Button",
      importPath: "./src/Button/Button.mdx",
    },
    "components-button--default": {
      type: "story",
      title: "Components/Button",
      importPath: "./src/Button/Button.stories.js",
    },
    "components-button--danger": {
      type: "story",
      title: "Components/Button",
      importPath: "./src/Button/Button.stories.js",
    },
    "components-tag--read-only": {
      type: "story",
      title: "Components/Tag",
      importPath: "./src/Tag/Tag.stories.js",
    },
  },
};

function project(index: unknown = INDEX): string {
  const dir = mkdtempSync(join(tmpdir(), "seam-init-"));
  mkdirSync(join(dir, "storybook-static"));
  writeFileSync(join(dir, "storybook-static/index.json"), JSON.stringify(index));
  return dir;
}

const read = (dir: string, path: string): unknown =>
  JSON.parse(readFileSync(join(dir, path), "utf8"));

test("init writes one agreement per component and one scenario per story, and they validate", async () => {
  const dir = project();
  const result = await run(["init", "--storybook", "storybook-static", "--owner", "octocat"], dir);
  assert.equal(result.stderr, "");
  assert.equal(result.exitCode, 0);
  assert.match(
    result.stdout,
    /^Wrote 2 agreements and 3 scenarios under \.seam\/, owned by octocat\./,
  );
  assert.match(result.stdout, /seam scan --target <the address your Storybook is served at>/);

  assert.deepEqual(readdirSync(join(dir, ".seam/contracts")).sort(), [
    "components-button.json",
    "components-tag.json",
  ]);
  const everyone = { appearance: ["octocat"], behavior: ["octocat"], accessibility: ["octocat"] };
  assert.deepEqual(read(dir, ".seam/contracts/components-button.json"), {
    id: "components-button",
    revision: 1,
    source: { code: "src/Button/Button.stories.js", tokens: ".seam/tokens.json" },
    owners: everyone,
    scenarios: ["components-button-default", "components-button-danger"],
    requirements: [{ id: "axe-clean", kind: "axe" }],
  });
  assert.deepEqual(read(dir, ".seam/owners.json"), { allowOverlap: true, owners: everyone });
  assert.deepEqual(read(dir, ".seam/tokens.json"), {});
  const scenarios = read(dir, ".seam/scenarios.json");
  assert.ok(Array.isArray(scenarios));
  assert.deepEqual(scenarios[2], {
    id: "components-tag-read-only",
    route: "/iframe.html?id=components-tag--read-only&viewMode=story",
    locator: "#storybook-root",
    state: "default",
    fixture: "default",
    viewport: "1280x800",
    theme: "light",
  });

  const checked = await run(["validate"], dir);
  assert.equal(checked.exitCode, 0);
  assert.match(checked.stdout, /4 valid, 0 invalid\n$/);
});

test("init points agreements at the project's own tokens file when it is named", async () => {
  const dir = project();
  writeFileSync(join(dir, "tokens.json"), "{}");
  const args = ["init", "--storybook", "storybook-static", "--owner", "octocat"];
  assert.equal((await run([...args, "--tokens", "missing.json"], dir)).exitCode, 1);
  assert.equal(existsSync(join(dir, ".seam")), false);
  assert.equal((await run([...args, "--tokens", "tokens.json"], dir)).exitCode, 0);
  assert.equal(existsSync(join(dir, ".seam/tokens.json")), false);
  assert.match(
    readFileSync(join(dir, ".seam/contracts/components-tag.json"), "utf8"),
    /"tokens": "tokens.json"/,
  );
});

test("init never writes over a .seam folder", async () => {
  const dir = project();
  mkdirSync(join(dir, ".seam"));
  const result = await run(["init", "--storybook", "storybook-static", "--owner", "octocat"], dir);
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /already has a \.seam folder\. Nothing was written\./);
  assert.deepEqual(readdirSync(join(dir, ".seam")), []);
});

test("init needs a named owner and a real Storybook index, and writes nothing without them", async () => {
  const dir = project({ stories: {} });
  for (const args of [
    ["init"],
    ["init", "--storybook", "storybook-static"],
    ["init", "--storybook", "storybook-static", "--owner", "not a login"],
  ]) {
    const result = await run(args, dir);
    assert.equal(result.exitCode, 2, args.join(" "));
    assert.match(result.stderr, /Usage: seam init/);
  }
  const old = await run(["init", "--storybook", "storybook-static", "--owner", "octocat"], dir);
  assert.equal(old.exitCode, 1);
  assert.match(old.stderr, /not a Storybook index.*\nNothing was written\./);
  const none = await run(["init", "--storybook", "nowhere", "--owner", "octocat"], dir);
  assert.equal(none.exitCode, 1);
  assert.equal(existsSync(join(dir, ".seam")), false);
});
