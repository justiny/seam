// The four tools, as plain functions. Each calls the same core functions as the local
// server (INV-8) and answers in the same envelope: the contract revisions in the checkout
// and the latest scan's time and coverage, then `data` or `error`.
//
// No tool signs, approves or merges. The only write is `draft_proposal` with `publish`,
// which opens a pull request with a bot's token and never the person's own.

import { resolve } from "node:path";
import {
  checkProposal,
  type Envelope,
  type GitHubPort,
  type GitHubStatus,
  listUsages,
  loadContract,
  publishDraft,
  ReviewError,
  readEnvelope,
  readFindings,
  readReview,
  type ValidationError,
} from "@seam/core";

export interface ToolOptions {
  /** The checkout. */
  root: string;
  /** For reads, with the person's token. Undefined when the repo has no GitHub remote. */
  github?: GitHubPort;
  /** For publishing, with a bot's token. Undefined when there is none. */
  bot?: GitHubPort;
}

export interface ToolError {
  code: string;
  message: string;
  errors?: ValidationError[];
}

export type ToolResult = Envelope & ({ data: unknown } | { error: ToolError });

export interface DraftInput {
  component: string;
  /** The contract revision the patch was written against. */
  baseRevision: number;
  /** Why the contract should change. It becomes the pull request's description. */
  reason: string;
  patch: unknown;
  findingKey?: string;
  publish?: boolean;
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

export function createTools(options: ToolOptions) {
  const { root, github, bot } = options;
  const ok = (data: unknown): ToolResult => ({ ...readEnvelope(root), data });
  const refuse = (code: string, message: string, errors?: ValidationError[]): ToolResult => ({
    ...readEnvelope(root),
    error: { code, message, ...(errors === undefined || errors.length === 0 ? {} : { errors }) },
  });
  const contractPath = (component: string) => `.seam/contracts/${component}.json`;
  /** The contract, or the refusal to answer with. A component is a plain name, not a path. */
  const load = (component: string) => {
    const loaded = /^[a-z0-9][a-z0-9-]*$/.test(component)
      ? loadContract(resolve(root, contractPath(component)))
      : undefined;
    return loaded?.ok === true
      ? { contract: loaded.contract }
      : { refusal: refuse("contract/unknown", `There is no contract "${component}" here.`) };
  };

  return {
    /** The contract as signed, and the open pull requests that would change it. */
    async get_contract(component: string): Promise<ToolResult> {
      const loaded = load(component);
      if (loaded.refusal !== undefined) return loaded.refusal;
      const { contract } = loaded;

      let pending: GitHubStatus & { pullRequests?: unknown[] };
      if (github === undefined) {
        // No remote, so no pull requests. That is known, not unread.
        pending = { status: "ok", pullRequests: [] };
      } else {
        try {
          const pullRequests: unknown[] = [];
          for (const pull of await github.openPullRequests()) {
            const review = await readReview(github, pull.number);
            if (!review.signedFiles.includes(contractPath(component))) continue;
            pullRequests.push({
              number: review.number,
              title: review.title,
              url: review.url,
              author: review.author.login,
              proposedRevision: review.contracts.find(
                (file) => file.path === contractPath(component),
              )?.diff.headRevision,
              satisfied: review.signatures.satisfied,
              missingGroups: review.signatures.missingGroups,
              groups: review.groups,
            });
          }
          pending = { status: "ok", pullRequests };
        } catch (error) {
          pending = { status: "unavailable", reason: reasonOf(error) };
        }
      }
      return ok({
        contract,
        signOff: {
          // What is in the checkout was merged, so it is signed at this revision.
          signedRevision: contract.revision,
          owners: contract.owners,
          pending,
        },
      });
    },

    /** Findings with their state, what was expected and observed, and the evidence. */
    async list_drift(component?: string): Promise<ToolResult> {
      if (component !== undefined) {
        const loaded = load(component);
        if (loaded.refusal !== undefined) return loaded.refusal;
      }
      const result = await readFindings(root, github);
      if (!result.ok) {
        return refuse(
          "findings/unreadable",
          `The findings could not be read${result.where === "" ? "" : ` (${result.where})`}.`,
          result.errors,
        );
      }
      return ok({
        // Without GitHub no finding can read change-pending. The status says which it was.
        github: result.state.github,
        findings: result.state.findings
          .filter((finding) => component === undefined || finding.contract === component)
          .map((finding) => ({
            key: finding.key,
            component: finding.contract,
            requirement: finding.requirement,
            scenario: finding.scenario,
            check: finding.check,
            state: finding.state,
            expected: finding.failed.expected,
            observed: finding.failed.observed,
            evidence: finding.failed.evidence ?? null,
            lastFailed: {
              run: finding.failed.run,
              build: finding.failed.build,
              contractRevision: finding.failed.contractRevision,
            },
            latest: finding.latest,
            ...(finding.pullRequest === undefined ? {} : { pullRequest: finding.pullRequest }),
            ...(finding.reason === undefined ? {} : { reason: finding.reason }),
          })),
      });
    },

    /** Where the component is used: the scenarios its contract lists, and static imports. */
    async list_usages(component: string): Promise<ToolResult> {
      const loaded = load(component);
      if (loaded.refusal !== undefined) return loaded.refusal;
      return ok({ component, usages: listUsages(root, loaded.contract) });
    },

    /** Checks a patch against the current revision. With `publish`, opens a pull request. */
    async draft_proposal(input: DraftInput): Promise<ToolResult> {
      const checked = checkProposal(root, {
        contract: input.component,
        baseRevision: input.baseRevision,
        reason: input.reason,
        patch: input.patch,
      });
      if (!checked.ok) {
        const first = checked.errors[0];
        return refuse(
          first?.code ?? "proposal/refused",
          first?.message ?? "The proposal was refused.",
          checked.errors,
        );
      }
      const { proposal } = checked;
      const { findingKey } = input;
      if (findingKey !== undefined && !findingKey.startsWith(`${proposal.contract}/`)) {
        return refuse(
          "proposal/wrong-finding",
          `Finding "${findingKey}" does not belong to contract "${proposal.contract}".`,
        );
      }
      const draft = {
        component: proposal.contract,
        baseRevision: proposal.baseRevision,
        proposedRevision: proposal.baseRevision + 1,
        ...(findingKey === undefined ? {} : { findingKey }),
      };
      if (input.publish !== true) return ok({ ...draft, valid: true, published: false });

      if (bot === undefined) {
        return refuse(
          "proposal/no-bot-token",
          "Publishing needs a bot's token in SEAM_BOT_TOKEN. A person's own token is never used, because the pull request's author must count for no owner group. The draft itself is valid.",
        );
      }
      try {
        const published = await publishDraft(bot, root, proposal, findingKey);
        return ok({ ...draft, valid: true, published: true, ...published });
      } catch (error) {
        return error instanceof ReviewError
          ? refuse(error.code, error.message, error.errors)
          : refuse("github/failed", reasonOf(error));
      }
    },
  };
}
