// A requirement's history: what each commit to its contract file did to it.

import { isRecord } from "./validation.ts";

/** One commit that touched a contract file, with the file as that commit left it. */
export interface ContractVersion {
  commit: string;
  /** ISO time the commit was authored. */
  time: string;
  author: string;
  subject: string;
  /** The file's text at that commit, or undefined when the commit removed it. */
  text: string | undefined;
}

export interface RequirementChange {
  commit: string;
  time: string;
  author: string;
  subject: string;
  /** The contract's revision as that commit left it, when the file said. */
  revision?: number;
  change: "added" | "changed" | "removed";
  /** For a change: the fields whose values differ. */
  fields?: string[];
}

/** The requirements in one version of the file, by id. Old versions need not fit today's schema. */
function read(
  text: string | undefined,
): { revision?: number; requirements: Map<string, Record<string, unknown>> } | undefined {
  if (text === undefined) return { requirements: new Map() };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.requirements)) return undefined;
  const requirements = new Map<string, Record<string, unknown>>();
  for (const item of parsed.requirements as unknown[]) {
    if (isRecord(item) && typeof item.id === "string") requirements.set(item.id, item);
  }
  return {
    ...(typeof parsed.revision === "number" ? { revision: parsed.revision } : {}),
    requirements,
  };
}

/**
 * Reduces the versions of one contract file to a history per requirement id, newest first.
 * Versions may come in any order. One that cannot be read is skipped.
 */
export function requirementHistory(
  versions: readonly ContractVersion[],
): Record<string, RequirementChange[]> {
  const history: Record<string, RequirementChange[]> = {};
  const ordered = [...versions].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  let previous = new Map<string, Record<string, unknown>>();

  for (const version of ordered) {
    const current = read(version.text);
    if (current === undefined) continue;
    const { commit, time, author, subject } = version;
    const record = (
      id: string,
      change: Omit<RequirementChange, "commit" | "time" | "author" | "subject">,
    ) => {
      history[id] ??= [];
      history[id].unshift({
        commit,
        time,
        author,
        subject,
        ...(current.revision === undefined ? {} : { revision: current.revision }),
        ...change,
      });
    };
    for (const [id, requirement] of current.requirements) {
      const before = previous.get(id);
      if (before === undefined) {
        record(id, { change: "added" });
        continue;
      }
      const fields = [...new Set([...Object.keys(before), ...Object.keys(requirement)])].filter(
        (field) => JSON.stringify(before[field]) !== JSON.stringify(requirement[field]),
      );
      if (fields.length > 0) record(id, { change: "changed", fields });
    }
    for (const id of previous.keys()) {
      if (!current.requirements.has(id)) record(id, { change: "removed" });
    }
    previous = current.requirements;
  }
  return history;
}
