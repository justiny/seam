import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContract } from "./contract.ts";
import { listUsages } from "./usages.ts";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

test("usages list the contract's scenarios and the files that import its source, by kind", () => {
  const root = mkdtempSync(join(tmpdir(), "seam-usages-"));
  for (const path of [".seam", "examples/checkout/src"]) {
    cpSync(join(repoRoot, path), join(root, path), { recursive: true });
  }
  const write = (path: string, text: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  // Imports in several forms, and things that must not match.
  write(
    "app/a.ts",
    'import {\n  createPlanCard,\n} from "../examples/checkout/src/components/PlanCard.ts";\n',
  );
  write("app/b.js", 'const card = await import("../examples/checkout/src/components/PlanCard");\n');
  write("app/c.ts", 'import "./PlanCard.ts";\nimport { x } from "plan-card";\n// PlanCard.ts\n');
  write(
    "node_modules/x/index.js",
    'import "../../examples/checkout/src/components/PlanCard.js";\n',
  );
  write("dist/y.js", 'import "../examples/checkout/src/components/PlanCard.js";\n');

  const contract = loadContract(join(root, ".seam/contracts/plan-card.json"));
  assert.ok(contract.ok);
  const usages = listUsages(root, contract.contract);
  assert.deepEqual(
    usages.map((usage) =>
      usage.kind === "scenario"
        ? `scenario ${usage.scenario} ${usage.configured?.viewport}`
        : `import ${usage.file}:${usage.line}`,
    ),
    [
      "scenario checkout-default 1280x800",
      "scenario checkout-long-list 390x844",
      "import app/a.ts:3",
      "import app/b.js:1",
      "import examples/checkout/src/main.ts:3",
    ],
  );

  // A scenario the contract names but nothing configures is still listed, and says so.
  const orphan = listUsages(root, { ...contract.contract, scenarios: ["gone"] });
  assert.deepEqual(orphan[0], { kind: "scenario", scenario: "gone", configured: null });
  // A source file that is not there yields no imports, and no error.
  const missing = listUsages(root, {
    ...contract.contract,
    source: { ...contract.contract.source, code: "nowhere.ts#x" },
  });
  assert.deepEqual(
    missing.map((usage) => usage.kind),
    ["scenario", "scenario"],
  );
});
