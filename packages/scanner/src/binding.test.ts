import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Contract, Tokens } from "@seam/core";
import { checkBindings } from "./binding.ts";

const tokens: Tokens = {
  revision: "000000000000",
  tree: { space: { "5": "20px", "6": "24px" }, font: { size: { body: "16px" } } },
};

function contract(source: Partial<Contract["source"]> = {}): Contract {
  return {
    id: "card",
    revision: 1,
    source: {
      code: "card.ts",
      tokens: "tokens.json",
      styles: ["card.css"],
      parts: { root: "[data-seam='card']", title: ".card h2" },
      ...source,
    },
    owners: { appearance: ["a"], behavior: ["a"], accessibility: ["a"] },
    scenarios: ["s"],
    requirements: [
      { id: "padding", kind: "token-binding", part: "root", property: "padding", token: "space.6" },
      { id: "not-a-binding", kind: "manual", statement: "s" },
    ],
  };
}

/** Writes the stylesheets to a temp root and returns the padding result as one line. */
function check(css: string | Record<string, string>, input: Contract = contract()): string {
  const root = mkdtempSync(join(tmpdir(), "seam-binding-"));
  const files = typeof css === "string" ? { "card.css": css } : css;
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
  const results = checkBindings(root, [{ contract: input, tokens }]);
  assert.equal(results.length, 1, "only token-binding requirements are checked");
  const [result] = results;
  assert.ok(result);
  assert.deepEqual(
    [result.contract, result.requirement, result.expected],
    ["card", "padding", "space.6"],
  );
  return `${result.outcome} | ${result.observed} | ${result.evidence}`;
}

const rule = (declarations: string) =>
  `[data-seam="card"] {\n  color: red;\n  ${declarations}\n}\n`;

test("the token passes", () => {
  assert.equal(check(rule("padding: var(--space-6);")), "pass | space.6 | card.css:3");
  assert.equal(check(rule("padding: var( --space-6 );")), "pass | space.6 | card.css:3");
});

test("a literal fails, even when it equals the token's value", () => {
  assert.equal(check(rule("padding: 20px;")), "fail | literal 20px | card.css:3");
  assert.equal(check(rule("padding: 24px;")), "fail | literal 24px | card.css:3");
  assert.equal(check(rule("padding: 24px 24px;")), "fail | literal 24px 24px | card.css:3");
});

test("another token fails and is named as a token", () => {
  assert.equal(check(rule("padding: var(--space-5);")), "fail | other token space.5 | card.css:3");
  assert.equal(
    check(rule("padding: var(--font-size-body);")),
    "fail | other token font.size.body | card.css:3",
  );
  assert.equal(
    check(rule("padding: var(--mystery);")),
    "fail | other token --mystery | card.css:3",
  );
});

test("a fallback still goes through the token (ADR 0062)", () => {
  assert.equal(check(rule("padding: var(--space-6, 24px);")), "pass | space.6 | card.css:3");
  assert.equal(
    check(rule("padding: var(--space-6, var(--space-5, 1rem));")),
    "pass | space.6 | card.css:3",
  );
  assert.equal(
    check(rule("padding: var(--space-5, 24px);")),
    "fail | other token space.5 | card.css:3",
  );
  // Two values side by side are not one token, with or without fallbacks.
  assert.equal(
    check(rule("padding: var(--space-6, 24px) var(--space-6, 24px);")),
    "fail | literal var(--space-6, 24px) var(--space-6, 24px) | card.css:3",
  );
});

test("a token wrapped in something else is a literal", () => {
  assert.equal(
    check(rule("padding: calc(var(--space-6) * 1);")),
    "fail | literal calc(var(--space-6) * 1) | card.css:3",
  );
  assert.equal(
    check(rule("padding: var(--space-6) var(--space-5);")),
    "fail | literal var(--space-6) var(--space-5) | card.css:3",
  );
});

test("a property that is never declared fails, pointing at the rule or the stylesheet", () => {
  assert.equal(check(rule("margin: 0;")), "fail | not declared | card.css:1");
  assert.equal(check(".other { padding: var(--space-6); }"), "fail | not declared | card.css");
  assert.equal(check(""), "fail | not declared | card.css");
});

test("only rules with exactly the mapped selector count", () => {
  const css = [
    `[data-seam="card"] [data-seam-part="title"] { padding: 1px; }`,
    `.wrapper [data-seam="card"] { padding: 2px; }`,
    `[data-seam="card"]:hover { padding: 3px; }`,
    `[data-seam='card'] { padding: var(--space-6); }`,
  ].join("\n");
  assert.equal(check(css), "pass | space.6 | card.css:4");
});

test("a selector list counts when one of its selectors is the mapped one", () => {
  assert.equal(
    check(`.a,\n[data-seam="card"] ,\n.b { padding: 20px; }`),
    "fail | literal 20px | card.css:3",
  );
});

test("every declaration must use the token, including ones inside at-rules", () => {
  const later = `[data-seam="card"] { padding: var(--space-6); }\n[data-seam="card"] { padding: 20px; }`;
  assert.equal(check(later), "fail | literal 20px | card.css:2");
  const media = `[data-seam="card"] { padding: var(--space-6); }\n@media (max-width: 400px) {\n  [data-seam="card"] { padding: 12px; }\n}`;
  assert.equal(check(media), "fail | literal 12px | card.css:3");
  const both = `[data-seam="card"] { padding: var(--space-6); }\n@media print {\n  [data-seam="card"] { padding: var(--space-6); }\n}`;
  assert.equal(check(both), "pass | space.6 | card.css:3");
});

test("a longhand is a different property and is left alone", () => {
  assert.equal(
    check(rule("padding: var(--space-6);\n  padding-left: 4px;")),
    "pass | space.6 | card.css:3",
  );
});

test("several stylesheets are read in order", () => {
  const input = contract({ styles: ["base.css", "card.css"] });
  assert.equal(
    check(
      { "base.css": rule("padding: var(--space-6);"), "card.css": rule("padding: 20px;") },
      input,
    ),
    "fail | literal 20px | card.css:3",
  );
  assert.equal(
    check({ "base.css": "", "card.css": rule("padding: var(--space-6);") }, input),
    "pass | space.6 | card.css:3",
  );
});

test("a part with no selector fails as not declared", () => {
  assert.equal(
    check(rule("padding: var(--space-6);"), contract({ parts: {} })),
    "fail | not declared | card.css",
  );
});

test("a stylesheet that cannot be parsed throws, so the scan fails loudly", () => {
  assert.throws(() => check(`[data-seam="card"] { padding: 20px;`));
});
