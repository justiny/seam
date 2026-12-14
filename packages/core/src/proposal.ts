// A proposal drafted on this machine: a JSON Patch against one contract, kept outside
// `.seam/`. Saving one changes nothing that is signed (INV-2). P16 turns one into a pull
// request.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Contract, loadContract, validateContract } from "./contract.ts";
import { applyPatch, type PatchOperation, validatePatch } from "./patch.ts";
import { isRecord, type ValidationError } from "./validation.ts";
import { contractPaths, contractReferenceErrors } from "./workspace.ts";

export const PROPOSALS_DIR = "seam-proposals";

export interface Proposal {
  contract: string;
  /** The contract revision the patch was written against. */
  baseRevision: number;
  /** Why, in the proposer's words. */
  reason: string;
  patch: PatchOperation[];
}

export interface SavedProposal extends Proposal {
  /** The file name, without `.json`. */
  id: string;
  /** ISO time it was saved. */
  created: string;
}

export type ProposalCheck =
  { ok: true; proposal: Proposal; contract: Contract } | { ok: false; errors: ValidationError[] };

const refuse = (code: string, pointer: string, message: string): ProposalCheck => ({
  ok: false,
  errors: [{ code, pointer, message }],
});

/**
 * Checks a proposal against the contract in the checkout: the base revision is current, the
 * patch applies, and the patched contract is still a valid contract one revision on.
 */
export function checkProposal(root: string, value: unknown): ProposalCheck {
  if (
    !isRecord(value) ||
    typeof value.contract !== "string" ||
    typeof value.baseRevision !== "number" ||
    typeof value.reason !== "string"
  ) {
    return refuse(
      "proposal/invalid",
      "",
      "a proposal has a contract, a baseRevision, a reason and a patch",
    );
  }
  if (value.reason.trim() === "") {
    return refuse("proposal/no-reason", "/reason", "a proposal says why");
  }
  const patch = validatePatch(value.patch);
  if (!patch.ok) {
    return {
      ok: false,
      errors: patch.errors.map((e) => ({ ...e, pointer: `/patch${e.pointer}` })),
    };
  }

  let base: Contract | undefined;
  for (const path of contractPaths(root)) {
    const loaded = loadContract(path);
    if (loaded.ok && loaded.contract.id === value.contract) base = loaded.contract;
  }
  if (base === undefined) {
    return refuse("proposal/unknown-contract", "/contract", `no contract "${value.contract}"`);
  }
  if (base.revision !== value.baseRevision) {
    return refuse(
      "proposal/stale-base",
      "/baseRevision",
      `written against revision ${value.baseRevision}, but the contract is at revision ${base.revision}`,
    );
  }

  const applied = applyPatch(base, patch.patch);
  if (!applied.ok) {
    return {
      ok: false,
      errors: applied.errors.map((e) => ({ ...e, pointer: `/patch${e.pointer}` })),
    };
  }
  const validated = validateContract(applied.value);
  if (!validated.ok) return { ok: false, errors: validated.errors };
  const { contract } = validated;
  if (contract.id !== base.id) {
    return refuse("proposal/changes-id", "/patch", "a proposal cannot rename the contract");
  }
  if (contract.revision !== base.revision + 1) {
    return refuse(
      "proposal/revision",
      "/patch",
      `the patched contract must be revision ${base.revision + 1}, not ${contract.revision}`,
    );
  }
  const references = contractReferenceErrors(root, contract);
  if (references.length > 0) return { ok: false, errors: references };

  return {
    ok: true,
    proposal: {
      contract: value.contract,
      baseRevision: value.baseRevision,
      reason: value.reason.trim(),
      patch: patch.patch,
    },
    contract,
  };
}

/** Writes a checked proposal under `seam-proposals/`. Never under `.seam/`. */
export function saveProposal(root: string, proposal: Proposal, now = new Date()): SavedProposal {
  const dir = resolve(root, PROPOSALS_DIR);
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:.]/g, "");
  const id = `${proposal.contract}-r${proposal.baseRevision}-${stamp}`;
  const saved: SavedProposal = { id, created: now.toISOString(), ...proposal };
  writeFileSync(join(dir, `${id}.json`), `${JSON.stringify(saved, null, 2)}\n`, { flag: "wx" });
  return saved;
}

/** Every saved proposal that can be read, newest first. */
export function listProposals(root: string): SavedProposal[] {
  const dir = resolve(root, PROPOSALS_DIR);
  if (!existsSync(dir)) return [];
  const proposals: SavedProposal[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const value: unknown = JSON.parse(readFileSync(join(dir, name), "utf8"));
      const patch = isRecord(value) ? validatePatch(value.patch) : undefined;
      if (
        isRecord(value) &&
        patch?.ok === true &&
        typeof value.contract === "string" &&
        typeof value.baseRevision === "number" &&
        typeof value.reason === "string" &&
        typeof value.created === "string"
      ) {
        proposals.push({
          id: name.slice(0, -".json".length),
          created: value.created,
          contract: value.contract,
          baseRevision: value.baseRevision,
          reason: value.reason,
          patch: patch.patch,
        });
      }
    } catch {
      // A file that is not a proposal is left alone and not listed.
    }
  }
  return proposals.sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0));
}
