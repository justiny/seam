// The signatures policy: does a pull request that changes signed files have one named person
// from each owner group? It is a pure function. CI, the server and the UI all call it (INV-8),
// and its inputs come from the base branch, never from the pull request under review (INV-9).
//
// It also gates code a machine account wrote. Such a change needs one owner's approval, or a
// signed delegation rule on the base branch that covers it. That rule is the one exception to
// S5, under which a bot counts for nothing.

import { type Contract, OWNER_GROUPS, type OwnerGroup } from "./contract.ts";
import type { Owners } from "./owners.ts";

export interface Person {
  id?: number;
  login: string;
  /** True for a bot account. A bot counts for no group (S5). */
  bot: boolean;
}

/** One base-branch rule that names the author as its agent, and whether it covers this change. */
export interface RuleCheck {
  name: string;
  /** The machine account the rule covers. */
  agent: string;
  /** Who signed the rule, from the rule file on the base branch. */
  signedBy: string[];
  /** Why the rule does not cover this pull request. Empty when it does. */
  unmet: string[];
}

export interface Review extends Person {
  body?: string;
  reviewId?: number;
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
  /**
   * Rules on the base branch whose agent is the author, each already checked by scripts
   * against this pull request. Left out, no rule covers anything.
   */
  ruleChecks?: readonly RuleCheck[];
  /**
   * Rule files the pull request adds or changes, with the signers each one claims. A rule's
   * `signedBy` has to be true, so everyone it names must sign this pull request.
   */
  changedRules?: readonly { path: string; signedBy: readonly string[] }[];
}

export interface SignaturesResult {
  satisfied: boolean;
  /** Owner groups still waiting for a person, in the order contracts list them. */
  missingGroups: OwnerGroup[];
  /** Plain sentences saying what was decided and why. */
  reasons: string[];
  /**
   * What the policy looked at. `signed-files`: a change under .seam/. `machine-code`: a
   * machine account's change to code. `none`: nothing that needs a signature.
   */
  gate: "signed-files" | "machine-code" | "none";
  /** Set when a machine's code change is waiting: the people who may approve it. */
  needsPerson?: string[];
  /** Set when nobody signed this pull request and a signed rule covers it instead. */
  rule?: { name: string; signedBy: string[] };
}

const SIGNED = ".seam/";
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const posix = (path: string) => path.replaceAll("\\", "/");

/**
 * Whether an account is a machine: GitHub says it is not a person's, or the base branch
 * lists it under `agents`. A machine account made as an ordinary user is caught by the list.
 */
function machine(input: Pick<SignaturesInput, "baseOwners">, person: Person): boolean {
  return person.bot || (input.baseOwners?.agents ?? []).some((agent) => same(agent, person.login));
}

/** Everyone the base branch's owners file names, in any group. */
function anyOwner(input: Pick<SignaturesInput, "baseOwners">): string[] {
  const owners: string[] = [];
  for (const group of OWNER_GROUPS) {
    for (const login of input.baseOwners?.owners[group] ?? []) {
      if (!owners.some((known) => same(known, login))) owners.push(login);
    }
  }
  return owners;
}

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
    if (machine(input, review)) {
      reasons.push(`The approval from ${review.login} is ignored: it is a bot account.`);
    } else if (review.commitId !== input.headSha) {
      reasons.push(
        `The approval from ${review.login} is stale: it was for an earlier commit than the current head.`,
      );
    } else {
      counted.push(review.login);
    }
  }
  if (machine(input, input.author)) {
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

/** Whose signatures a change needs, and why some of it may be unsignable. */
interface Required {
  /** Owners by where they come from, such as "contract plan-card". */
  sources: Map<string, Record<OwnerGroup, string[]>>;
  /** Changed signed files that no owners on the base branch cover. */
  ownerless: string[];
}

/**
 * Which owners must sign. A file a base contract owns takes that contract's owners, so a
 * change to the owners themselves is approved by the owners it replaces (S1, S6).
 */
function requiredOwners(
  input: Pick<SignaturesInput, "baseContracts" | "baseOwners" | "changedFiles">,
): Required {
  const sources = new Map<string, Record<OwnerGroup, string[]>>();
  const ownerless: string[] = [];
  for (const path of input.changedFiles.map(posix).filter((file) => file.startsWith(SIGNED))) {
    const attested = /^\.seam\/attestations\/([^/]+)\//.exec(path)?.[1];
    const base = input.baseContracts.find(
      (entry) => posix(entry.path) === path || entry.contract.id === attested,
    );
    if (base !== undefined) sources.set(`contract ${base.contract.id}`, base.contract.owners);
    else if (input.baseOwners !== undefined)
      sources.set(".seam/owners.json", input.baseOwners.owners);
    else ownerless.push(path);
  }
  return { sources, ownerless };
}

/** Decides whether a pull request's changes to signed files have every signature they need. */
export function evaluate(input: SignaturesInput): SignaturesResult {
  const changed = input.changedFiles.map(posix).filter((path) => path.startsWith(SIGNED));
  if (changed.length === 0) {
    const code = input.changedFiles.length > 0;
    if (code && machine(input, input.author)) return machineCode(input);
    return {
      satisfied: true,
      missingGroups: [],
      reasons: ["Nothing under .seam/ changed."],
      gate: "none",
    };
  }

  const { sources: required, ownerless: unowned } = requiredOwners(input);
  const reasons: string[] = [];
  const ownerless = unowned.length > 0;
  if (unowned[0] !== undefined) {
    reasons.push(
      `${unowned[0]} belongs to no contract on the base branch, and the base branch has no .seam/owners.json to name its owners.`,
    );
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

  // A rule file names its signers. Each one has to be a signer of this pull request and an
  // owner, or the file would record a signature nobody gave.
  let rulesSigned = true;
  const owners = anyOwner(input);
  for (const rule of input.changedRules ?? []) {
    for (const login of rule.signedBy) {
      const signed = counted.some((signer) => same(signer, login));
      const owner = owners.some((known) => same(known, login));
      if (signed && owner) continue;
      rulesSigned = false;
      reasons.push(
        owner
          ? `${posix(rule.path)} says ${login} signed it, and ${login} has not signed this pull request.`
          : `${posix(rule.path)} says ${login} signed it, and ${login} is not an owner in .seam/owners.json on the base branch.`,
      );
    }
  }

  const missingGroups = OWNER_GROUPS.filter((group) => missing.has(group));
  return {
    satisfied: missingGroups.length === 0 && rulesSigned,
    missingGroups,
    reasons,
    gate: "signed-files",
  };
}

/**
 * A machine account's change to code, with nothing under `.seam/` in it. One owner's
 * approval satisfies it. Without one, a rule on the base branch may cover it.
 */
function machineCode(input: SignaturesInput): SignaturesResult {
  const gate = "machine-code";
  const reasons: string[] = [];
  const author = input.author.login;
  const owners = anyOwner(input);
  const approvers = signers(input, reasons).filter((login) =>
    owners.some((owner) => same(owner, login)),
  );
  if (approvers.length > 0) {
    reasons.push(
      `${author} is a machine account, and ${approvers.join(" and ")} approved its code change.`,
    );
    return { satisfied: true, missingGroups: [], reasons, gate };
  }

  const checks = (input.ruleChecks ?? []).filter((check) => same(check.agent, author));
  const covering = checks.find((check) => check.unmet.length === 0);
  if (covering !== undefined) {
    const rule = { name: covering.name, signedBy: [...covering.signedBy] };
    reasons.push(`Satisfied under rule ${rule.name}, signed by ${rule.signedBy.join(" and ")}.`);
    return { satisfied: true, missingGroups: [], reasons, gate, rule };
  }

  reasons.push(
    owners.length === 0
      ? `This code change is by ${author}, a machine account. It needs a person's approval, and the base branch has no .seam/owners.json to name who may give it.`
      : `This code change is by ${author}, a machine account. It needs an approval from ${owners.join(" or ")}.`,
  );
  for (const check of checks) {
    for (const unmet of check.unmet) {
      reasons.push(`Rule ${check.name} does not cover it: ${unmet}`);
    }
  }
  if (checks.length === 0) reasons.push(`No rule on the base branch names ${author} as its agent.`);
  return { satisfied: false, missingGroups: [], reasons, gate, needsPerson: owners };
}

/** One line for a commit status: what the policy decided, or what it waits for. */
export function describeSignatures(result: SignaturesResult): string {
  if (result.satisfied) return result.reasons.at(-1) ?? "Signed.";
  if (result.missingGroups.length > 0) return `Waiting for ${result.missingGroups.join(", ")}.`;
  if (result.needsPerson !== undefined) {
    return result.needsPerson.length === 0
      ? "Waiting for a person's approval."
      : `Waiting for an approval from ${result.needsPerson.join(" or ")}.`;
  }
  return result.reasons.at(-1) ?? "Not signed.";
}

/** One owner group's standing on a pull request, for a person to read. */
export interface GroupStatus {
  group: OwnerGroup;
  /** Everyone who may sign for this group on this change. */
  owners: string[];
  /** Owners of this group whose signature counts right now. */
  signedBy: string[];
  /** Whether the policy still waits on this group. It is `evaluate`'s answer, not a second one. */
  missing: boolean;
}

/** Each group's owners and current signers. Whether a group is missing comes from `evaluate`. */
export function groupStatus(input: SignaturesInput): GroupStatus[] {
  const { sources } = requiredOwners(input);
  const counted = signers(input, []);
  const { missingGroups } = evaluate(input);
  return OWNER_GROUPS.map((group) => {
    const owners: string[] = [];
    for (const source of sources.values()) {
      for (const login of source[group]) {
        if (!owners.some((known) => same(known, login))) owners.push(login);
      }
    }
    return {
      group,
      owners,
      signedBy: counted.filter((login) => owners.some((owner) => same(owner, login))),
      missing: missingGroups.includes(group),
    };
  });
}

export type SigningRight =
  { allowed: true; groups: OwnerGroup[] } | { allowed: false; reason: string };

/**
 * Whether a person may sign this change, and for which groups. The owners come from the
 * base branch, as they do for `evaluate` (INV-9).
 */
export function signingRight(
  input: Pick<SignaturesInput, "baseContracts" | "baseOwners" | "changedFiles" | "author">,
  person: Person,
): SigningRight {
  const { sources, ownerless } = requiredOwners(input);
  if (sources.size === 0 && ownerless.length === 0) {
    // A machine's code change is signed by any owner the base branch names.
    if (input.changedFiles.length === 0 || !machine(input, input.author)) {
      return { allowed: false, reason: "This pull request changes nothing under .seam/." };
    }
    if (input.baseOwners !== undefined) sources.set(".seam/owners.json", input.baseOwners.owners);
  }
  if (machine(input, person)) {
    return {
      allowed: false,
      reason: `${person.login} is a bot account, and a bot signs for no group.`,
    };
  }
  if (same(person.login, input.author.login)) {
    return {
      allowed: false,
      reason: `${person.login} opened this pull request. GitHub does not let an author approve their own. An author who is an owner already counts as signed.`,
    };
  }
  const groups = OWNER_GROUPS.filter((group) =>
    [...sources.values()].some((owners) =>
      owners[group].some((owner) => same(owner, person.login)),
    ),
  );
  if (groups.length === 0) {
    const named = [...sources]
      .map(
        ([source, owners]) =>
          `${source} (${OWNER_GROUPS.map((group) => `${group}: ${owners[group].join(", ")}`).join("; ")})`,
      )
      .join(" and ");
    return {
      allowed: false,
      reason:
        sources.size === 0
          ? `No owners on the base branch cover ${ownerless[0] ?? "this change"}, so nobody can sign it.`
          : `${person.login} is not an owner here. The owners come from ${named}.`,
    };
  }
  return { allowed: true, groups };
}
