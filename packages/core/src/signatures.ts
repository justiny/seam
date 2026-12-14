// The signatures policy: does a pull request that changes signed files have one named person
// from each owner group? It is a pure function. CI, the server and the UI all call it (INV-8),
// and its inputs come from the base branch, never from the pull request under review (INV-9).

import { type Contract, OWNER_GROUPS, type OwnerGroup } from "./contract.ts";
import type { Owners } from "./owners.ts";

export interface Person {
  login: string;
  /** True for a bot account. A bot counts for no group (S5). */
  bot: boolean;
}

export interface Review extends Person {
  /** GitHub's review state: APPROVED, CHANGES_REQUESTED, COMMENTED or DISMISSED. */
  state: string;
  /** The commit the review was made on. */
  commitId: string | null;
  /** When it was submitted, as an ISO time. The policy does not read it. */
  submittedAt?: string;
}

export interface SignaturesInput {
  /** Contracts on the base branch, each with its repo-relative path. */
  baseContracts: readonly { path: string; contract: Contract }[];
  /** `.seam/owners.json` on the base branch, or undefined when it has none. */
  baseOwners: Owners | undefined;
  /** Repo-relative paths the pull request changes. A rename lists both names. */
  changedFiles: readonly string[];
  /** Every review on the pull request, oldest first. */
  reviews: readonly Review[];
  author: Person;
  /** The pull request's current head commit. */
  headSha: string;
}

export interface SignaturesResult {
  satisfied: boolean;
  /** Owner groups still waiting for a person, in the order contracts list them. */
  missingGroups: OwnerGroup[];
  /** Plain sentences saying what was decided and why. */
  reasons: string[];
}

const SIGNED = ".seam/";
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const posix = (path: string) => path.replaceAll("\\", "/");

/** The people whose signature counts right now: current approvers, and a human author. */
function signers(input: SignaturesInput, reasons: string[]): string[] {
  // A person's latest review that takes a position is the one that stands. A comment does not
  // withdraw an approval.
  const latest = new Map<string, Review>();
  for (const review of input.reviews) {
    if (review.state === "COMMENTED" || review.state === "PENDING") continue;
    latest.set(review.login.toLowerCase(), review);
  }
  const counted: string[] = [];
  for (const review of latest.values()) {
    if (review.state !== "APPROVED") continue;
    if (review.bot) {
      reasons.push(`The approval from ${review.login} is ignored: it is a bot account.`);
    } else if (review.commitId !== input.headSha) {
      reasons.push(
        `The approval from ${review.login} is stale: it was for an earlier commit than the current head.`,
      );
    } else {
      counted.push(review.login);
    }
  }
  if (input.author.bot) {
    reasons.push(`The author ${input.author.login} is a bot account and counts for no group.`);
  } else {
    // GitHub does not let an author approve, so an author who is an owner counts as signed.
    counted.push(input.author.login);
  }
  return counted;
}

/** The groups that cannot be given a person, when nobody may count for two groups. */
function unmatched(eligible: Record<OwnerGroup, string[]>): OwnerGroup[] {
  let best: OwnerGroup[] = [...OWNER_GROUPS];
  const assign = (index: number, used: readonly string[], missing: readonly OwnerGroup[]) => {
    const group = OWNER_GROUPS[index];
    if (group === undefined) {
      if (missing.length < best.length) best = [...missing];
      return;
    }
    for (const login of eligible[group]) {
      if (!used.some((taken) => same(taken, login))) assign(index + 1, [...used, login], missing);
    }
    assign(index + 1, used, [...missing, group]);
  };
  assign(0, [], []);
  return best;
}

/** Decides whether a pull request's changes to signed files have every signature they need. */
export function evaluate(input: SignaturesInput): SignaturesResult {
  const changed = input.changedFiles.map(posix).filter((path) => path.startsWith(SIGNED));
  if (changed.length === 0) {
    return { satisfied: true, missingGroups: [], reasons: ["Nothing under .seam/ changed."] };
  }

  // Which owners must sign. A file a base contract owns takes that contract's owners, so a
  // change to the owners themselves is approved by the owners it replaces (S1, S6).
  const required = new Map<string, Record<OwnerGroup, string[]>>();
  const reasons: string[] = [];
  let ownerless = false;
  for (const path of changed) {
    const attested = /^\.seam\/attestations\/([^/]+)\//.exec(path)?.[1];
    const base = input.baseContracts.find(
      (entry) => posix(entry.path) === path || entry.contract.id === attested,
    );
    if (base !== undefined) {
      required.set(`contract ${base.contract.id}`, base.contract.owners);
    } else if (input.baseOwners !== undefined) {
      required.set(".seam/owners.json", input.baseOwners.owners);
    } else if (!ownerless) {
      ownerless = true;
      reasons.push(
        `${path} belongs to no contract on the base branch, and the base branch has no .seam/owners.json to name its owners.`,
      );
    }
  }

  const allowOverlap = input.baseOwners?.allowOverlap ?? false;
  const counted = signers(input, reasons);
  const missing = new Set<OwnerGroup>(ownerless ? OWNER_GROUPS : []);

  for (const [source, owners] of required) {
    const eligible = {
      appearance: counted.filter((login) => owners.appearance.some((o) => same(o, login))),
      behavior: counted.filter((login) => owners.behavior.some((o) => same(o, login))),
      accessibility: counted.filter((login) => owners.accessibility.some((o) => same(o, login))),
    };
    const lacking = allowOverlap
      ? OWNER_GROUPS.filter((group) => eligible[group].length === 0)
      : unmatched(eligible);
    for (const group of OWNER_GROUPS) {
      if (!lacking.includes(group)) continue;
      missing.add(group);
      reasons.push(
        eligible[group].length === 0
          ? `${group} (owners from ${source}) needs an approval from ${owners[group].join(" or ")}.`
          : `${group} (owners from ${source}) needs a different person: one person cannot count for several groups here.`,
      );
    }
    if (lacking.length === 0) reasons.push(`Every group is signed for ${source}.`);
  }

  const missingGroups = OWNER_GROUPS.filter((group) => missing.has(group));
  return { satisfied: missingGroups.length === 0, missingGroups, reasons };
}
