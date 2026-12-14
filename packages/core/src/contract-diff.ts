// What a change to a contract file did, requirement by requirement. It reads the two texts
// leniently, so a head version that is not yet a valid contract can still be shown.

import { isRecord } from "./validation.ts";

export interface RequirementDiff {
  id: string;
  change: "added" | "changed" | "removed";
  /** The requirement before, absent when it was added. */
  before?: Record<string, unknown>;
  /** The requirement after, absent when it was removed. */
  after?: Record<string, unknown>;
  /** For a change: the fields whose values differ. */
  fields?: string[];
}

export interface ContractDiff {
  /** Undefined when the file is new, or the text has no revision. */
  baseRevision?: number;
  headRevision?: number;
  /** Requirements that were added, changed or removed, in the head's order, removals last. */
  requirements: RequirementDiff[];
  /** How many requirements are the same on both sides. */
  unchanged: number;
  /** Top-level fields other than `requirements` and `revision` that differ, such as owners. */
  otherFields: string[];
  /** True when the head text is not JSON, or not an object. */
  unreadable: boolean;
}

function parse(text: string | undefined): Record<string, unknown> | undefined {
  if (text === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function requirements(
  file: Record<string, unknown> | undefined,
): Map<string, Record<string, unknown>> {
  const found = new Map<string, Record<string, unknown>>();
  const list: unknown = file?.requirements;
  if (!Array.isArray(list)) return found;
  for (const item of list as unknown[]) {
    if (isRecord(item) && typeof item.id === "string") found.set(item.id, item);
  }
  return found;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Compares a contract file on the base with the same file on the head. Either may be absent. */
export function diffContracts(
  baseText: string | undefined,
  headText: string | undefined,
): ContractDiff {
  const base = parse(baseText);
  const head = parse(headText);
  const before = requirements(base);
  const after = requirements(head);

  const changes: RequirementDiff[] = [];
  let unchanged = 0;
  for (const [id, requirement] of after) {
    const was = before.get(id);
    if (was === undefined) {
      changes.push({ id, change: "added", after: requirement });
    } else if (same(was, requirement)) {
      unchanged += 1;
    } else {
      const fields = [...new Set([...Object.keys(was), ...Object.keys(requirement)])].filter(
        (field) => !same(was[field], requirement[field]),
      );
      changes.push({ id, change: "changed", before: was, after: requirement, fields });
    }
  }
  for (const [id, requirement] of before) {
    if (!after.has(id)) changes.push({ id, change: "removed", before: requirement });
  }

  const keys = new Set([...Object.keys(base ?? {}), ...Object.keys(head ?? {})]);
  keys.delete("requirements");
  keys.delete("revision");
  return {
    ...(typeof base?.revision === "number" ? { baseRevision: base.revision } : {}),
    ...(typeof head?.revision === "number" ? { headRevision: head.revision } : {}),
    requirements: changes,
    unchanged,
    otherFields: [...keys].filter((key) => !same(base?.[key], head?.[key])),
    unreadable: headText !== undefined && head === undefined,
  };
}
