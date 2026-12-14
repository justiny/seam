import assert from "node:assert/strict";
import { test } from "node:test";
import { diffContracts } from "./contract-diff.ts";

const file = (revision: number, requirements: object[], extra: object = {}) =>
  JSON.stringify({
    id: "plan-card",
    revision,
    owners: { appearance: ["ana"] },
    requirements,
    ...extra,
  });

test("requirements are reported as added, changed or removed, with the fields that differ", () => {
  const diff = diffContracts(
    file(4, [
      { id: "limit", kind: "max-count", max: 6 },
      { id: "same", kind: "axe" },
      { id: "gone", kind: "axe" },
    ]),
    file(5, [
      { id: "limit", kind: "max-count", max: 8 },
      { id: "same", kind: "axe" },
      { id: "new", kind: "axe" },
    ]),
  );
  assert.deepEqual(diff, {
    baseRevision: 4,
    headRevision: 5,
    requirements: [
      {
        id: "limit",
        change: "changed",
        before: { id: "limit", kind: "max-count", max: 6 },
        after: { id: "limit", kind: "max-count", max: 8 },
        fields: ["max"],
      },
      { id: "new", change: "added", after: { id: "new", kind: "axe" } },
      { id: "gone", change: "removed", before: { id: "gone", kind: "axe" } },
    ],
    unchanged: 1,
    otherFields: [],
    unreadable: false,
  });
});

test("a change outside the requirements is named by its top-level field", () => {
  const diff = diffContracts(
    file(4, []),
    file(5, [], {
      owners: { appearance: ["mallory"] },
      exceptions: [{ requirement: "x", reason: "y" }],
    }),
  );
  assert.deepEqual(diff.otherFields, ["owners", "exceptions"]);
  assert.deepEqual(diff.requirements, []);
});

test("a new file, a deleted file and an unreadable head are all handled", () => {
  const added = diffContracts(undefined, file(1, [{ id: "a", kind: "axe" }]));
  assert.equal(added.baseRevision, undefined);
  assert.deepEqual(
    added.requirements.map((r) => `${r.id} ${r.change}`),
    ["a added"],
  );

  const deleted = diffContracts(file(3, [{ id: "a", kind: "axe" }]), undefined);
  assert.equal(deleted.headRevision, undefined);
  assert.deepEqual(
    deleted.requirements.map((r) => `${r.id} ${r.change}`),
    ["a removed"],
  );
  assert.equal(deleted.unreadable, false);

  const broken = diffContracts(file(3, [{ id: "a", kind: "axe" }]), "{ not json");
  assert.equal(broken.unreadable, true);
  assert.deepEqual(
    broken.requirements.map((r) => `${r.id} ${r.change}`),
    ["a removed"],
  );
});
