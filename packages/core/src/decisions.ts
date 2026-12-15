// Local evidence only. Neither the signing policy nor the automation gates read this archive.
import { createHash, randomUUID } from "node:crypto";
import {
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { GitHubPort, PullRequest, PullRequestDetail } from "./github.ts";
import { loadOwners, OWNERS_PATH } from "./owners.ts";
import type { Proposal } from "./proposal.ts";
import type { Person } from "./signatures.ts";
import { ajv } from "./validation.ts";

const DIRECTORY = "seam-decisions";
type Actor = { login: string; id: number | null; kind: "account" | "automation" | "unknown" };
type RecordBody =
  | {
      kind: "pull";
      number: number;
      url: string | null;
      title: string | null;
      description: string | null;
      head: string;
      source: "publication" | "observation";
      status: "open" | "merged" | "closed" | "unknown";
      author: Actor;
      files: string[];
      proposal: Proposal | null;
      reviews: {
        actor: Actor;
        state: string;
        commit: string | null;
        time: string | null;
        body: string | null;
        id: number | null;
      }[];
    }
  | {
      kind: "delegation";
      commit: string;
      author: string;
      time: string;
      rule: string;
      signedBy: string[] | null;
    }
  | {
      kind: "association";
      commit: string;
      number: number;
      url: string;
    };

export interface DecisionRecord {
  version: 1;
  capturedAt: string;
  evidence: RecordBody;
}

const string = { type: "string" };
const nullable = { type: ["string", "null"] };
const id = { type: ["integer", "null"] };
const strings = { type: "array", items: string };
function shape(properties: Record<string, unknown>) {
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}
const actor = shape({ login: string, id, kind: { enum: ["account", "automation", "unknown"] } });
const number = { type: "integer", minimum: 1 };
const valid = ajv.compile<DecisionRecord>(
  shape({
    version: { const: 1 },
    capturedAt: string,
    evidence: {
      oneOf: [
        shape({ kind: { const: "association" }, commit: string, number, url: string }),
        shape({
          kind: { const: "delegation" },
          commit: string,
          author: string,
          time: string,
          rule: string,
          signedBy: { anyOf: [strings, { type: "null" }] },
        }),
        shape({
          kind: { const: "pull" },
          number,
          url: nullable,
          title: nullable,
          description: nullable,
          head: string,
          source: { enum: ["publication", "observation"] },
          status: { enum: ["open", "merged", "closed", "unknown"] },
          author: actor,
          files: strings,
          proposal: {
            anyOf: [
              { type: "null" },
              shape({
                contract: string,
                baseRevision: { type: "integer" },
                reason: string,
                patch: { type: "array", items: { type: "object" } },
              }),
            ],
          },
          reviews: {
            type: "array",
            items: shape({
              actor,
              state: string,
              commit: nullable,
              time: nullable,
              body: nullable,
              id,
            }),
          },
        }),
      ],
    },
  }),
);

// The name identifies the evidence, so re-reading it preserves the original capture time.
function nameFor(evidence: RecordBody) {
  return `${createHash("sha256").update(JSON.stringify(evidence)).digest("hex")}.json`;
}

function directory(root: string) {
  const path = join(root, DIRECTORY);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory())
    throw new Error("Decision directory unavailable");
  return path;
}

function read(dir: string, name: string): DecisionRecord {
  const path = join(dir, name);
  if (!lstatSync(path).isFile()) throw new Error("Expected a regular file");
  const record: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    !valid(record) ||
    !Number.isFinite(Date.parse(record.capturedAt)) ||
    nameFor(record.evidence) !== name
  )
    throw new Error("Invalid decision record");
  return record;
}

export function readDecisions(root: string) {
  const records: DecisionRecord[] = [];
  let unreadable = 0;
  try {
    if (lstatSync(join(root, DIRECTORY), { throwIfNoEntry: false })) {
      const dir = directory(root);
      for (const name of readdirSync(dir)) {
        if (!name.endsWith(".json")) continue;
        try {
          records.push(read(dir, name));
        } catch {
          unreadable++;
        }
      }
    }
  } catch {
    unreadable++;
  }
  records.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  return { records, unreadable };
}

/** Publish a complete file without replacing an earlier capture, even across processes. */
export function saveDecision(root: string, evidence: RecordBody): boolean {
  try {
    const record: DecisionRecord = { version: 1, capturedAt: new Date().toISOString(), evidence };
    if (!valid(record)) return false;
    mkdirSync(join(root, DIRECTORY), { recursive: true, mode: 0o700 });
    const dir = directory(root);
    // Seam can also run in projects that do not use this repository's .gitignore.
    const ignore = join(dir, ".gitignore");
    if (!lstatSync(ignore, { throwIfNoEntry: false })) {
      try {
        writeFileSync(ignore, "*\n", { flag: "wx", mode: 0o600 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    if (!lstatSync(ignore).isFile() || readFileSync(ignore, "utf8").trim() !== "*") return false;
    const name = nameFor(evidence);
    const target = join(dir, name);
    if (!lstatSync(target, { throwIfNoEntry: false })) {
      const temp = join(dir, `${randomUUID()}.tmp`);
      writeFileSync(temp, JSON.stringify(record), { flag: "wx", mode: 0o600, flush: true });
      try {
        linkSync(temp, target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      } finally {
        unlinkSync(temp);
      }
    }
    read(dir, name);
    return true;
  } catch {
    // A local failure must never turn an already posted review into a retry.
    return false;
  }
}

export function savePull(
  root: string,
  detail: PullRequestDetail,
  proposal?: Proposal,
  source: "publication" | "observation" = "observation",
) {
  const owners = loadOwners(join(root, OWNERS_PATH));
  const agents = owners.ok ? (owners.owners?.agents ?? []) : [];
  const identity = (person: Person): Actor => ({
    login: person.login,
    id: person.id ?? null,
    kind:
      person.login === "ghost"
        ? "unknown"
        : person.bot || agents.some((name) => name.toLowerCase() === person.login.toLowerCase())
          ? "automation"
          : "account",
  });
  return saveDecision(root, {
    kind: "pull",
    source,
    number: detail.number,
    url: detail.url ?? null,
    title: detail.title ?? null,
    description: detail.body ?? null,
    head: detail.headSha,
    status: detail.merged
      ? "merged"
      : detail.open
        ? "open"
        : detail.open === false
          ? "closed"
          : "unknown",
    author: identity(detail.author),
    files: detail.changedFiles,
    proposal: proposal
      ? {
          contract: proposal.contract,
          baseRevision: proposal.baseRevision,
          reason: proposal.reason,
          patch: proposal.patch,
        }
      : null,
    reviews: detail.reviews.map((review) => ({
      actor: identity(review),
      state: review.state,
      commit: review.commitId,
      time: review.submittedAt ?? null,
      body: review.body ?? null,
      id: review.reviewId ?? null,
    })),
  });
}

/** GitHub has already accepted the write. Never retry it on a failed read-back. */
export async function rememberPublication(
  root: string,
  github: GitHubPort,
  pull: PullRequest,
  changedFiles: string[],
  proposal?: Proposal,
) {
  try {
    const detail: PullRequestDetail = pull.receipt
      ? {
          number: pull.number,
          url: pull.url,
          headSha: pull.receipt.headSha,
          author: pull.receipt.author,
          ...(pull.title ? { title: pull.title } : {}),
          body: pull.body,
          changedFiles,
          reviews: [],
          open: true,
        }
      : await github.pullRequest(pull.number);
    if (savePull(root, detail, proposal, pull.receipt ? "publication" : "observation")) return;
  } catch {
    /* Report the gap separately from publication. */
  }
  console.warn(`Published #${pull.number}, but Seam could not save its local decision record.`);
}
