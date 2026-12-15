import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadOwners, OWNERS_PATH, validateOwners } from "./owners.ts";
import { validateWorkspace } from "./workspace.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const groups = { appearance: ["ana"], behavior: ["ben"], accessibility: ["cy"] };

function codes(value: unknown): string[] {
  const result = validateOwners(value);
  return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
}

test("the owners file has allowOverlap and one or more logins in each group", () => {
  assert.deepEqual(codes({ allowOverlap: false, owners: groups }), []);
  assert.deepEqual(codes({ owners: groups }), ["schema/required /allowOverlap"]);
  assert.deepEqual(codes({ allowOverlap: true, owners: { ...groups, behavior: [] } }), [
    "schema/minItems /owners/behavior",
  ]);
  assert.deepEqual(codes({ allowOverlap: true, owners: { ...groups, design: ["x"] } }), [
    "schema/additionalProperties /owners/design",
  ]);
});

test("a missing owners file is not an error", () => {
  assert.deepEqual(loadOwners(join(repoRoot, "nope", "owners.json")), {
    ok: true,
    owners: undefined,
  });
});

test("the pilot's owners file lets its one owner count for every group", () => {
  const loaded = loadOwners(join(repoRoot, OWNERS_PATH));
  assert.ok(loaded.ok);
  // The agents list changes by signed pull request, so it is not pinned here.
  assert.equal(loaded.owners?.allowOverlap, true);
  assert.deepEqual(loaded.owners?.owners, {
    appearance: ["justiny"],
    behavior: ["justiny"],
    accessibility: ["justiny"],
  });
  const report = validateWorkspace(repoRoot).find((file) => file.path === OWNERS_PATH);
  assert.deepEqual(report, { path: OWNERS_PATH, summary: "allowOverlap true", errors: [] });
});
