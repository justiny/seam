import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { attestationFiles, attestationPath, validateAttestation } from "./attestation.ts";
import { validateWorkspace } from "./workspace.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const valid = {
  by: "example-tester",
  date: "2026-12-01",
  method: "VoiceOver",
  contractRevision: 3,
};

function codes(value: unknown): string[] {
  const result = validateAttestation(value);
  return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
}

function repoWith(files: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "seam-attest-"));
  cpSync(join(repoRoot, ".seam"), join(root, ".seam"), { recursive: true });
  const css = join("examples", "checkout", "src", "components", "plan-card.css");
  cpSync(join(repoRoot, css), join(root, css), { recursive: true });
  mkdirSync(join(root, "tokens"));
  cpSync(join(repoRoot, "tokens", "tokens.json"), join(root, "tokens", "tokens.json"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  }
  return root;
}

const report = (root: string) =>
  validateWorkspace(root)
    .filter((r) => r.path.includes("attestations"))
    .map((r) => (r.errors.length === 0 ? `ok ${r.summary}` : r.errors.map((e) => e.code).join()));

test("an attestation has by, date, method and contractRevision", () => {
  assert.deepEqual(codes(valid), []);
  const { method: _method, ...withoutMethod } = valid;
  assert.deepEqual(codes(withoutMethod), ["schema/required /method"]);
  assert.deepEqual(codes({ ...valid, contractRevision: 0 }), ["schema/minimum /contractRevision"]);
  assert.deepEqual(codes({ ...valid, by: "not a login" }), ["schema/pattern /by"]);
  assert.deepEqual(codes({ ...valid, observed: "works" }), [
    "schema/additionalProperties /observed",
  ]);
});

test("the date has to be a real day", () => {
  assert.deepEqual(codes({ ...valid, date: "1 Dec 2026" }), ["schema/pattern /date"]);
  assert.deepEqual(codes({ ...valid, date: "2026-13-45" }), ["attestation/invalid-date /date"]);
  assert.deepEqual(codes({ ...valid, date: "2026-02-30" }), ["attestation/invalid-date /date"]);
});

test("an attestation lives at .seam/attestations/<contract>/<requirement>.json", () => {
  const path = attestationPath("plan-card", "keyboard-and-screen-reader");
  assert.equal(path, ".seam/attestations/plan-card/keyboard-and-screen-reader.json");
  assert.deepEqual(attestationFiles(repoWith({ [path]: valid })), [
    { contract: "plan-card", requirement: "keyboard-and-screen-reader", path },
  ]);
});

test("the repo has no attestation yet: nobody has recorded a hand test", () => {
  assert.deepEqual(attestationFiles(repoRoot), []);
});

test("validate accepts an attestation for a manual requirement", () => {
  const path = attestationPath("plan-card", "keyboard-and-screen-reader");
  assert.deepEqual(report(repoWith({ [path]: valid })), [
    "ok by example-tester on 2026-12-01 for revision 3",
  ]);
});

test("validate refuses an attestation that belongs to nothing, or to a scripted check", () => {
  assert.deepEqual(report(repoWith({ [attestationPath("other-card", "x")]: valid })), [
    "attestation/unknown-contract",
  ]);
  assert.deepEqual(report(repoWith({ [attestationPath("plan-card", "nope")]: valid })), [
    "attestation/unknown-requirement",
  ]);
  assert.deepEqual(report(repoWith({ [attestationPath("plan-card", "target-size")]: valid })), [
    "attestation/not-manual",
  ]);
  const path = attestationPath("plan-card", "keyboard-and-screen-reader");
  assert.deepEqual(report(repoWith({ [path]: { by: "x" } })), [
    "schema/required,schema/required,schema/required",
  ]);
});
