import type { Person, Review } from "./signatures.ts";
import { zipEntries } from "./zip.ts";

// Every GitHub call goes through GitHubPort. Core never talks to GitHub any other way,
// so tests use a fake and the rest of core stays pure.

export interface PullRequest {
  number: number;
  url: string;
  /** The description text. Trailers are read from it. */
  body: string;
  title?: string;
  /** Only returned by creation when GitHub supplies the original head. */
  receipt?: { author: Person; headSha: string };
}

/** A pull request in any state, for counting what was tried before. */
export interface PastPullRequest extends PullRequest {
  headRef: string;
  open: boolean;
  merged: boolean;
  /** Its head commit, where its checks are. */
  headSha: string;
}

/** What the signatures policy needs to know about one pull request. */
export interface PullRequestDetail {
  number: number;
  author: Person;
  /** The current head commit. */
  headSha: string;
  /** Repo-relative paths it changes. A rename lists both names. */
  changedFiles: string[];
  /** Every review, oldest first. */
  reviews: Review[];
  title?: string;
  body?: string;
  url?: string;
  /** The branch it would merge into. */
  baseRef?: string;
  /** False once it is merged or closed. Absent means open. */
  open?: boolean;
  merged?: boolean;
}

/** One check or status on a commit, reduced to what a person needs. */
export interface Check {
  name: string;
  state: "success" | "failure" | "pending" | "neutral";
  url?: string;
}

/** A review Seam posts for a person: a signature, or a decline with its reason. */
export interface NewReview {
  /** The commit the person looked at. */
  commitId: string;
  event: "APPROVE" | "REQUEST_CHANGES";
  /** Required when requesting changes. */
  body?: string;
}

/** A commit status: the red or green mark GitHub shows beside a commit. */
export interface CommitStatus {
  state: "success" | "failure" | "error" | "pending";
  /** The check's name, such as seam/signatures. */
  context: string;
  description: string;
}

export interface GitHubPort {
  /** Pull requests that are open right now. */
  openPullRequests(): Promise<PullRequest[]>;
  /** All pull requests, newest first, including closed and merged attempts. */
  recentPullRequests(): Promise<PastPullRequest[]>;
  pullRequest(number: number): Promise<PullRequestDetail>;
  /** The pull requests a commit belongs to. */
  pullRequestsForCommit(sha: string): Promise<PullRequest[]>;
  /** A status on a commit. Only CI calls this. */
  setStatus(sha: string, status: CommitStatus): Promise<void>;

  /** Who the token belongs to. */
  viewer(): Promise<Person>;
  /** A file's text and blob id at a branch or commit, or undefined when it is not there. */
  fileAt(path: string, ref: string): Promise<{ text: string; sha: string } | undefined>;
  /** The files directly inside a folder at a branch or commit. A missing folder has none. */
  filesAt(dir: string, ref: string): Promise<string[]>;
  /** Check runs and statuses on a commit, by name. */
  checks(sha: string): Promise<Check[]>;
  /** Posts a review as the token's owner, so GitHub records their name. */
  review(number: number, review: NewReview): Promise<void>;
  defaultBranch(): Promise<string>;
  /** The commit a branch points at. */
  branchHead(branch: string): Promise<string>;
  createBranch(name: string, sha: string): Promise<void>;
  /** Replaces one file on a branch, as one commit by the token's owner. */
  putFile(file: {
    path: string;
    branch: string;
    text: string;
    /** The blob id of the file being replaced. */
    sha: string;
    message: string;
  }): Promise<void>;
  openPullRequest(pull: {
    title: string;
    head: string;
    base: string;
    body: string;
  }): Promise<PullRequest>;
  /** Adds labels to a pull request. */
  addLabels(number: number, labels: string[]): Promise<void>;
  /**
   * The scan bundle the seam/scan job uploaded for a commit, as parsed JSON, or undefined
   * when there is none. It is data a pull request produced, so the caller validates it.
   */
  pullRequestScan(sha: string): Promise<unknown>;
  /** Merges a pull request as the token's owner. GitHub refuses when the head has moved. */
  merge(
    number: number,
    merge: { sha: string; title: string; message: string },
  ): Promise<{
    sha: string;
  }>;
}

/** The workflow whose scan job uploads the bundle, and the artifact it uploads. */
const SCAN_WORKFLOW = ".github/workflows/seam-pr.yml";
const SCAN_ARTIFACT = "seam-bundle";
const MAX_ARTIFACT_BYTES = 16 * 1024 * 1024;

/** A GitHubPort that answers from a list. For tests. */
export class FakeGitHub implements GitHubPort {
  #open: (PullRequest & { headRef?: string })[];

  constructor(open: PullRequest[] = []) {
    this.#open = open;
  }

  /** Details by pull request number, for the signatures policy. Tests fill it in. */
  readonly details = new Map<number, PullRequestDetail>();
  /** Every status that was set, in order. */
  readonly statuses: { sha: string; status: CommitStatus }[] = [];

  async openPullRequests(): Promise<PullRequest[]> {
    return this.#open;
  }

  /** Pull requests that are no longer open. Tests fill it in. */
  readonly past: PastPullRequest[] = [];
  async recentPullRequests(): Promise<PastPullRequest[]> {
    return [
      ...this.past,
      ...this.#open.map((pull) => ({
        ...pull,
        headRef: pull.headRef ?? "topic",
        open: true,
        merged: false,
        headSha: this.details.get(pull.number)?.headSha ?? `head-${pull.number}`,
      })),
    ];
  }

  async pullRequest(number: number): Promise<PullRequestDetail> {
    const detail = this.details.get(number);
    if (detail === undefined) throw new Error(`no pull request #${number}`);
    return detail;
  }

  /** Pull requests by commit, for the ledger. Tests fill it in. */
  readonly commitPulls = new Map<string, PullRequest[]>();

  async pullRequestsForCommit(sha: string): Promise<PullRequest[]> {
    return this.commitPulls.get(sha) ?? [];
  }

  async setStatus(sha: string, status: CommitStatus): Promise<void> {
    this.statuses.push({ sha, status });
  }

  /** Who the token belongs to. Tests set it. */
  viewerPerson: Person = { login: "viewer", bot: false };
  async viewer(): Promise<Person> {
    return this.viewerPerson;
  }

  /** File text by `<ref>:<path>`. Tests fill it in. */
  readonly files = new Map<string, string>();
  async fileAt(path: string, ref: string): Promise<{ text: string; sha: string } | undefined> {
    const text = this.files.get(`${ref}:${path}`);
    return text === undefined ? undefined : { text, sha: `blob-${ref}-${path}` };
  }
  async filesAt(dir: string, ref: string): Promise<string[]> {
    const prefix = `${ref}:${dir.replace(/\/+$/, "")}/`;
    return [...this.files.keys()]
      .filter((key) => key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
      .map((key) => key.slice(ref.length + 1));
  }

  /** Checks by commit. Tests fill it in. */
  readonly commitChecks = new Map<string, Check[]>();
  async checks(sha: string): Promise<Check[]> {
    return this.commitChecks.get(sha) ?? [];
  }

  /** Every review that was posted, in order. */
  readonly posted: { number: number; review: NewReview }[] = [];
  /** A posted review also joins the pull request's reviews, as it would on GitHub. */
  async review(number: number, review: NewReview): Promise<void> {
    this.posted.push({ number, review });
    this.details.get(number)?.reviews.push({
      ...this.viewerPerson,
      state: review.event === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED",
      commitId: review.commitId,
      ...(review.body === undefined ? {} : { body: review.body }),
      submittedAt: new Date().toISOString(),
    });
  }

  branch = "main";
  async defaultBranch(): Promise<string> {
    return this.branch;
  }
  /** Branches and the commit each points at. */
  readonly branches = new Map<string, string>([["main", "base-sha"]]);
  async branchHead(branch: string): Promise<string> {
    const sha = this.branches.get(branch);
    if (sha === undefined) throw new Error(`no branch ${branch}`);
    return sha;
  }
  async createBranch(name: string, sha: string): Promise<void> {
    if (this.branches.has(name)) throw new Error(`branch ${name} already exists`);
    this.branches.set(name, sha);
    // A new branch starts with the files of the branch it was cut from.
    for (const [from, at] of this.branches) {
      if (at !== sha || from === name) continue;
      for (const [key, text] of [...this.files]) {
        if (key.startsWith(`${from}:`))
          this.files.set(`${name}:${key.slice(from.length + 1)}`, text);
      }
      break;
    }
  }
  /** Every file that was written, in order. */
  readonly puts: { path: string; branch: string; text: string; sha: string; message: string }[] =
    [];
  async putFile(file: {
    path: string;
    branch: string;
    text: string;
    sha: string;
    message: string;
  }): Promise<void> {
    this.puts.push(file);
    this.files.set(`${file.branch}:${file.path}`, file.text);
  }
  /** Every pull request that was opened, in order. */
  readonly opened: { title: string; head: string; base: string; body: string }[] = [];
  async openPullRequest(pull: {
    title: string;
    head: string;
    base: string;
    body: string;
  }): Promise<PullRequest> {
    this.opened.push(pull);
    const number = 100 + this.opened.length;
    const created = {
      number,
      url: `https://example.test/pull/${number}`,
      body: pull.body,
      title: pull.title,
    };
    this.#open.push({ ...created, headRef: pull.head });
    // The new pull request can be read back: its head holds the branch's files.
    const headSha = `head-${number}`;
    for (const [key, text] of [...this.files]) {
      if (key.startsWith(`${pull.head}:`)) {
        this.files.set(`${headSha}:${key.slice(pull.head.length + 1)}`, text);
      }
    }
    this.details.set(number, {
      number,
      title: pull.title,
      body: pull.body,
      url: created.url,
      author: this.viewerPerson,
      headSha,
      changedFiles: this.puts.filter((put) => put.branch === pull.head).map((put) => put.path),
      reviews: [],
      baseRef: pull.base,
      open: true,
    });
    return created;
  }

  /** Closes a pull request, without merging it unless told otherwise. It stays in the past. */
  close(number: number, merged = false): void {
    for (const pull of this.#open.filter((each) => each.number === number)) {
      const headSha = this.details.get(number)?.headSha ?? `head-${number}`;
      this.past.push({ ...pull, headRef: pull.headRef ?? "topic", open: false, merged, headSha });
    }
    this.#open = this.#open.filter((pull) => pull.number !== number);
    const detail = this.details.get(number);
    if (detail !== undefined) detail.open = false;
  }

  /** Scan bundles by commit. Tests fill it in. */
  readonly scans = new Map<string, unknown>();
  async pullRequestScan(sha: string): Promise<unknown> {
    return this.scans.get(sha);
  }

  /** Every merge that was made, in order. */
  readonly merges: { number: number; sha: string; title: string; message: string }[] = [];
  async merge(
    number: number,
    merge: { sha: string; title: string; message: string },
  ): Promise<{ sha: string }> {
    const detail = this.details.get(number);
    if (detail?.headSha !== merge.sha) throw new Error("GitHub answered HTTP 409");
    this.merges.push({ number, ...merge });
    this.close(number, true);
    return { sha: `merge-${number}` };
  }

  /** Labels by pull request number. */
  readonly labels = new Map<number, string[]>();
  async addLabels(number: number, labels: string[]): Promise<void> {
    this.labels.set(number, [...(this.labels.get(number) ?? []), ...labels]);
  }
}

/** A GitHubPort whose every call fails with one message, as when GitHub cannot be reached. For tests. */
export function unreachableGitHub(message: string): GitHubPort {
  const down = async (): Promise<never> => {
    throw new Error(message);
  };
  return {
    openPullRequests: down,
    pullRequest: down,
    pullRequestsForCommit: down,
    setStatus: down,
    viewer: down,
    fileAt: down,
    filesAt: down,
    checks: down,
    review: down,
    recentPullRequests: down,
    defaultBranch: down,
    branchHead: down,
    createBranch: down,
    putFile: down,
    openPullRequest: down,
    addLabels: down,
    pullRequestScan: down,
    merge: down,
  };
}

/** The finding keys a pull request names, from `Seam-Finding: <key>` lines in its description. */
export function findingTrailers(body: string): string[] {
  const keys: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    const match = /^Seam-Finding:\s*(\S+)\s*$/.exec(line);
    if (match?.[1] !== undefined) keys.push(match[1]);
  }
  return keys;
}

/** `owner/repo` from a GitHub remote URL, in https or ssh form. */
export function parseGitHubRemote(url: string): { owner: string; repo: string } | undefined {
  const match = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
  if (match?.[1] === undefined || match[2] === undefined) return undefined;
  return { owner: match[1], repo: match[2] };
}

export interface GitHubClientOptions {
  owner: string;
  repo: string;
  /** Optional. A public repo can be read without one. It is sent only to api.github.com. */
  token?: string;
  fetch?: typeof fetch;
}

const field = (item: unknown, key: string): unknown =>
  typeof item === "object" && item !== null && key in item
    ? (item as Record<string, unknown>)[key]
    : undefined;

function pull(item: unknown): PullRequest[] {
  const number = field(item, "number");
  const htmlUrl = field(item, "html_url");
  const body = field(item, "body");
  const title = field(item, "title");
  if (typeof number !== "number" || typeof htmlUrl !== "string") return [];
  return [
    {
      number,
      url: htmlUrl,
      body: typeof body === "string" ? body : "",
      ...(typeof title === "string" ? { title } : {}),
    },
  ];
}

function person(user: unknown): Person {
  const login = field(user, "login");
  // A deleted account has no user. It counts for nothing, like a bot.
  if (typeof login !== "string") return { login: "ghost", bot: true };
  const id = field(user, "id");
  return { login, bot: field(user, "type") !== "User", ...(typeof id === "number" ? { id } : {}) };
}

/**
 * A GitHubPort backed by GitHub's REST API. It reads the first 100 open pull requests, and
 * every page of a pull request's files and reviews.
 */
export function createGitHubClient(options: GitHubClientOptions): GitHubPort {
  const request = options.fetch ?? fetch;
  const base = `https://api.github.com/repos/${options.owner}/${options.repo}`;
  const headers = {
    accept: "application/vnd.github+json",
    ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
  };
  const get = async (path: string): Promise<unknown> => {
    const response = await request(`${base}${path}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
    return response.json();
  };
  /** Sends a JSON body. GitHub's own message is kept, since it says why a write was refused. */
  const send = async (method: "POST" | "PUT", path: string, body: unknown): Promise<unknown> => {
    const response = await request(`${base}${path}`, {
      method,
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const answer: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const message = field(answer, "message");
      throw new Error(
        `GitHub answered HTTP ${response.status}${typeof message === "string" ? `: ${message}` : ""}`,
      );
    }
    return answer;
  };
  /** Like `get`, but a 404 is an answer: the thing is not there. */
  const find = async (path: string): Promise<unknown> => {
    const response = await request(`${base}${path}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
    return response.json();
  };
  const contents = (path: string, ref: string) =>
    `/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`;
  const list = async (path: string, what: string): Promise<unknown[]> => {
    const value = await get(path);
    if (!Array.isArray(value)) throw new Error(`GitHub did not return a list of ${what}`);
    return value;
  };
  /** Every page. A short page is the last one. */
  /** Every page of a list. With `limit`, a list that reaches it is refused: it may be cut short. */
  const all = async (path: string, what: string, limit?: number): Promise<unknown[]> => {
    const items: unknown[] = [];
    for (let page = 1; ; page += 1) {
      const separator = path.includes("?") ? "&" : "?";
      const batch = await list(`${path}${separator}per_page=100&page=${page}`, what);
      items.push(...batch);
      if (limit !== undefined && items.length >= limit) {
        throw new Error(
          `GitHub lists at most ${limit} ${what}, and this list reaches that. It cannot be read in full.`,
        );
      }
      if (batch.length < 100) return items;
    }
  };

  return {
    async openPullRequests() {
      return (await list("/pulls?state=open&per_page=100", "pull requests")).flatMap(pull);
    },

    async recentPullRequests() {
      const path = "/pulls?state=all&sort=created&direction=desc";
      const items = await all(path, "pull requests");
      return items.map((item) => {
        const headSha = field(field(item, "head"), "sha");
        const headRef = field(field(item, "head"), "ref");
        const mergedAt = field(item, "merged_at");
        const state = field(item, "state");
        const body = field(item, "body");
        const [found] = pull(item);
        if (
          !found ||
          !Number.isSafeInteger(found.number) ||
          found.number < 1 ||
          !found.url ||
          typeof headSha !== "string" ||
          !headSha.trim() ||
          typeof headRef !== "string" ||
          !headRef.trim() ||
          (mergedAt !== null &&
            (typeof mergedAt !== "string" || !mergedAt.trim() || state !== "closed")) ||
          (state !== "open" && state !== "closed") ||
          (body !== null && typeof body !== "string")
        )
          throw new Error("Incomplete history: GitHub returned an unreadable pull request.");
        return {
          ...found,
          headRef,
          open: state === "open",
          merged: mergedAt !== null,
          headSha,
        };
      });
    },

    async pullRequestsForCommit(sha) {
      return (await list(`/commits/${sha}/pulls?per_page=100`, "pull requests")).flatMap(pull);
    },

    async pullRequest(number) {
      const pull = await get(`/pulls/${number}`);
      const headSha = field(field(pull, "head"), "sha");
      if (typeof headSha !== "string") throw new Error("GitHub did not return a pull request");
      const title = field(pull, "title");
      const body = field(pull, "body");
      const htmlUrl = field(pull, "html_url");
      const baseRef = field(field(pull, "base"), "ref");
      // GitHub lists at most 3,000 files. Past that, a change under .seam/ could go unseen.
      const files = await all(`/pulls/${number}/files`, "files", 3000);
      const reviews = await all(`/pulls/${number}/reviews`, "reviews");
      return {
        number,
        author: person(field(pull, "user")),
        headSha,
        ...(typeof title === "string" ? { title } : {}),
        ...(typeof body === "string" ? { body } : {}),
        ...(typeof htmlUrl === "string" ? { url: htmlUrl } : {}),
        ...(typeof baseRef === "string" ? { baseRef } : {}),
        open: field(pull, "state") === "open",
        ...(typeof field(pull, "merged") === "boolean"
          ? { merged: field(pull, "merged") === true }
          : {}),
        changedFiles: files.flatMap((file) =>
          [field(file, "filename"), field(file, "previous_filename")].filter(
            (name): name is string => typeof name === "string",
          ),
        ),
        reviews: reviews.map((review): Review => {
          const state = field(review, "state");
          const commitId = field(review, "commit_id");
          const reviewId = field(review, "id");
          const reason = field(review, "body");
          const submittedAt = field(review, "submitted_at");
          return {
            ...person(field(review, "user")),
            ...(typeof reviewId === "number" ? { reviewId } : {}),
            ...(typeof reason === "string" ? { body: reason } : {}),
            state: typeof state === "string" ? state : "",
            commitId: typeof commitId === "string" ? commitId : null,
            ...(typeof submittedAt === "string" ? { submittedAt } : {}),
          };
        }),
      };
    },

    async setStatus(sha, status) {
      const response = await request(`${base}/statuses/${sha}`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ ...status, description: status.description.slice(0, 140) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
    },
    async viewer() {
      const response = await request("https://api.github.com/user", {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
      const user: unknown = await response.json();
      if (typeof field(user, "login") !== "string") throw new Error("GitHub did not return a user");
      return person(user);
    },
    async fileAt(path, ref) {
      const file = await find(contents(path, ref));
      const content = field(file, "content");
      const sha = field(file, "sha");
      if (file === undefined || Array.isArray(file)) return undefined;
      if (
        field(file, "encoding") !== "base64" ||
        typeof content !== "string" ||
        typeof sha !== "string"
      ) {
        throw new Error(`GitHub did not return the contents of ${path}`);
      }
      return { text: Buffer.from(content, "base64").toString("utf8"), sha };
    },
    async filesAt(dir, ref) {
      const entries = await find(contents(dir, ref));
      if (!Array.isArray(entries)) return [];
      return entries.flatMap((entry: unknown) => {
        const path = field(entry, "path");
        return field(entry, "type") === "file" && typeof path === "string" ? [path] : [];
      });
    },
    async checks(sha) {
      const found: Check[] = [];
      const runs = field(await get(`/commits/${sha}/check-runs?per_page=100`), "check_runs");
      for (const run of Array.isArray(runs) ? (runs as unknown[]) : []) {
        const name = field(run, "name");
        const url = field(run, "html_url");
        const conclusion = field(run, "conclusion");
        if (typeof name !== "string") continue;
        found.push({
          name,
          state:
            field(run, "status") !== "completed"
              ? "pending"
              : conclusion === "success"
                ? "success"
                : conclusion === "neutral" || conclusion === "skipped"
                  ? "neutral"
                  : "failure",
          ...(typeof url === "string" ? { url } : {}),
        });
      }
      const statuses = field(await get(`/commits/${sha}/status?per_page=100`), "statuses");
      for (const status of Array.isArray(statuses) ? (statuses as unknown[]) : []) {
        const name = field(status, "context");
        const state = field(status, "state");
        const url = field(status, "target_url");
        if (typeof name !== "string") continue;
        found.push({
          name,
          state: state === "success" ? "success" : state === "pending" ? "pending" : "failure",
          ...(typeof url === "string" ? { url } : {}),
        });
      }
      return found.sort((a, b) => a.name.localeCompare(b.name));
    },
    async review(number, review) {
      await send("POST", `/pulls/${number}/reviews`, {
        commit_id: review.commitId,
        event: review.event,
        ...(review.body === undefined ? {} : { body: review.body }),
      });
    },
    async defaultBranch() {
      const response = await request(base, { headers, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
      const branch = field(await response.json(), "default_branch");
      if (typeof branch !== "string") throw new Error("GitHub did not return a default branch");
      return branch;
    },
    async branchHead(branch) {
      const sha = field(field(await get(`/git/ref/heads/${branch}`), "object"), "sha");
      if (typeof sha !== "string") throw new Error(`GitHub did not return branch ${branch}`);
      return sha;
    },
    async createBranch(name, sha) {
      await send("POST", "/git/refs", { ref: `refs/heads/${name}`, sha });
    },
    async putFile(file) {
      await send("PUT", `/contents/${file.path.split("/").map(encodeURIComponent).join("/")}`, {
        message: file.message,
        content: Buffer.from(file.text, "utf8").toString("base64"),
        sha: file.sha,
        branch: file.branch,
      });
    },
    async openPullRequest(input) {
      const response = await send("POST", "/pulls", input);
      const [created] = pull(response);
      if (created === undefined) throw new Error("GitHub did not return the pull request");
      const headSha = field(field(response, "head"), "sha");
      if (typeof headSha === "string")
        created.receipt = { author: person(field(response, "user")), headSha };
      return created;
    },
    async addLabels(number, labels) {
      await send("POST", `/issues/${number}/labels`, { labels });
    },
    async pullRequestScan(sha) {
      const runs = field(
        await get(`/actions/runs?head_sha=${sha}&event=pull_request&per_page=100`),
        "workflow_runs",
      );
      // Newest first. A run of another workflow, or for another commit, is never used.
      const run = (Array.isArray(runs) ? (runs as unknown[]) : []).find(
        (item) =>
          field(item, "path") === SCAN_WORKFLOW &&
          field(item, "head_sha") === sha &&
          field(item, "status") === "completed",
      );
      const runId = field(run, "id");
      if (typeof runId !== "number") return undefined;
      const artifacts = field(
        await get(`/actions/runs/${runId}/artifacts?per_page=100`),
        "artifacts",
      );
      const artifact = (Array.isArray(artifacts) ? (artifacts as unknown[]) : []).find(
        (item) => field(item, "name") === SCAN_ARTIFACT && field(item, "expired") === false,
      );
      const artifactId = field(artifact, "id");
      if (typeof artifactId !== "number") return undefined;
      // GitHub answers with a redirect to a short-lived link, which fetch follows.
      const response = await request(`${base}/actions/artifacts/${artifactId}/zip`, {
        headers,
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_ARTIFACT_BYTES) throw new Error("the scan artifact is too large");
      // The bundle is the one JSON file at the top. Screenshots sit in a folder beside it.
      const bundles = zipEntries(bytes).filter(
        (entry) => entry.name.endsWith(".json") && !entry.name.includes("/"),
      );
      const [bundle] = bundles;
      if (bundle === undefined || bundles.length !== 1) return undefined;
      return JSON.parse(bundle.read().toString("utf8")) as unknown;
    },
    async merge(number, merge) {
      const merged = await send("PUT", `/pulls/${number}/merge`, {
        sha: merge.sha,
        merge_method: "merge",
        commit_title: merge.title,
        commit_message: merge.message,
      });
      const sha = field(merged, "sha");
      if (field(merged, "merged") !== true || typeof sha !== "string") {
        throw new Error("GitHub did not merge the pull request");
      }
      return { sha };
    },
  };
}
