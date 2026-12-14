import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Contract, Tokens } from "@seam/core";
import { checkManual } from "./manual.ts";

const tokens: Tokens = { revision: "000000000000", tree: {} };
const contract: Contract = {
  id: "card",
  revision: 3,
  source: { code: "card.ts", tokens: "tokens.json" },
  owners: { appearance: ["a"], behavior: ["a"], accessibility: ["a"] },
  scenarios: ["s"],
  requirements: [
    { id: "by-hand", kind: "manual", statement: "Works by keyboard." },
    { id: "size", kind: "min-size", part: "action", width: 44, height: 44 },
  ],
};

function check(attestation?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "seam-manual-"));
  if (attestation !== undefined) {
    mkdirSync(join(root, ".seam", "attestations", "card"), { recursive: true });
    const text = typeof attestation === "string" ? attestation : JSON.stringify(attestation);
    writeFileSync(join(root, ".seam", "attestations", "card", "by-hand.json"), text);
  }
  const results = checkManual(root, [{ contract, tokens }]);
  assert.equal(results.length, 1, "only manual requirements are checked");
  const [result] = results;
  assert.ok(result);
  assert.equal(result.expected, "attested for revision 3");
  return `${result.outcome} | ${result.observed} | ${result.evidence ?? "-"}`;
}

const attestation = {
  by: "example-tester",
  date: "2026-12-01",
  method: "VoiceOver",
  contractRevision: 3,
};
const file = ".seam/attestations/card/by-hand.json";

test("no attestation needs a person, as missing", () => {
  assert.equal(check(), "needs-person | missing: no attestation | -");
});

test("an attestation for the current revision passes and names who, when and how", () => {
  assert.equal(
    check(attestation),
    `pass | attested by example-tester on 2026-12-01: VoiceOver | ${file}`,
  );
});

test("an attestation for an older revision needs a person, as stale", () => {
  assert.equal(
    check({ ...attestation, contractRevision: 2 }),
    `needs-person | stale: attested for revision 2 by example-tester on 2026-12-01 | ${file}`,
  );
});

test("an attestation for a later revision is also stale: it is not for this contract", () => {
  assert.match(check({ ...attestation, contractRevision: 4 }), /^needs-person \| stale: /);
});

test("a broken attestation file needs a person and never passes", () => {
  assert.equal(check("{"), `needs-person | missing: the attestation file is not valid | ${file}`);
  assert.equal(
    check({ by: "example-tester" }),
    `needs-person | missing: the attestation file is not valid | ${file}`,
  );
});
