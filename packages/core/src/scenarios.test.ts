import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadScenarios, type Scenario, validateScenarios } from "./scenarios.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

const scenario: Scenario = {
  id: "checkout-default",
  route: "/checkout",
  locator: "[data-seam='plan-card']",
  state: "default",
  fixture: "plans",
  viewport: "1280x800",
  theme: "light",
};

function codes(value: unknown): string[] {
  const result = validateScenarios(value);
  return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
}

test("the repo's scenario list holds the two pilot scenarios", () => {
  const result = loadScenarios(join(repoRoot, ".seam", "scenarios.json"));
  assert.ok(result.ok);
  assert.deepEqual(
    result.scenarios.map((s) => [s.id, s.fixture, s.viewport]),
    [
      ["checkout-default", "plans", "1280x800"],
      ["checkout-long-list", "plans-long", "390x844"],
    ],
  );
});

test("a valid list passes and an empty list is allowed", () => {
  assert.deepEqual(codes([scenario]), []);
  assert.deepEqual(codes([]), []);
});

test("two scenarios with one id are refused", () => {
  assert.deepEqual(codes([scenario, { ...scenario }]), ["scenarios/duplicate-id /1/id"]);
});

test("each field is checked", () => {
  const { theme: _theme, ...withoutTheme } = scenario;
  assert.deepEqual(codes([withoutTheme]), ["schema/required /0/theme"]);
  assert.deepEqual(codes([{ ...scenario, viewport: "wide" }]), ["schema/pattern /0/viewport"]);
  // A query is allowed, as in a Storybook story's address. A fragment is not.
  assert.deepEqual(codes([{ ...scenario, route: "/iframe.html?id=button--default" }]), []);
  assert.deepEqual(codes([{ ...scenario, route: "/checkout#plans" }]), ["schema/pattern /0/route"]);
  assert.deepEqual(codes([{ ...scenario, theme: "sepia" }]), ["schema/enum /0/theme"]);
  assert.deepEqual(codes([{ ...scenario, observed: "20px" }]), [
    "schema/additionalProperties /0/observed",
  ]);
  assert.deepEqual(codes({ scenarios: [] }), ["schema/type "]);
});

test("a missing file is reported, not thrown", () => {
  const result = loadScenarios(join(repoRoot, ".seam", "nope.json"));
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => error.code),
    ["scenarios/unreadable"],
  );
});
