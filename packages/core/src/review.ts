// Reviewing a pull request that changes signed files, and acting on it: sign, decline, and
// publish a saved proposal. Everything goes through GitHubPort. The policy's inputs are read
// from the default branch, never from the pull request under review (INV-9), and the verdict
// is `evaluate`'s, the same function CI runs (INV-8).

import { automationHistory } from "./automation.ts";
import type { Bundle } from "./bundle.ts";
import { type Contract, validateContract } from "./contract.ts";
import { type ContractDiff, diffContracts } from "./contract-diff.ts";
import { rememberPublication } from "./decisions.ts";
import { formatSigned } from "./format.ts";
import {
  type Check,
  findingTrailers,
  type GitHubPort,
  type PullRequest,
  type PullRequestDetail,
} from "./github.ts";
import { type Owners, validateOwners } from "./owners.ts";
import { applyPatch } from "./patch.ts";
import { loadProposal, markPublished, type Proposal, type SavedProposal } from "./proposal.ts";
import { type Rule, ruleInputs, validateRule } from "./rules.ts";
import {
  evaluate,
  type GroupStatus,
  groupStatus,
  type Person,
  type SignaturesInput,
  type SignaturesResult,
  type SigningRight,
  signingRight,
} from "./signatures.ts";
import type { ValidationError } from "./validation.ts";
import { contractReferenceErrors } from "./workspace.ts";

const CONTRACTS = ".seam/contracts";
const OWNERS = ".seam/owners.json";
const RULES = ".seam/rules";

/** A refusal a person should read. `status` is the HTTP status the server answers with. */
export class ReviewError extends Error {
  readonly code: string;
  readonly status: number;
  readonly errors: ValidationError[];
  constructor(code: string, status: number, message: string, errors: ValidationError[] = []) {
    super(message);
    this.code = code;
    this.status = status;
    this.errors = errors;
  }
}

export interface ContractFileReview {
  path: string;
  diff: ContractDiff;
  /** Why the head version is not a valid contract. Empty when it is valid, or deleted. */
  errors: ValidationError[];
}

/** Everything the Contract screen shows for one pull request. */
export interface PullReview {
  number: number;
  url: string | null;
  title: string;
  description: string;
  author: Person;
  headSha: string;
  /** The branch the policy's inputs were read from. */
  base: string;
  open: boolean;
  /** Who the token belongs to, or null when GitHub would not say. */
  viewer: Person | null;
  /** Every changed file under `.seam/`. */
  signedFiles: string[];
  contracts: ContractFileReview[];
  signatures: SignaturesResult;
  groups: GroupStatus[];
  /** Whether the viewer may sign, and why not when they may not. */
  canSign: SigningRight;
  /** Null when the checks could not be read. */
  checks: Check[] | null;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The contracts, owners and rules on a branch. A file that is not valid there stops the read,
 * as it stops `seam signatures`: leaving it out would hand its files to other owners.
 */
async function baseState(
  github: GitHubPort,
  ref: string,
  automation = false,
): Promise<Pick<SignaturesInput, "baseContracts" | "baseOwners"> & { rules: Rule[] }> {
  const invalid = (path: string) =>
    new Error(
      automation
        ? "Automation paused. Cannot verify contract owners on the base branch."
        : `Cannot decide signatures: ${path} is not valid on the base branch.`,
    );
  const baseContracts: { path: string; contract: Contract }[] = [];
  for (const path of await github.filesAt(CONTRACTS, ref)) {
    if (!path.endsWith(".json")) continue;
    const file = await github.fileAt(path, ref);
    const loaded = file === undefined ? undefined : validateContract(parse(file.text));
    if (loaded?.ok !== true) throw invalid(path);
    baseContracts.push({ path, contract: loaded.contract });
  }
  const ownersFile = await github.fileAt(OWNERS, ref);
  let baseOwners: Owners | undefined;
  if (ownersFile !== undefined) {
    const owners = validateOwners(parse(ownersFile.text));
    if (!owners.ok) throw invalid(OWNERS);
    baseOwners = owners.owners;
  }
  const rules: Rule[] = [];
  for (const path of await github.filesAt(RULES, ref)) {
    if (!path.endsWith(".json")) continue;
    const file = await github.fileAt(path, ref);
    const loaded = file === undefined ? undefined : validateRule(parse(file.text));
    if (loaded?.ok !== true) throw invalid(path);
    if (path.endsWith(`/${loaded.rule.name}.json`)) rules.push(loaded.rule);
  }
  return { baseContracts, baseOwners, rules };
}

async function read(
  github: GitHubPort,
  number: number,
  scan?: Bundle,
): Promise<{ review: PullReview; detail: PullRequestDetail }> {
  const detail = await github.pullRequest(number);
  const base = await github.defaultBranch();
  const { rules, ...state } = await baseState(github, base);
  const input: SignaturesInput = {
    ...state,
    ...detail,
    ...(await ruleInputs(
      github,
      { ref: base, contracts: state.baseContracts, rules, scan },
      detail,
    )),
  };

  let viewer: Person | null = null;
  try {
    viewer = await github.viewer();
  } catch {
    // Without a token GitHub names nobody. The screen can still be read.
  }
  let checks: Check[] | null = null;
  try {
    checks = await github.checks(detail.headSha);
  } catch {
    // Left null, and the screen says the checks could not be read.
  }

  const signedFiles = [...new Set(detail.changedFiles)].filter((path) => path.startsWith(".seam/"));
  const contracts: ContractFileReview[] = [];
  for (const path of signedFiles) {
    if (!/^\.seam\/contracts\/[^/]+\.json$/.test(path)) continue;
    const [before, after] = await Promise.all([
      github.fileAt(path, base),
      github.fileAt(path, detail.headSha),
    ]);
    const validated = after === undefined ? undefined : validateContract(parse(after.text));
    contracts.push({
      path,
      diff: diffContracts(before?.text, after?.text),
      errors: validated === undefined || validated.ok ? [] : validated.errors,
    });
  }

  return {
    detail,
    review: {
      number,
      url: detail.url ?? null,
      title: detail.title ?? `Pull request #${number}`,
      description: detail.body?.trim() ?? "",
      author: detail.author,
      headSha: detail.headSha,
      base,
      open: detail.open ?? true,
      viewer,
      signedFiles,
      contracts,
      signatures: evaluate(input),
      groups: groupStatus(input),
      canSign:
        viewer === null
          ? {
              allowed: false,
              reason:
                "GitHub did not say who you are. Signing needs a token: set GITHUB_TOKEN or sign in with gh.",
            }
          : signingRight(input, viewer),
      checks,
    },
  };
}

/**
 * Reads one pull request as the Contract screen shows it. `scan` is the newest deployed
 * scan, which a delegation rule compares with. Without it no rule covers anything.
 */
export async function readReview(
  github: GitHubPort,
  number: number,
  scan?: Bundle,
): Promise<PullReview> {
  return (await read(github, number, scan)).review;
}

/** Refuses unless this person may act on exactly the commit they looked at. */
async function mayAct(
  github: GitHubPort,
  number: number,
  headSha: string,
  viewer?: string,
): Promise<PullReview> {
  const { review } = await read(github, number);
  if (!review.open) {
    throw new ReviewError("review/closed", 409, "This pull request is no longer open.");
  }
  if (review.headSha !== headSha) {
    throw new ReviewError(
      "review/moved",
      409,
      "The pull request has a new commit since you looked. Reload and review it again.",
    );
  }
  if (!review.canSign.allowed) {
    throw new ReviewError("review/not-allowed", 403, review.canSign.reason);
  }
  if (viewer && review.viewer?.login.toLowerCase() !== viewer.toLowerCase()) {
    throw new ReviewError(
      "review/account-changed",
      409,
      "The GitHub account changed. Reload and check your identity before reviewing.",
    );
  }
  return review;
}

/** Signs: an approving review on the head commit, posted as the token's owner. */
export async function sign(
  github: GitHubPort,
  number: number,
  headSha: string,
  comment = "",
  viewer?: string,
): Promise<PullReview> {
  await mayAct(github, number, headSha, viewer);
  await github.review(number, {
    commitId: headSha,
    event: "APPROVE",
    ...(comment.trim() ? { body: comment.trim() } : {}),
  });
  return readReview(github, number);
}

/** Declines: a review requesting changes, with the reason. */
export async function decline(
  github: GitHubPort,
  number: number,
  headSha: string,
  reason: string,
  viewer?: string,
): Promise<PullReview> {
  if (reason.trim() === "") {
    throw new ReviewError("review/no-reason", 422, "Declining needs a reason.");
  }
  await mayAct(github, number, headSha, viewer);
  await github.review(number, { commitId: headSha, event: "REQUEST_CHANGES", body: reason.trim() });
  return readReview(github, number);
}

/**
 * Checks a proposal against the default branch as it is now, then makes a branch, one commit
 * that changes the contract file, and a pull request. All three are in the token owner's
 * name. Nothing is written when a check fails.
 */
async function publishPatch(
  github: GitHubPort,
  root: string,
  proposal: Proposal,
  branch: string,
  trailer: string,
  describe: string = proposal.reason,
): Promise<PullRequest> {
  const base = await github.defaultBranch();
  const path = `${CONTRACTS}/${proposal.contract}.json`;
  const file = await github.fileAt(path, base);
  const current = file === undefined ? undefined : parse(file.text);
  const before = validateContract(current);
  if (file === undefined || !before.ok) {
    throw new ReviewError(
      "proposal/unknown-contract",
      409,
      `${path} is not a valid contract on ${base}.`,
    );
  }
  if (before.contract.revision !== proposal.baseRevision) {
    throw new ReviewError(
      "proposal/stale-base",
      409,
      `This proposal was written against revision ${proposal.baseRevision}, but ${base} is at revision ${before.contract.revision}. Draft it again.`,
    );
  }
  const applied = applyPatch(current, proposal.patch);
  if (!applied.ok) {
    throw new ReviewError("proposal/refused", 422, "The patch no longer applies.", applied.errors);
  }
  const after = validateContract(applied.value);
  if (!after.ok) {
    throw new ReviewError(
      "proposal/refused",
      422,
      "The patched contract is not valid.",
      after.errors,
    );
  }
  if (
    after.contract.id !== before.contract.id ||
    after.contract.revision !== before.contract.revision + 1
  ) {
    throw new ReviewError(
      "proposal/refused",
      422,
      "A proposal keeps the contract's id and moves it on by exactly one revision.",
    );
  }
  const references = contractReferenceErrors(root, after.contract);
  if (references.length > 0) {
    throw new ReviewError(
      "proposal/refused",
      422,
      "The patched contract names something that does not exist.",
      references,
    );
  }

  // A long first line is cut at a word, and says it was cut.
  const first = proposal.reason.split("\n")[0] ?? "";
  const cut = first.length <= 72 ? first : `${first.slice(0, 72).replace(/\s+\S*$/, "")}…`;
  const title = `Propose: ${cut}`;
  await github.createBranch(branch, await github.branchHead(base));
  await github.putFile({
    path,
    branch,
    text: formatSigned(applied.value),
    sha: file.sha,
    message: title,
  });
  const pull = await github.openPullRequest({
    title,
    head: branch,
    base,
    body: `${describe}\n\nChanges contract \`${proposal.contract}\` from revision ${proposal.baseRevision} to ${proposal.baseRevision + 1}.\n\n${trailer}`,
  });
  await rememberPublication(root, github, pull, [path], proposal);
  return pull;
}

/**
 * Publishes a proposal a person saved, in that person's name. A second publish returns the
 * pull request the first one opened.
 */
export async function publishProposal(
  github: GitHubPort,
  root: string,
  id: string,
): Promise<SavedProposal> {
  const saved = loadProposal(root, id);
  if (saved === undefined) {
    throw new ReviewError("proposal/unknown", 404, `no saved proposal "${id}"`);
  }
  if (saved.pullRequest !== undefined) return saved;
  const pull = await publishPatch(
    github,
    root,
    saved,
    `seam/proposal-${saved.id}`,
    `Proposal \`${saved.id}\`, drafted in Seam.`,
  );
  return markPublished(root, saved, { number: pull.number, url: pull.url });
}

export interface PublishedDraft {
  pullRequest: { number: number; url: string };
  /** True when an open pull request already named this finding, and nothing new was opened. */
  reused: boolean;
  /** Labels that could not be added, with GitHub's reason. The pull request is open anyway. */
  unlabelled?: string;
}

export interface DraftPublishing {
  /** The pull request's description, in place of the proposal's reason. */
  describe?: string;
  labels?: string[];
  now?: Date;
}

/** A model-assisted change must be published by an account outside every owner group. */
export async function requireNonOwner(bot: GitHubPort): Promise<void> {
  const author = await bot.viewer();
  const base = await baseState(bot, await bot.defaultBranch(), true);
  const owners = [
    ...base.baseContracts.flatMap(({ contract }) => Object.values(contract.owners).flat()),
    ...Object.values(base.baseOwners?.owners ?? {}).flat(),
  ];
  if (owners.some((owner) => owner.toLowerCase() === author.login.toLowerCase())) {
    throw new ReviewError(
      "proposal/author-is-owner",
      403,
      `The bot token belongs to ${author.login}, who is an owner here. A draft is published by an account that owns no group, so its author never counts as a signature.`,
    );
  }
  if (
    !base.baseOwners?.agents?.some((login) => login.toLowerCase() === author.login.toLowerCase()) ||
    author.login === "ghost"
  ) {
    throw new ReviewError(
      "proposal/unlisted-agent",
      403,
      "Automation paused. The authenticated account must be listed under agents in the default branch owners file.",
    );
  }
  if (!base.baseContracts.length)
    throw new Error("Automation paused. No base contracts available to verify ownership.");
}

/**
 * Publishes an agent's draft with a bot's token. The pull request's author then counts for
 * no owner group (S5), so an agent can propose and never sign. A token whose owner is an
 * owner here is refused. With a finding key, an open pull request that already names the
 * finding is returned instead of opening another.
 */
export async function publishDraft(
  bot: GitHubPort,
  root: string,
  proposal: Proposal,
  findingKey?: string,
  how: DraftPublishing = {},
): Promise<PublishedDraft> {
  const now = how.now ?? new Date();
  await requireNonOwner(bot);
  const history = await automationHistory(bot, root);
  if (findingKey !== undefined) {
    const open = history.find(
      (pull) => pull.open && findingTrailers(pull.body).includes(findingKey),
    );
    if (open !== undefined) {
      return { pullRequest: { number: open.number, url: open.url }, reused: true };
    }
  }
  const stamp = now.toISOString().replace(/[-:.]/g, "");
  const pull = await publishPatch(
    bot,
    root,
    proposal,
    `seam/draft-${proposal.contract}-r${proposal.baseRevision}-${stamp}`,
    findingKey === undefined
      ? "Drafted by an agent through Seam."
      : `Drafted by an agent through Seam.\n\nSeam-Finding: ${findingKey}`,
    how.describe,
  );
  const published = { pullRequest: { number: pull.number, url: pull.url }, reused: false };
  if (how.labels === undefined || how.labels.length === 0) return published;
  try {
    await bot.addLabels(pull.number, how.labels);
    return published;
  } catch (error) {
    // The pull request exists. A missing label must not make a retry open a second one.
    return { ...published, unlabelled: error instanceof Error ? error.message : "unknown error" };
  }
}
