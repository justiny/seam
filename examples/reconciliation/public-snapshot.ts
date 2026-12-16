// A publication is tied to the exact practice assets the scanner measured.
// Only the explicit refresh command needs Chromium. Never search for a user's local exports.
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadContract, loadScenarios, validateBundle } from "@seam/core";
import { buildPilot } from "./build.ts";
import { brief, cleanCommit, collect } from "./evidence.ts";

const root = resolve(import.meta.dirname, "../..");
const file = join(import.meta.dirname, "public-snapshot.json");
const pilot = join(root, ".seam/pilots/reconciliation");

export function fingerprint(dir: string) {
  const hash = createHash("sha256");
  for (const path of readdirSync(dir).sort()) {
    if (path !== "seam-build.json") {
      hash
        .update(path)
        .update("\0")
        .update(readFileSync(join(dir, path)));
    }
  }
  for (const file of [
    join(pilot, "contract.json"),
    join(pilot, "scenarios.json"),
    join(root, "tokens/tokens.json"),
  ]) {
    hash.update(readFileSync(file));
  }
  return hash.digest("hex");
}

export async function publicReview(site: string): Promise<Awaited<ReturnType<typeof collect>>> {
  const snapshot = JSON.parse(readFileSync(file, "utf8"));
  const checked = validateBundle(snapshot.bundle);
  const contract = loadContract(join(pilot, "contract.json"));
  const scenarios = loadScenarios(join(pilot, "scenarios.json"));
  if (!checked.ok || !contract.ok || !scenarios.ok) throw new Error("Invalid public evidence");
  const { bundle } = checked;
  await buildPilot(site);
  if (fingerprint(site) !== snapshot.digest)
    throw new Error(
      "Practice assets or agreement changed. Run npm run pilot:snapshot from the clean commit before publishing.",
    );
  const counts = new Map<string, number>();
  for (const { id } of scenarios.scenarios) {
    const count = snapshot.counts[id];
    if (!Number.isInteger(count) || count < 0 || count > 12) throw new Error("Invalid row count");
    counts.set(id, count);
  }
  const summary = brief(bundle, contract.contract, scenarios.scenarios, counts);
  const [input] = bundle.inputs.contracts;
  if (
    !summary.complete ||
    bundle.inputs.contracts.length !== 1 ||
    input?.id !== contract.contract.id ||
    input.revision !== contract.contract.revision ||
    input.commit !== bundle.inputs.build ||
    bundle.observations.some((o) => o.evidence || o.contract !== input.id)
  )
    throw new Error("Expected a complete fictional practice scan without artifacts");
  return {
    bundle,
    counts,
    contract: contract.contract,
    scenarios: scenarios.scenarios,
    artifacts: [],
    ...summary,
  };
}

if (import.meta.main) {
  const commit = cleanCommit(root);
  const temp = mkdtempSync(join(tmpdir(), "seam-public-"));
  try {
    const result = await collect(commit, temp);
    if (!result.complete || result.artifacts.length || cleanCommit(root) !== commit)
      throw new Error("Cannot publish this scan");
    writeFileSync(
      file,
      `${JSON.stringify(
        {
          digest: fingerprint(temp),
          counts: Object.fromEntries(result.counts),
          bundle: result.bundle,
        },
        null,
        2,
      )}\n`,
    );
    console.log("Review the fictional scan before committing", file);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
