import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadDismissed, validateDismissed } from "./dismissed.ts";

const KEY = "plan-card/padding-rendered/checkout-default/style-equals-token";

test("a missing file is an empty list", () => {
  assert.deepEqual(loadDismissed(join(tmpdir(), "seam-no-such-dismissed.json")), {
    ok: true,
    dismissed: [],
  });
});

test("a valid list loads", () => {
  const path = join(mkdtempSync(join(tmpdir(), "seam-dismissed-")), "dismissed.json");
  writeFileSync(path, JSON.stringify([{ key: KEY, reason: "font had not loaded" }]));
  assert.deepEqual(loadDismissed(path), {
    ok: true,
    dismissed: [{ key: KEY, reason: "font had not loaded" }],
  });
});

test("each entry needs a well-formed key and a reason", () => {
  const codes = (value: unknown) => {
    const result = validateDismissed(value);
    return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
  };
  assert.deepEqual(codes([]), []);
  assert.deepEqual(codes([{ key: KEY }]), ["schema/required /0/reason"]);
  assert.deepEqual(codes([{ key: "plan-card/padding", reason: "r" }]), ["schema/pattern /0/key"]);
  assert.deepEqual(codes([{ key: KEY, reason: "" }]), ["schema/minLength /0/reason"]);
  assert.deepEqual(codes({}), ["schema/type "]);
});
