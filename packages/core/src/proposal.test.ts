import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContract } from "./contract.ts";
import { checkProposal, listProposals, type Proposal, saveProposal } from "./proposal.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

/** A root with the real signed files and the token file the contract names. */
function root(): string {
  const dir = mkdtempSync(join(tmpdir(), "seam-proposal-"));
  for (const path of [".seam", "tokens", "examples/checkout/src/components"]) {
    cpSync(join(repoRoot, path), join(dir, path), { recursive: true });
  }
  return dir;
}

const pilot = loadContract(join(repoRoot, ".seam", "contracts", "plan-card.json"));
assert.ok(pilot.ok);
const REVISION = pilot.contract.revision;
const MAX = pilot.contract.requirements.findIndex((r) => r.id === "features-max");

function proposal(overrides: Partial<Proposal> = {}): Proposal {
  return {
    contract: "plan-card",
    baseRevision: REVISION,
    reason: "Team plans list eight features.",
    patch: [
      { op: "test", path: `/requirements/${MAX}/id`, value: "features-max" },
      { op: "replace", path: `/requirements/${MAX}/max`, value: 8 },
      { op: "replace", path: "/revision", value: REVISION + 1 },
    ],
    ...overrides,
  };
}

const codes = (value: unknown, dir = root()) => {
  const result = checkProposal(dir, value);
  return result.ok ? [] : result.errors.map((e) => e.code);
};

test("a proposal that applies and still validates is accepted, with the patched contract", () => {
  const result = checkProposal(root(), proposal());
  assert.ok(result.ok);
  assert.equal(result.contract.revision, REVISION + 1);
  const changed = result.contract.requirements[MAX];
  assert.equal(changed?.kind === "max-count" && changed.max, 8);
});

test("a proposal on a stale base revision is refused", () => {
  const result = checkProposal(root(), proposal({ baseRevision: REVISION - 1 }));
  assert.deepEqual(result, {
    ok: false,
    errors: [
      {
        code: "proposal/stale-base",
        pointer: "/baseRevision",
        message: `written against revision ${REVISION - 1}, but the contract is at revision ${REVISION}`,
      },
    ],
  });
});

test("a proposal is refused when its patch does not apply or breaks the contract", () => {
  const withPatch = (patch: Proposal["patch"]) => codes(proposal({ patch }));
  const bump = { op: "replace" as const, path: "/revision", value: REVISION + 1 };
  // The guard names another requirement.
  assert.deepEqual(
    withPatch([{ op: "test", path: `/requirements/${MAX}/id`, value: "other" }, bump]),
    ["patch/cannot-apply"],
  );
  // A value the schema refuses.
  assert.deepEqual(
    withPatch([{ op: "replace", path: `/requirements/${MAX}/max`, value: "many" }, bump]),
    ["schema/type"],
  );
  // The revision is not moved on by exactly one.
  assert.deepEqual(withPatch([{ op: "replace", path: `/requirements/${MAX}/max`, value: 8 }]), [
    "proposal/revision",
  ]);
  assert.deepEqual(withPatch([{ op: "replace", path: "/id", value: "other" }, bump]), [
    "proposal/changes-id",
  ]);
  // A token that does not exist is caught by the cross-file check.
  const padding = pilot.contract.requirements.findIndex((r) => r.id === "padding-binding");
  assert.deepEqual(
    withPatch([{ op: "replace", path: `/requirements/${padding}/token`, value: "space.99" }, bump]),
    ["contract/unknown-token"],
  );
  assert.deepEqual(withPatch([]), ["patch/not-a-list"]);
});

test("a proposal needs a known contract and a reason", () => {
  assert.deepEqual(codes(proposal({ contract: "nope" })), ["proposal/unknown-contract"]);
  assert.deepEqual(codes(proposal({ reason: "  " })), ["proposal/no-reason"]);
  assert.deepEqual(codes({ contract: "plan-card" }), ["proposal/invalid"]);
  assert.deepEqual(codes("nope"), ["proposal/invalid"]);
});

test("a saved proposal lands outside .seam and is listed newest first", () => {
  const dir = root();
  const before = readFileSync(join(dir, ".seam", "contracts", "plan-card.json"), "utf8");
  const first = saveProposal(dir, proposal(), new Date("2026-12-14T10:00:00.000Z"));
  const second = saveProposal(
    dir,
    proposal({ reason: "Second thought." }),
    new Date("2026-12-14T11:00:00.000Z"),
  );
  assert.equal(first.id, `plan-card-r${REVISION}-20261214T100000000Z`);
  assert.deepEqual(readdirSync(join(dir, "seam-proposals")).sort(), [
    `${first.id}.json`,
    `${second.id}.json`,
  ]);
  // The signed contract is untouched (INV-2).
  assert.equal(readFileSync(join(dir, ".seam", "contracts", "plan-card.json"), "utf8"), before);
  assert.equal(existsSync(join(dir, ".seam", "proposals")), false);

  writeFileSync(join(dir, "seam-proposals", "notes.json"), '{"not":"a proposal"}');
  writeFileSync(join(dir, "seam-proposals", "broken.json"), "{");
  assert.deepEqual(listProposals(dir), [second, first]);
  assert.deepEqual(listProposals(root()), []);
  // Two saves in the same millisecond do not overwrite each other.
  assert.throws(() => saveProposal(dir, proposal(), new Date("2026-12-14T10:00:00.000Z")));
});
