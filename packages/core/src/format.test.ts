import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { formatSigned } from "./format.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

function jsonFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return jsonFiles(path);
    return name.endsWith(".json") ? [path] : [];
  });
}

test("every signed file in this repo comes back byte for byte", () => {
  const files = jsonFiles(join(repoRoot, ".seam"));
  assert.ok(files.length >= 3);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    assert.equal(formatSigned(JSON.parse(text)), text, file);
  }
});

test("a list of plain values stays on one line until it would pass 100 columns", () => {
  assert.equal(formatSigned({ a: ["x", 1, true, null] }), '{\n  "a": ["x", 1, true, null]\n}\n');
  const long = Array.from({ length: 12 }, (_, i) => `scenario-${i}`);
  const text = formatSigned({ scenarios: long });
  assert.equal(text.split("\n")[1], '  "scenarios": [');
  assert.equal(text.split("\n")[2], '    "scenario-0",');
  assert.ok(text.split("\n").every((line) => line.length <= 100));
  assert.deepEqual(JSON.parse(text), { scenarios: long });
});

test("objects and lists of objects are written one entry per line", () => {
  assert.equal(
    formatSigned({ list: [{ a: 1 }], empty: [], none: {} }),
    '{\n  "list": [\n    {\n      "a": 1\n    }\n  ],\n  "empty": [],\n  "none": {}\n}\n',
  );
});
