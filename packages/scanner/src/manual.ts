// Manual requirements: a script cannot check them, so it checks the record of a person who did.

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { attestationPath, loadAttestation } from "@seam/core";
import type { ContractInput } from "./rendered.ts";

/** One manual requirement's result. It holds for every scenario. */
export interface ManualResult {
  contract: string;
  requirement: string;
  expected: string;
  /** Starts with `missing:` or `stale:` when a person is needed. */
  observed: string;
  outcome: "pass" | "needs-person";
  /** The attestation file, when there is one. */
  evidence?: string;
}

/**
 * Reports `pass` for a manual requirement whose attestation matches the contract's current
 * revision. Otherwise it reports `needs-person`, as missing or stale. It never reports `fail`:
 * no measurement was taken (INV-4).
 */
export function checkManual(root: string, inputs: readonly ContractInput[]): ManualResult[] {
  return inputs.flatMap(({ contract }) =>
    contract.requirements.flatMap((requirement): ManualResult[] => {
      if (requirement.kind !== "manual") return [];
      const base = {
        contract: contract.id,
        requirement: requirement.id,
        expected: `attested for revision ${contract.revision}`,
      };
      const path = attestationPath(contract.id, requirement.id);
      if (!existsSync(resolve(root, path))) {
        return [{ ...base, observed: "missing: no attestation", outcome: "needs-person" }];
      }
      const loaded = loadAttestation(resolve(root, path));
      if (!loaded.ok) {
        const observed = "missing: the attestation file is not valid";
        return [{ ...base, observed, outcome: "needs-person", evidence: path }];
      }
      const { by, date, method, contractRevision } = loaded.attestation;
      if (contractRevision !== contract.revision) {
        const observed = `stale: attested for revision ${contractRevision} by ${by} on ${date}`;
        return [{ ...base, observed, outcome: "needs-person", evidence: path }];
      }
      const observed = `attested by ${by} on ${date}: ${method}`;
      return [{ ...base, observed, outcome: "pass", evidence: path }];
    }),
  );
}
