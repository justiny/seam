// The local API: one HTTP server over the loader and the index, for the UI and the MCP
// server. It binds to 127.0.0.1 and refuses requests from other hosts. Almost everything is
// a read. The writes are: saving a proposal to a folder outside `.seam/`, and three things
// done on GitHub as the person the token belongs to: sign, decline and publish.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import {
  bundlePath,
  CONTRACTS_DIR,
  type Contract,
  type ContractVersion,
  checkProposal,
  DB_FILE,
  decline,
  deployedScan,
  findingTrailers,
  type GitHubPort,
  type GitHubStatus,
  isRecord,
  latestBundlePath,
  listProposals,
  loadBundle,
  loadRule,
  loadScenarios,
  loadTokens,
  type Observation,
  type PullRequest,
  publishProposal,
  type RequirementChange,
  ReviewError,
  type Rule,
  readContracts,
  readDecisions,
  readEnvelope,
  readFindings,
  readIndex,
  readReview,
  readScans,
  requirementHistory,
  resolveToken,
  rulePaths,
  ruleTrailer,
  runTime,
  SCENARIOS_PATH,
  type Scenario,
  saveDecision,
  saveProposal,
  savePull,
  scenarioUrl,
  sign,
  validateRule,
} from "@seam/core";

export const HOST = "127.0.0.1";
export const DEFAULT_PORT = 4174;

/** One commit that changed a file under `.seam/`. */
export interface SignedChange {
  commit: string;
  /** ISO time the commit was authored. */
  time: string;
  author: string;
  subject: string;
  files: string[];
}

/** A merge an agent made under a signed rule, with the rule as the branch held it then. */
export interface RuleMerge {
  commit: string;
  /** ISO time of the merge. */
  time: string;
  /** Who made the merge commit. */
  author: string;
  subject: string;
  /** The rule the commit names. */
  rule: string;
  /**
   * Who signed that rule, read from the rule file on the branch just before the merge. Null
   * when the branch held no such rule then, so the commit's claim has nothing behind it.
   */
  signedBy: string[] | null;
}

export interface ServerOptions {
  /** Repo root holding `.seam/` and `seam.db`. */
  root: string;
  /** Undefined when the repo has no GitHub remote. The token stays inside this port. */
  github?: GitHubPort;
  /** Folder of static files for the UI. */
  uiDir?: string;
  /** Reads the git log of `.seam/`. Injected so tests need no repository. */
  signedChanges?: (root: string) => SignedChange[];
  /** Reads the merges made under a rule. Injected so tests need no repository. */
  ruleMerges?: (root: string) => RuleMerge[];
  /** Reads every version of one file from git. Injected so tests need no repository. */
  contractVersions?: (root: string, path: string) => ContractVersion[];
}

/** One file the contract names as source, with the lines a check pointed at. */
export interface SourceFile {
  path: string;
  role: "styles" | "code";
  /** The name after `#` in `source.code`, when there is one. */
  symbol?: string;
  /** Null when the file is missing, outside the repo or too large to show. */
  lines: string[] | null;
  marks: { line: number; requirement: string }[];
}

/** Everything the Components screen shows for one component. */
export interface LensesData {
  contract: Contract;
  rules: Rule[];
  unreadableRules: boolean;
  scan: { run: string; build: string; revision: number | null; pending: boolean } | null;
  /** The address the latest scan measured, or null with no scan. */
  target: string | null;
  scenarios: (Scenario & { url: string | null; checked: boolean; reason?: string })[];
  /** The value of each token a requirement names. */
  tokens: Record<string, string>;
  /** The latest scan's observations of this contract. */
  observations: Observation[];
  history: Record<string, RequirementChange[]>;
  sources: SourceFile[];
}

const MAX_SOURCE_BYTES = 256 * 1024;
const MAX_BODY_BYTES = 64 * 1024;

export type LedgerEntry =
  | ({ kind: "change"; pullRequest?: { number: number; url: string } } & SignedChange)
  | ({ kind: "delegated"; pullRequest?: { number: number; url: string } } & RuleMerge)
  | {
      kind: "review";
      proposal?: { files: string[]; open: boolean };
      time: string;
      login: string;
      /** True when the reviewer is not a person's account. */
      bot: boolean;
      state: string;
      commit: string | null;
      pullRequest: { number: number; url: string };
    }
  | {
      kind: "scan";
      time: string;
      run: string;
      runner: string;
      build: string;
      checked: number;
      notChecked: number;
      failed: number;
    };

const UI_DIR = resolve(import.meta.dirname, "..", "..", "ui", "public");

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** The git log of `.seam/`, newest first. An empty list outside a repository. */
export function gitSignedChanges(root: string): SignedChange[] {
  let out: string;
  try {
    out = execFileSync(
      "git",
      ["log", "--format=%x1e%H%x1f%aI%x1f%an%x1f%s", "--name-only", "--", ".seam"],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 2 ** 26 },
    );
  } catch {
    return [];
  }
  return out
    .split("\x1e")
    .slice(1)
    .flatMap((record): SignedChange[] => {
      const [header = "", ...rest] = record.split("\n");
      const [commit, time, author, subject] = header.split("\x1f");
      if (commit === undefined || time === undefined) return [];
      return [
        {
          commit,
          time: new Date(time).toISOString(),
          author: author ?? "",
          subject: subject ?? "",
          files: rest.filter((line) => line.startsWith(".seam/")),
        },
      ];
    });
}

/**
 * Every merge whose message names a rule, newest first. The signer is not taken from the
 * message. It is read from the rule file the branch held when the merge was made.
 */
export function gitRuleMerges(root: string): RuleMerge[] {
  const git = (args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 2 ** 26,
    });
  let out: string;
  try {
    out = git(["log", "--grep=^Seam-Rule:", "--format=%x1e%H%x1f%aI%x1f%an%x1f%s%x1f%b"]);
  } catch {
    return [];
  }
  return out
    .split("\x1e")
    .slice(1)
    .flatMap((record): RuleMerge[] => {
      const [commit, time, author, subject, body] = record.split("\x1f");
      const rule = ruleTrailer(body ?? "");
      if (commit === undefined || time === undefined || rule === undefined) return [];
      let signedBy: string[] | null = null;
      try {
        const held = validateRule(
          JSON.parse(git(["show", `${commit}^1:.seam/rules/${rule}.json`])),
        );
        if (held.ok) signedBy = held.rule.signedBy;
      } catch {
        // The branch held no such rule. The entry says so.
      }
      return [
        {
          commit,
          time: new Date(time).toISOString(),
          author: author ?? "",
          subject: subject ?? "",
          rule,
          signedBy,
        },
      ];
    });
}

/** Every commit that touched one file, with the file as each left it. */
export function gitContractVersions(root: string, path: string): ContractVersion[] {
  const git = (args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 2 ** 26,
    });
  let log: string;
  try {
    log = git(["log", "--format=%H%x1f%aI%x1f%an%x1f%s", "--", path]);
  } catch {
    return [];
  }
  return log
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line): ContractVersion[] => {
      const [commit, time, author, subject] = line.split("\x1f");
      if (commit === undefined || time === undefined) return [];
      let text: string | undefined;
      try {
        text = git(["show", `${commit}:${path.split(sep).join("/")}`]);
      } catch {
        // The commit removed the file.
      }
      return [
        {
          commit,
          time: new Date(time).toISOString(),
          author: author ?? "",
          subject: subject ?? "",
          text,
        },
      ];
    });
}

const loadContracts = readContracts;
const envelope = readEnvelope;

class NotFound extends Error {}

/** Builds the request handler. `createServer(handler)` or a test can call it directly. */
export function createHandler(
  options: ServerOptions,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  const { root } = options;
  const uiDir = options.uiDir ?? UI_DIR;
  const signedChanges = options.signedChanges ?? gitSignedChanges;
  const ruleMerges = options.ruleMerges ?? gitRuleMerges;
  const contractVersions = options.contractVersions ?? gitContractVersions;
  let captureFailure = false;
  function captured(ok: boolean) {
    if (!ok) captureFailure = true;
  }

  // Observe the same read that feeds Reviews, including the refresh after a
  // sign or decline. Never substitute a saved response for a live policy input.
  const github =
    options.github &&
    new Proxy(options.github, {
      get(target, key) {
        if (key === "pullRequest")
          return async (number: number) => {
            const detail = await target.pullRequest(number);
            if (
              detail.changedFiles.some((path) => path.startsWith(".seam/")) ||
              findingTrailers(detail.body ?? "").length
            )
              captured(savePull(root, detail));
            return detail;
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  async function ledger() {
    // Refresh associations too. A previously visible pull can disappear.
    const github = options.github;
    const changes = signedChanges(root);
    const entries: LedgerEntry[] = [];
    const pulls = new Map<number, PullRequest>();
    // A repo with no GitHub remote has no reviews to read. That is known, not unread.
    let reviews: GitHubStatus = { status: "ok" };

    const merges = ruleMerges(root).map((merge) => ({ kind: "delegated" as const, ...merge }));
    for (const change of [...changes.map((c) => ({ kind: "change" as const, ...c })), ...merges]) {
      if (change.kind === "delegated")
        captured(
          saveDecision(root, {
            kind: "delegation",
            commit: change.commit,
            time: change.time,
            author: change.author,
            rule: change.rule,
            signedBy: change.signedBy,
          }),
        );
      let pull: PullRequest | undefined;
      if (github !== undefined && reviews.status === "ok") {
        try {
          const found = await github.pullRequestsForCommit(change.commit);
          if (found.length === 1) [pull] = found;
          if (pull !== undefined) {
            pulls.set(pull.number, pull);
            captured(
              saveDecision(root, {
                kind: "association",
                commit: change.commit,
                number: pull.number,
                url: pull.url,
              }),
            );
          }
        } catch (error) {
          reviews = {
            status: "unavailable",
            reason: error instanceof Error ? error.message : "unknown error",
          };
        }
      }
      entries.push({
        ...change,
        ...(pull === undefined ? {} : { pullRequest: { number: pull.number, url: pull.url } }),
      });
    }

    if (github !== undefined && reviews.status === "ok") {
      try {
        // A declined proposal may never leave a commit on the branch. Read its
        // reviews afresh, without treating its proposed files as signed changes.
        const proposals = new Map<number, boolean>();
        const implementations = new Set<number>();
        for (const pull of await github.recentPullRequests()) {
          if (pulls.has(pull.number)) continue;
          if (pull.merged) {
            if (!findingTrailers(pull.body).length) continue;
            implementations.add(pull.number);
          } else proposals.set(pull.number, pull.open);
          pulls.set(pull.number, pull);
        }
        for (const pull of pulls.values()) {
          const detail = await github.pullRequest(pull.number);
          const open = proposals.get(pull.number);
          const files = detail.changedFiles.filter((path) => path.startsWith(".seam/"));
          if (open !== undefined && files.length === 0 && !findingTrailers(pull.body).length)
            continue;
          captured(
            savePull(root, {
              ...detail,
              body: detail.body ?? pull.body,
              url: detail.url ?? pull.url,
              ...(!detail.title && pull.title ? { title: pull.title } : {}),
            }),
          );
          if (implementations.has(pull.number) || (open !== undefined && files.length === 0))
            continue;
          for (const review of detail.reviews) {
            if (review.submittedAt === undefined) continue;
            entries.push({
              kind: "review",
              ...(open === undefined ? {} : { proposal: { files, open } }),
              time: new Date(review.submittedAt).toISOString(),
              login: review.login,
              bot: review.bot,
              state: review.state,
              commit: review.commitId,
              pullRequest: { number: pull.number, url: pull.url },
            });
          }
        }
      } catch (error) {
        reviews = {
          status: "unavailable",
          reason: error instanceof Error ? error.message : "unknown error",
        };
      }
    }

    for (const scan of readScans(resolve(root, DB_FILE))) {
      entries.push({ kind: "scan", time: runTime(scan.run), ...scan });
    }
    // Newest first. Ties keep their order: changes, then reviews, then scans.
    entries.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
    // When GitHub failed part-way, reviews are left out altogether, not half-listed.
    return {
      reviews,
      archive: { ...readDecisions(root), captureFailure },
      entries: reviews.status === "ok" ? entries : entries.filter((e) => e.kind !== "review"),
    };
  }

  /** A file the contract names, read only when it sits inside the repo. */
  function sourceFile(
    path: string,
    role: SourceFile["role"],
    observations: readonly Observation[],
  ): SourceFile {
    const [file = "", symbol] = path.split("#");
    const full = resolve(root, file);
    let lines: string[] | null = null;
    if (
      full.startsWith(resolve(root) + sep) &&
      existsSync(full) &&
      statSync(full).isFile() &&
      statSync(full).size <= MAX_SOURCE_BYTES
    ) {
      lines = readFileSync(full, "utf8").replace(/\n$/, "").split("\n");
    }
    // A mark is a line a check recorded as evidence. Nothing here guesses one.
    const marks = new Map<string, { line: number; requirement: string }>();
    for (const observation of observations) {
      const match = /^(.+):(\d+)$/.exec(observation.evidence ?? "");
      if (match?.[1] !== file) continue;
      const line = Number(match[2]);
      marks.set(`${line} ${observation.requirement}`, {
        line,
        requirement: observation.requirement,
      });
    }
    return {
      path: file,
      role,
      ...(symbol === undefined ? {} : { symbol }),
      lines,
      marks: [...marks.values()].sort((a, b) => a.line - b.line),
    };
  }

  function lenses(contract: Contract): LensesData {
    const file = latestBundlePath(resolve(root, DB_FILE));
    const loaded = file === undefined ? undefined : loadBundle(resolve(root, file));
    const bundle = loaded?.ok === true ? loaded.bundle : undefined;
    const observations = (bundle?.observations ?? []).filter((o) => o.contract === contract.id);
    const notChecked = new Map(
      (bundle?.coverage.notChecked ?? []).map((n) => [n.scenario, n.reason]),
    );
    const all = loadScenarios(resolve(root, SCENARIOS_PATH));
    const scenarios = (all.ok ? all.scenarios : [])
      .filter((scenario) => contract.scenarios.includes(scenario.id))
      .map((scenario) => {
        const checked = bundle?.coverage.checked.includes(scenario.id) ?? false;
        return {
          ...scenario,
          url: bundle === undefined ? null : scenarioUrl(bundle.inputs.target, scenario),
          checked,
          // A scenario the latest scan never mentions was not checked either (INV-6).
          ...(checked ? {} : { reason: notChecked.get(scenario.id) ?? "not in the latest scan" }),
        };
      });

    const tokenFile = loadTokens(resolve(root, contract.source.tokens));
    const tokens: Record<string, string> = {};
    for (const requirement of contract.requirements) {
      if (!("token" in requirement) || !tokenFile.ok) continue;
      const resolved = resolveToken(tokenFile.tokens, requirement.token);
      if (resolved !== undefined) tokens[requirement.token] = resolved.value;
    }

    const rules = rulePaths(root).map(loadRule);
    const inputs = bundle?.inputs.contracts.filter((item) => item.id === contract.id);
    return {
      contract,
      rules: rules.flatMap((item) =>
        item.ok && item.rule.conditions.contract === contract.id ? [item.rule] : [],
      ),
      unreadableRules: rules.some((item) => !item.ok),
      scan:
        bundle === undefined
          ? null
          : {
              run: bundle.run,
              build: bundle.inputs.build,
              revision: inputs?.length === 1 ? (inputs[0]?.revision ?? null) : null,
              pending: bundle.rollout === "pending",
            },
      target: bundle?.inputs.target ?? null,
      scenarios,
      tokens,
      observations,
      history: requirementHistory(
        contractVersions(root, join(CONTRACTS_DIR, `${contract.id}.json`)),
      ),
      sources: [
        ...(contract.source.styles ?? []).map((path) => sourceFile(path, "styles", observations)),
        sourceFile(contract.source.code, "code", observations),
      ],
    };
  }

  async function api(path: string): Promise<unknown> {
    if (path === "/api/contracts") return loadContracts(root);
    if (path.startsWith("/api/contracts/")) {
      const id = decodeURIComponent(path.slice("/api/contracts/".length));
      const contract = loadContracts(root).find((c) => c.id === id);
      if (contract === undefined) throw new NotFound(`no contract "${id}"`);
      return contract;
    }
    if (path === "/api/findings" || path.startsWith("/api/findings/")) {
      const read = await readFindings(root, github);
      // No index yet is an honest empty list, and latestScan says why. Any other failure,
      // such as a contract that does not load, is an error: an empty list would read as clean.
      if (!read.ok && read.errors.some((error) => error.code !== "index/missing")) {
        const where = read.where === "" ? "" : `${read.where}: `;
        throw new Error(`findings unavailable: ${where}${read.errors[0]?.message ?? "unknown"}`);
      }
      const state = read.ok ? read.state : undefined;
      const github_: GitHubStatus = state?.github ?? {
        status: "unavailable",
        reason: read.ok ? "" : (read.errors[0]?.message ?? "no index"),
      };
      if (path === "/api/findings") return { github: github_, findings: state?.findings ?? [] };
      // A finding key holds slashes, so the rest of the path is the key.
      const key = decodeURIComponent(path.slice("/api/findings/".length));
      const finding = state?.findings.find((f) => f.key === key);
      if (finding === undefined) throw new NotFound(`no finding "${key}"`);
      return { github: github_, finding };
    }
    if (path.startsWith("/api/bundles/")) {
      const run = decodeURIComponent(path.slice("/api/bundles/".length));
      const db = resolve(root, DB_FILE);
      const file = run === "latest" ? latestBundlePath(db) : bundlePath(db, run);
      const loaded = file === undefined ? undefined : loadBundle(resolve(root, file));
      if (loaded === undefined || !loaded.ok) throw new NotFound("no scan has been indexed");
      if (run !== "latest" && loaded.bundle.run !== run) throw new NotFound("scan unavailable");
      return loaded.bundle;
    }
    if (path === "/api/coverage") {
      const index = readIndex(resolve(root, DB_FILE));
      const scan = index.ok ? index.index.latestScan : undefined;
      const scenarios = loadScenarios(resolve(root, SCENARIOS_PATH));
      const reasons = new Map((scan?.notChecked ?? []).map((n) => [n.scenario, n.reason]));
      return {
        projectName: process.env.SEAM_PROJECT_NAME?.trim() || null,
        scenarios: (scenarios.ok ? scenarios.scenarios : []).map((scenario) => ({
          id: scenario.id,
          // A scenario the latest scan never mentions was not checked either (INV-6).
          checked: scan?.checked.includes(scenario.id) ?? false,
          ...(scan?.checked.includes(scenario.id)
            ? {}
            : { reason: reasons.get(scenario.id) ?? "not in the latest scan" }),
        })),
      };
    }
    if (path === "/api/ledger") return ledger();
    if (path.startsWith("/api/lenses/")) {
      const id = decodeURIComponent(path.slice("/api/lenses/".length));
      const contract = loadContracts(root).find((c) => c.id === id);
      if (contract === undefined) throw new NotFound(`no contract "${id}"`);
      return lenses(contract);
    }
    if (path === "/api/proposals") return listProposals(root);
    if (path === "/api/pulls") {
      // Open pull requests that change a signed file: the ones waiting for signatures.
      if (github === undefined) {
        // No remote, so no pull requests. That is known, not unread.
        return { github: { status: "ok" }, pulls: [] };
      }
      try {
        const pulls: {
          number: number;
          title: string;
          url: string;
          author: string;
          signedFiles: string[];
        }[] = [];
        for (const pull of await github.openPullRequests()) {
          const detail = await github.pullRequest(pull.number);
          const signedFiles = [...new Set(detail.changedFiles)].filter((file) =>
            file.startsWith(".seam/"),
          );
          if (signedFiles.length === 0) continue;
          pulls.push({
            number: pull.number,
            title: pull.title ?? detail.title ?? `Pull request #${pull.number}`,
            url: pull.url,
            author: detail.author.login,
            signedFiles,
          });
        }
        return { github: { status: "ok" }, pulls };
      } catch (error) {
        return {
          github: {
            status: "unavailable",
            reason: error instanceof Error ? error.message : "unknown error",
          },
          pulls: [],
        };
      }
    }
    if (/^\/api\/pulls\/[1-9]\d*$/.test(path)) {
      if (github === undefined) throw new NotFound("this repo has no GitHub origin remote");
      return readReview(github, Number(path.slice("/api/pulls/".length)), deployedScan(root));
    }
    throw new NotFound(`no endpoint ${path}`);
  }

  /**
   * A screenshot a scan saved beside its bundle: `/evidence/<run>/<file>.png`. The run must
   * be indexed and the file name plain, so nothing outside a bundle's own folder is served.
   */
  function evidenceFile(path: string): string | undefined {
    const [run, name, ...rest] = decodeURIComponent(path.slice("/evidence/".length)).split("/");
    if (run === undefined || name === undefined || rest.length > 0) return undefined;
    if (!/^[\w.-]+\.png$/.test(name) || name.includes("..")) return undefined;
    const bundle = bundlePath(resolve(root, DB_FILE), run);
    if (bundle === undefined) return undefined;
    const file = join(resolve(root, bundle).replace(/\.json$/, ""), name);
    return existsSync(file) && statSync(file).isFile() ? file : undefined;
  }

  function staticFile(path: string): { file: string; type: string } | undefined {
    const candidate = normalize(join(uiDir, decodeURIComponent(path)));
    if (candidate !== uiDir && !candidate.startsWith(uiDir + sep)) return undefined;
    for (const file of [candidate, join(candidate, "index.html")]) {
      if (existsSync(file) && statSync(file).isFile()) {
        return { file, type: CONTENT_TYPES[extname(file)] ?? "application/octet-stream" };
      }
    }
    return undefined;
  }

  return async (request, response) => {
    const json = (status: number, body: unknown) => {
      response
        .writeHead(status, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        })
        .end(request.method === "HEAD" ? undefined : `${JSON.stringify(body, null, 2)}\n`);
    };
    const refuse = (status: number, code: string, message: string) =>
      json(status, { error: { code, message } });

    // Only this machine may ask. The Host check stops a web page elsewhere from reaching the
    // server through a DNS name that points here; the Origin check stops cross-site requests.
    const port = request.socket.localPort;
    const allowed = [`${HOST}:${port}`, `localhost:${port}`];
    const host = request.headers.host ?? "";
    if (!allowed.includes(host)) {
      return refuse(403, "server/other-host", `requests for host "${host}" are refused`);
    }
    const origin = request.headers.origin;
    if (origin !== undefined && !allowed.some((name) => origin === `http://${name}`)) {
      return refuse(403, "server/other-origin", `requests from origin "${origin}" are refused`);
    }
    let path: string;
    try {
      path = new URL(request.url ?? "/", `http://${host}`).pathname;
      decodeURIComponent(path);
    } catch {
      return refuse(400, "server/bad-request", "the request path is not valid");
    }

    // Writes. Saving a proposal lands in a folder outside `.seam/`, so nothing signed changes
    // (INV-2). Signing, declining and publishing go to GitHub as the person the token belongs
    // to. Nothing else is written, here or there.
    const write =
      request.method !== "POST"
        ? undefined
        : path === "/api/proposals"
          ? { kind: "save" as const }
          : (/^\/api\/proposals\/([^/]+)\/publish$/.exec(path)?.[1] ?? "") !== ""
            ? { kind: "publish" as const, id: decodeURIComponent(path.split("/")[3] ?? "") }
            : /^\/api\/pulls\/[1-9]\d*\/(sign|decline)$/.test(path)
              ? {
                  kind: path.endsWith("/sign") ? ("sign" as const) : ("decline" as const),
                  number: Number(path.split("/")[3]),
                }
              : undefined;
    if (write !== undefined) {
      // A write must come from this server's own page. A browser always names the page that
      // sends a POST, so a missing Origin is refused too, not only a foreign one.
      if (origin === undefined) {
        return refuse(403, "server/no-origin", "a write must come from the Seam UI");
      }
      // A form on another site cannot send JSON without asking first.
      if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
        return refuse(415, "server/not-json", "a write is sent as application/json");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request) {
        const bytes: Buffer = Buffer.from(chunk);
        size += bytes.length;
        if (size > MAX_BODY_BYTES) {
          return refuse(413, "server/too-large", "a request body is at most 64 KiB");
        }
        chunks.push(bytes);
      }
      let value: unknown;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return refuse(400, "server/bad-json", "the request body is not JSON");
      }

      if (write.kind === "save") {
        const checked = checkProposal(root, value);
        if (!checked.ok) {
          const stale = checked.errors.some((e) => e.code === "proposal/stale-base");
          return json(stale ? 409 : 422, {
            ...envelope(root),
            error: {
              code: "proposal/refused",
              message: checked.errors[0]?.message ?? "the proposal was refused",
              errors: checked.errors,
            },
          });
        }
        return json(201, { ...envelope(root), data: saveProposal(root, checked.proposal) });
      }

      if (github === undefined) {
        return refuse(503, "server/no-github", "this repo has no GitHub origin remote");
      }
      const text = (key: string) =>
        isRecord(value) && typeof value[key] === "string" ? value[key] : "";
      try {
        const data =
          write.kind === "publish"
            ? await publishProposal(github, root, write.id)
            : write.kind === "sign"
              ? await sign(github, write.number, text("headSha"), text("comment"), text("viewer"))
              : await decline(
                  github,
                  write.number,
                  text("headSha"),
                  text("reason"),
                  text("viewer"),
                );
        return json(200, { ...envelope(root), data });
      } catch (error) {
        if (error instanceof ReviewError) {
          return json(error.status, {
            ...envelope(root),
            error: { code: error.code, message: error.message, errors: error.errors },
          });
        }
        // GitHub refused or could not be reached. Its own words say why.
        const message = error instanceof Error ? error.message : "unknown error";
        return json(502, { ...envelope(root), error: { code: "server/github-failed", message } });
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("allow", "GET, HEAD");
      return refuse(405, "server/read-only", "this path only answers GET");
    }

    if (path === "/api" || path.startsWith("/api/")) {
      try {
        const data = await api(path);
        return json(200, { ...envelope(root), data });
      } catch (error) {
        if (error instanceof NotFound) {
          return json(404, {
            ...envelope(root),
            error: { code: "server/not-found", message: error.message },
          });
        }
        const message = error instanceof Error ? error.message : "unknown error";
        return json(500, { ...envelope(root), error: { code: "server/failed", message } });
      }
    }

    if (path.startsWith("/evidence/")) {
      const file = evidenceFile(path);
      if (file === undefined) return refuse(404, "server/not-found", `nothing at ${path}`);
      response
        .writeHead(200, { "content-type": "image/png", "x-content-type-options": "nosniff" })
        .end(request.method === "HEAD" ? undefined : readFileSync(file));
      return;
    }
    const found = staticFile(path);
    if (found === undefined) return refuse(404, "server/not-found", `nothing at ${path}`);
    response
      .writeHead(200, { "content-type": found.type, "x-content-type-options": "nosniff" })
      .end(request.method === "HEAD" ? undefined : readFileSync(found.file));
  };
}

/** Starts the server on 127.0.0.1. Port 0 picks a free port. */
export function startServer(
  options: ServerOptions & { port?: number },
): Promise<{ server: Server; url: string }> {
  const handler = createHandler(options);
  const server = createServer((request, response) => {
    handler(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  return new Promise((done, failed) => {
    server.once("error", failed);
    server.listen(options.port ?? DEFAULT_PORT, HOST, () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      done({ server, url: `http://${HOST}:${port}` });
    });
  });
}
