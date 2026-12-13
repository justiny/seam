import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadTokens, resolveToken } from "./tokens.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

function write(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "seam-tokens-")), "tokens.json");
  writeFileSync(path, content);
  return path;
}

function load(path: string) {
  const result = loadTokens(path);
  assert.ok(result.ok);
  return result.tokens;
}

test("space.6 resolves to 24px in the repo's tokens", () => {
  const tokens = load(join(repoRoot, "tokens", "tokens.json"));
  assert.deepEqual(resolveToken(tokens, "space.6"), { value: "24px", revision: tokens.revision });
  assert.match(tokens.revision, /^[0-9a-f]{12}$/);
});

test("nested names and hyphenated keys resolve", () => {
  const tokens = load(join(repoRoot, "tokens", "tokens.json"));
  assert.equal(resolveToken(tokens, "font.size.price")?.value, "32px");
  assert.equal(resolveToken(tokens, "color.on-accent")?.value, "#ffffff");
});

test("a missing name, a group, and inherited keys do not resolve", () => {
  const tokens = load(join(repoRoot, "tokens", "tokens.json"));
  for (const name of ["space.7", "space", "", "space.6.px", "toString", "space.constructor"]) {
    assert.equal(resolveToken(tokens, name), undefined, name);
  }
});

test("the revision is the same for the same bytes and changes with any byte", () => {
  const a = load(write('{"space":{"6":"24px"}}'));
  const same = load(write('{"space":{"6":"24px"}}'));
  const value = load(write('{"space":{"6":"20px"}}'));
  const whitespace = load(write('{"space":{"6":"24px"}}\n'));
  assert.equal(a.revision, same.revision);
  assert.notEqual(a.revision, value.revision);
  assert.notEqual(a.revision, whitespace.revision);
});

test("unusable tokens files are reported with a code", () => {
  const code = (path: string) => {
    const result = loadTokens(path);
    return result.ok ? "ok" : result.errors.map((error) => error.code).join();
  };
  assert.equal(code(join(repoRoot, "tokens", "nope.json")), "tokens/unreadable");
  assert.equal(code(write("{")), "tokens/invalid-json");
  assert.equal(code(write('{"space":{"6":24}}')), "tokens/invalid-shape");
  assert.equal(code(write("[]")), "tokens/invalid-shape");
});
