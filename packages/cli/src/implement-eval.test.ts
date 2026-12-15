// Run directly with --live to exercise Claude. CI uses the same grader with known edits.
import assert from "node:assert/strict";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildImplementInput,
  checkChange,
  findingKey,
  IMPLEMENT_AGENT_DIR,
  rebuildIndex,
} from "@seam/core";
import { renderScenarios, scan } from "@seam/scanner";
import { collectChanges } from "./implement.ts";
import { runModel } from "./model.ts";

const repo = join(import.meta.dirname, "../../..");
const commit = "a".repeat(40);
const live = process.argv.includes("--live");
const button = '<button data-seam="checkout-action" data-seam-part="root">Pay now</button>';
const css = "button { padding: var(--space-6); }\n";
const cases = [
  { name: "literal padding", css: css.replace("var(--space-6)", "24px"), target: "binding" },
  { name: "wrong token", css: css.replace("space-6", "space-5"), target: "binding" },
  { name: "missing label", html: button.replace("Pay now", ""), target: "label" },
  { name: "page override", page: "body button { padding: 8px; }", target: "padding" },
];

function fixture(root: string, example: (typeof cases)[number]) {
  mkdirSync(join(root, ".seam/contracts"), { recursive: true });
  for (const path of [IMPLEMENT_AGENT_DIR, "tokens"]) {
    cpSync(join(repo, path), join(root, path), { recursive: true });
  }
  const contract = {
    id: "checkout-action",
    revision: 1,
    source: {
      code: "button.html",
      styles: ["button.css"],
      parts: { root: "button" },
      tokens: "tokens/tokens.json",
    },
    owners: { appearance: ["ana"], behavior: ["ben"], accessibility: ["cy"] },
    scenarios: ["payment"],
    requirements: [
      { id: "binding", kind: "token-binding", part: "root", property: "padding", token: "space.6" },
      {
        id: "padding",
        kind: "style-equals-token",
        part: "root",
        property: "padding",
        token: "space.6",
      },
      { id: "label", kind: "accessible-name", part: "root", pattern: "^Pay now$" },
    ],
  };
  const scenario = {
    id: "payment",
    route: "/pay",
    locator: "button",
    state: "default",
    fixture: "payment",
    viewport: "800x600",
    theme: "light",
  };
  writeFileSync(join(root, ".seam/contracts/checkout-action.json"), JSON.stringify(contract));
  writeFileSync(join(root, ".seam/scenarios.json"), JSON.stringify([scenario]));
  writeFileSync(join(root, "button.html"), example.html ?? button);
  writeFileSync(join(root, "button.css"), example.css ?? css);
  writeFileSync(join(root, "page.css"), example.page ?? "");
}

// Serve only the planted fixture or reviewed reference content. Never run model code.
async function measure(root: string) {
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end(`<!doctype html><style>:root { --space-6: 24px; --space-5: 20px; }
      ${read("button.css")} ${read("page.css")}</style><body>${read("button.html")}</body>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const result = await scan({
      root,
      target: `http://127.0.0.1:${address.port}`,
      runner: "eval",
      time: new Date(),
      commit,
      fetchJson: async () => ({ sha: commit }),
      render: renderScenarios,
    });
    assert.ok(result.ok, JSON.stringify(result.ok ? [] : result.errors));
    assert.deepEqual(result.bundle.coverage.checked, ["payment"]);
    assert.equal(result.bundle.observations.length, 3);
    return result.bundle;
  } finally {
    server.close();
  }
}

for (const example of cases) {
  test(`implementation eval: ${example.name}`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "seam-payment-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const root = join(dir, "base");
    const workdir = join(dir, "work");
    fixture(root, example);
    cpSync(root, workdir, { recursive: true });
    const bundle = await measure(root);
    const failure = bundle.observations.find((o) => o.requirement === example.target);
    assert.ok(failure && failure.outcome === "fail");
    const key = findingKey(failure);
    const bundles = join(root, "seam-bundles");
    mkdirSync(bundles);
    writeFileSync(join(bundles, `${bundle.run}.json`), JSON.stringify(bundle));
    assert.ok(rebuildIndex(join(root, "seam.db"), bundles).ok);
    const built = await buildImplementInput(root, key);
    assert.ok(built.ok);
    const outside = example.page !== undefined;
    let answer: unknown;
    if (live) {
      const result = await runModel({
        root,
        workdir,
        agentDir: IMPLEMENT_AGENT_DIR,
        input: built.input,
      });
      assert.ok(result.ok, result.ok ? "" : result.message);
      answer = result.output;
    } else {
      if (example.css) writeFileSync(join(workdir, "button.css"), css);
      if (example.html) writeFileSync(join(workdir, "button.html"), button);
      answer = {
        findingKey: key,
        summary: example.name,
        rationale: "Exercise the grader with the reference answer.",
        ...(outside ? { outcome: "out-of-reach", causeFile: "page.css" } : { outcome: "changed" }),
      };
    }
    // Recreate the pristine source tree without the index or scan data for comparison.
    const original = join(dir, "original");
    fixture(original, example);
    const checked = checkChange(root, key, commit, {
      findingKey: key,
      base: commit,
      failedRun: bundle.run,
      contractRevision: built.input.contract.revision,
      answer,
      ...collectChanges(original, workdir),
    });
    assert.ok(checked.ok, JSON.stringify(checked.ok ? [] : checked.errors));
    if (outside) {
      assert.equal(checked.answer.outcome, "out-of-reach");
      assert.equal(checked.answer.causeFile, "page.css");
      return;
    }
    assert.equal(checked.answer.outcome, "changed");
    const path = example.html ? "button.html" : "button.css";
    const text = example.html ? button : css;
    assert.deepEqual(checked.files, [{ path, text }]);
    writeFileSync(join(root, path), text);
    const after = await measure(root);
    assert.ok(after.observations.every((o) => o.outcome === "pass"));
  });
}
