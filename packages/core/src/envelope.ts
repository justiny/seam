// What every answer carries, from the local server and the MCP server alike: the contract
// revisions in the checkout, and the latest scan's time and coverage. A reader, person or
// agent, always knows how fresh and how complete the answer is.

import { resolve } from "node:path";
import { runTime } from "./bundle.ts";
import { type Contract, loadContract } from "./contract.ts";
import { DB_FILE, readIndex } from "./index-db.ts";
import { contractPaths } from "./workspace.ts";

export interface Envelope {
  /** Revision of each contract in the checkout, by id. */
  contractRevision: Record<string, number>;
  latestScan: { run: string; build: string; time: string } | null;
  coverage: { checked: string[]; notChecked: { scenario: string; reason: string }[] } | null;
}

/** Every contract in the checkout that loads. One that does not is left out. */
export function readContracts(root: string): Contract[] {
  return contractPaths(root).flatMap((path) => {
    const loaded = loadContract(path);
    return loaded.ok ? [loaded.contract] : [];
  });
}

export function readEnvelope(root: string): Envelope {
  const index = readIndex(resolve(root, DB_FILE));
  const scan = index.ok ? index.index.latestScan : undefined;
  return {
    contractRevision: Object.fromEntries(readContracts(root).map((c) => [c.id, c.revision])),
    latestScan:
      scan === undefined ? null : { run: scan.run, build: scan.build, time: runTime(scan.run) },
    coverage: scan === undefined ? null : { checked: scan.checked, notChecked: scan.notChecked },
  };
}
