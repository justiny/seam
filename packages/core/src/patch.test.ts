import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPatch, validatePatch } from "./patch.ts";

const doc = { revision: 4, requirements: [{ id: "a", max: 6 }, { id: "b" }], "a/b": { "~": 1 } };

test("replace, add, remove and test apply in order, and leave the original alone", () => {
  const result = applyPatch(doc, [
    { op: "test", path: "/requirements/0/id", value: "a" },
    { op: "replace", path: "/requirements/0/max", value: 8 },
    { op: "add", path: "/requirements/-", value: { id: "c" } },
    { op: "add", path: "/requirements/0", value: { id: "first" } },
    { op: "remove", path: "/requirements/2" },
    { op: "add", path: "/note", value: "new" },
    { op: "replace", path: "/revision", value: 5 },
  ]);
  assert.deepEqual(result, {
    ok: true,
    value: {
      revision: 5,
      requirements: [{ id: "first" }, { id: "a", max: 8 }, { id: "c" }],
      "a/b": { "~": 1 },
      note: "new",
    },
  });
  assert.equal(doc.requirements[0]?.max, 6);
});

test("a pointer's ~1 and ~0 escapes are read", () => {
  assert.deepEqual(applyPatch(doc, [{ op: "replace", path: "/a~1b/~0", value: 2 }]), {
    ok: true,
    value: { ...doc, "a/b": { "~": 2 } },
  });
});

test("an operation that cannot be applied stops the patch and names itself", () => {
  const cases: [string, Parameters<typeof applyPatch>[1]][] = [
    ["test failed at /requirements/0/id", [{ op: "test", path: "/requirements/0/id", value: "b" }]],
    ["nothing at /requirements/0/min", [{ op: "replace", path: "/requirements/0/min", value: 1 }]],
    ["nothing at /requirements/9", [{ op: "remove", path: "/requirements/9" }]],
    ["nothing at /nope/x", [{ op: "add", path: "/nope/x", value: 1 }]],
    ['"x" is not a list index', [{ op: "replace", path: "/requirements/x", value: 1 }]],
    ["index 5 is past the end of the list", [{ op: "add", path: "/requirements/5", value: 1 }]],
    ["the whole document cannot be removed", [{ op: "remove", path: "" }]],
  ];
  for (const [message, patch] of cases) {
    assert.deepEqual(applyPatch(doc, patch), {
      ok: false,
      errors: [{ code: "patch/cannot-apply", pointer: "/0", message }],
    });
  }
  const second = applyPatch(doc, [
    { op: "replace", path: "/revision", value: 5 },
    { op: "remove", path: "/missing" },
  ]);
  assert.equal(!second.ok && second.errors[0]?.pointer, "/1");
});

test("validatePatch accepts the four operations and refuses anything else", () => {
  const good = [
    { op: "test", path: "/a", value: 1 },
    { op: "remove", path: "/a" },
  ];
  assert.deepEqual(validatePatch(good), { ok: true, patch: good });
  const codes = (value: unknown) => {
    const result = validatePatch(value);
    return result.ok ? [] : result.errors.map((e) => `${e.code} ${e.pointer}`);
  };
  assert.deepEqual(codes([]), ["patch/not-a-list "]);
  assert.deepEqual(codes({ op: "add" }), ["patch/not-a-list "]);
  assert.deepEqual(
    codes([
      { op: "move", path: "/a", from: "/b" },
      { op: "add", path: "a", value: 1 },
      { op: "replace", path: "/a" },
      "nope",
    ]),
    ["patch/unknown-op /0", "patch/bad-path /1", "patch/no-value /2", "patch/unknown-op /3"],
  );
});
