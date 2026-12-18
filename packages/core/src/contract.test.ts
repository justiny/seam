import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ASSERTION_KINDS, loadContract, schemaErrors, validateContract } from "./contract.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const pilotPath = join(repoRoot, ".seam", "contracts", "plan-card.json");
const fixture = (name: string) =>
  join(import.meta.dirname, "fixtures", "contracts", `${name}.json`);

function pilot(): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(pilotPath, "utf8"));
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  // These tests swap requirements in and out, so they start without the pilot's exception.
  const copy: Record<string, unknown> = { ...value };
  delete copy.exceptions;
  return copy;
}

function codesAt(path: string): string[] {
  const result = loadContract(path);
  assert.equal(result.ok, false);
  return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
}

test("the hand-written pilot contract validates", () => {
  const result = loadContract(pilotPath);
  assert.deepEqual(result.ok ? [] : result.errors, []);
  assert.ok(result.ok);
  assert.equal(result.contract.id, "plan-card");
  assert.equal(result.contract.requirements.length, 8);
});

test("the pilot contract carries the padding rule the fixture breaks", () => {
  const result = loadContract(pilotPath);
  assert.ok(result.ok);
  const padding = result.contract.requirements.filter((r) => r.id.startsWith("padding-"));
  assert.deepEqual(
    padding.map((r) => [r.id, r.kind, "token" in r ? r.token : undefined]),
    [
      ["padding-binding", "token-binding", "space.6"],
      ["padding-rendered", "style-equals-token", "space.6"],
    ],
  );
});

// P2 exit check: five broken fixtures each fail with the expected error code. P6 added two more.
const broken: [name: string, expected: string[]][] = [
  ["duplicate-requirement-id", ["contract/duplicate-requirement-id /requirements/1/id"]],
  ["empty-owner-group", ["contract/empty-owner-group /owners/accessibility"]],
  ["unknown-assertion-kind", ["contract/unknown-assertion-kind /requirements/2/kind"]],
  ["observed-field", ["contract/observed-field /requirements/1/observed"]],
  ["missing-field", ["schema/required /requirements/4/height"]],
  // P6: a token-binding needs to know which stylesheets to read and which selector a part uses.
  ["missing-styles", ["contract/missing-styles /source/styles"]],
  ["unmapped-part", ["contract/unmapped-part /requirements/0/part"]],
  // P7: an accessible-name pattern has to be a regular expression.
  ["invalid-pattern", ["contract/invalid-pattern /requirements/6/pattern"]],
];

for (const [name, expected] of broken) {
  test(`broken fixture ${name} fails with exactly ${expected.join(", ")}`, () => {
    assert.deepEqual(codesAt(fixture(name)), expected);
  });
}

// Exit check: the schema rejects an unknown assertion kind.
test("the schema itself rejects an unknown assertion kind", () => {
  const contract = pilot();
  contract.requirements = [{ id: "x", kind: "looks-right" }];
  assert.deepEqual(
    schemaErrors(contract).map((error) => `${error.code} ${error.pointer}`),
    ["schema/enum /requirements/0/kind"],
  );
});

test("the schema accepts every listed assertion kind and no others", () => {
  const schema: unknown = JSON.parse(
    readFileSync(join(repoRoot, "schemas", "contract.schema.json"), "utf8"),
  );
  assert.ok(typeof schema === "object" && schema !== null);
  const text = JSON.stringify(schema);
  for (const kind of ASSERTION_KINDS) {
    assert.ok(text.includes(`"const":"${kind}"`), `${kind} has no branch in the schema`);
  }
  assert.equal(text.match(/"const":/g)?.length, ASSERTION_KINDS.length);
});

// Exit check: the schema rejects any field named `observed` (INV-3).
test("the schema itself rejects a field named observed wherever it is put", () => {
  const places: [where: string, edit: (contract: Record<string, unknown>) => void][] = [
    ["", (c) => Object.assign(c, { observed: "20px" })],
    ["/source", (c) => Object.assign(c, { source: { ...Object(c.source), observed: 1 } })],
    ["/owners", (c) => Object.assign(c, { owners: { ...Object(c.owners), observed: ["x"] } })],
    [
      "/requirements/0",
      (c) =>
        Object.assign(c, {
          requirements: [{ id: "x", kind: "manual", statement: "s", observed: true }],
        }),
    ],
  ];
  for (const [where, edit] of places) {
    const contract = pilot();
    edit(contract);
    assert.deepEqual(
      schemaErrors(contract).map((error) => `${error.code} ${error.pointer}`),
      [`schema/additionalProperties ${where}/observed`],
      `observed at "${where}"`,
    );
    const result = validateContract(contract);
    assert.ok(!result.ok);
    assert.deepEqual(
      result.errors.map((error) => `${error.code} ${error.pointer}`),
      [`contract/observed-field ${where}/observed`],
    );
  }
});

test("a requirement of any kind may name the owner group it speaks to, and only a real one", () => {
  const contract = pilot();
  assert.ok(Array.isArray(contract.requirements));
  contract.requirements = contract.requirements.map((requirement: object, i: number) => ({
    ...requirement,
    concern: (["appearance", "behavior", "accessibility"] as const)[i % 3],
  }));
  assert.deepEqual(validateContract(contract), { ok: true, contract });
  contract.requirements = [{ id: "x", kind: "manual", statement: "s", concern: "legal" }];
  const result = validateContract(contract);
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => `${error.code} ${error.pointer}`),
    ["schema/enum /requirements/0/concern"],
  );
});

test("a field belonging to another kind is refused", () => {
  const contract = pilot();
  contract.requirements = [{ id: "x", kind: "manual", statement: "s", token: "space.6" }];
  const result = validateContract(contract);
  assert.ok(!result.ok);
  assert.deepEqual(
    result.errors.map((error) => `${error.code} ${error.pointer}`),
    ["schema/additionalProperties /requirements/0/token"],
  );
});

test("a missing file and invalid JSON each get their own code", () => {
  assert.deepEqual(codesAt(fixture("does-not-exist")), ["contract/unreadable "]);
  assert.deepEqual(codesAt(join(repoRoot, "AGENTS.md")), ["contract/invalid-json "]);
});

test("values that are not objects are refused, not thrown on", () => {
  for (const value of [null, 3, "contract", []]) {
    const result = validateContract(value);
    assert.ok(!result.ok);
    assert.deepEqual(
      result.errors.map((error) => `${error.code} ${error.pointer}`),
      ["schema/type "],
    );
  }
});

test("a contract with no token-binding needs neither styles nor parts", () => {
  const contract = pilot();
  contract.source = { code: "a", tokens: "b" };
  contract.requirements = [{ id: "x", kind: "manual", statement: "s" }];
  assert.deepEqual(validateContract(contract).ok, true);
});

test("styles and parts are checked for shape", () => {
  const codes = (source: Record<string, unknown>) => {
    const contract = pilot();
    contract.source = { code: "a", tokens: "b", ...source };
    contract.requirements = [{ id: "x", kind: "manual", statement: "s" }];
    const result = validateContract(contract);
    return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
  };
  assert.deepEqual(codes({ styles: [] }), ["schema/minItems /source/styles"]);
  assert.deepEqual(codes({ parts: { root: "" } }), ["schema/minLength /source/parts/root"]);
  assert.deepEqual(codes({ parts: { Root: ".card" } }).length > 0, true);
});

test("an exception must name a requirement and a scenario the contract has", () => {
  const codes = (exceptions: unknown) => {
    const contract = pilot();
    contract.exceptions = exceptions;
    const result = validateContract(contract);
    return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
  };
  assert.deepEqual(codes([]), []);
  assert.deepEqual(codes([{ requirement: "features-max", reason: "launch week" }]), []);
  assert.deepEqual(
    codes([{ requirement: "features-max", scenario: "checkout-long-list", reason: "r" }]),
    [],
  );
  assert.deepEqual(codes([{ requirement: "nope", reason: "r" }]), [
    "contract/unknown-exception-requirement /exceptions/0/requirement",
  ]);
  assert.deepEqual(codes([{ requirement: "features-max", scenario: "nope", reason: "r" }]), [
    "contract/unknown-exception-scenario /exceptions/0/scenario",
  ]);
  assert.deepEqual(codes([{ requirement: "features-max" }]), [
    "schema/required /exceptions/0/reason",
  ]);
  assert.deepEqual(codes([{ requirement: "features-max", reason: "r", observed: "7" }]), [
    "contract/observed-field /exceptions/0/observed",
  ]);
});

test("the axe kind takes no fields beyond id and kind", () => {
  const codes = (requirement: unknown) => {
    const contract = pilot();
    contract.requirements = [requirement];
    contract.source = { code: "a", tokens: "b" };
    const result = validateContract(contract);
    return result.ok ? [] : result.errors.map((error) => `${error.code} ${error.pointer}`);
  };
  assert.deepEqual(codes({ id: "axe-clean", kind: "axe" }), []);
  assert.deepEqual(codes({ id: "axe-clean", kind: "axe", part: "root" }), [
    "schema/additionalProperties /requirements/0/part",
  ]);
});
