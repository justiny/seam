import assert from "node:assert/strict";
import { test } from "node:test";
import { type ContractVersion, requirementHistory } from "./history.ts";

function version(n: number, text: string | undefined): ContractVersion {
  return {
    commit: String(n).repeat(40),
    time: `2026-12-1${n}T10:00:00.000Z`,
    author: "Example Person",
    subject: `change ${n}`,
    text,
  };
}
const file = (revision: number, requirements: object[]) =>
  JSON.stringify({ revision, requirements });

test("each requirement gets the commits that added, changed or removed it, newest first", () => {
  const history = requirementHistory([
    // Given out of order on purpose.
    version(3, file(3, [{ id: "padding", token: "space.6", part: "root" }, { id: "name" }])),
    version(
      1,
      file(1, [
        { id: "padding", token: "space.5" },
        { id: "limit", max: 6 },
      ]),
    ),
    version(
      2,
      file(2, [{ id: "padding", token: "space.5" }, { id: "limit", max: 6 }, { id: "name" }]),
    ),
  ]);
  const brief = (id: string) =>
    (history[id] ?? []).map((h) =>
      [h.subject, h.revision, h.change, ...(h.fields ?? [])].join(" "),
    );
  assert.deepEqual(brief("padding"), ["change 3 3 changed token part", "change 1 1 added"]);
  assert.deepEqual(brief("limit"), ["change 3 3 removed", "change 1 1 added"]);
  assert.deepEqual(brief("name"), ["change 2 2 added"]);
  assert.equal(history.padding?.[0]?.commit, "3".repeat(40));
});

test("a version that cannot be read is skipped, and a removed file removes every requirement", () => {
  const history = requirementHistory([
    version(1, file(1, [{ id: "a" }])),
    version(2, "{ not json"),
    version(3, JSON.stringify({ revision: 2 })),
    version(4, undefined),
    version(5, file(3, [{ id: "a" }])),
  ]);
  assert.deepEqual(
    history.a?.map((h) => `${h.subject} ${h.change}`),
    ["change 5 added", "change 4 removed", "change 1 added"],
  );
  assert.equal(history.a?.[1]?.revision, undefined);
});

test("no versions means no history", () => {
  assert.deepEqual(requirementHistory([]), {});
});
