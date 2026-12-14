import type { Person, Review } from "./signatures.ts";

// Every GitHub read goes through GitHubPort. Core never talks to GitHub any other way,
// so tests use a fake and the rest of core stays pure.

export interface PullRequest {
  number: number;
  url: string;
  /** The description text. Trailers are read from it. */
  body: string;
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
  pullRequest(number: number): Promise<PullRequestDetail>;
  /** The pull requests a commit belongs to. */
  pullRequestsForCommit(sha: string): Promise<PullRequest[]>;
  /** The one write Seam makes to GitHub: a status on a commit. */
  setStatus(sha: string, status: CommitStatus): Promise<void>;
}

/** A GitHubPort that answers from a list. For tests. */
export class FakeGitHub implements GitHubPort {
  readonly #open: PullRequest[];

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
  if (typeof number !== "number" || typeof htmlUrl !== "string") return [];
  return [{ number, url: htmlUrl, body: typeof body === "string" ? body : "" }];
}

function person(user: unknown): Person {
  const login = field(user, "login");
  // A deleted account has no user. It counts for nothing, like a bot.
  if (typeof login !== "string") return { login: "ghost", bot: true };
  return { login, bot: field(user, "type") !== "User" };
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
  const list = async (path: string, what: string): Promise<unknown[]> => {
    const value = await get(path);
    if (!Array.isArray(value)) throw new Error(`GitHub did not return a list of ${what}`);
    return value;
  };
  /** Every page. A short page is the last one. */
  const all = async (path: string, what: string): Promise<unknown[]> => {
    const items: unknown[] = [];
    for (let page = 1; ; page += 1) {
      const batch = await list(`${path}?per_page=100&page=${page}`, what);
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  };

  return {
    async openPullRequests() {
      return (await list("/pulls?state=open&per_page=100", "pull requests")).flatMap(pull);
    },

    async pullRequestsForCommit(sha) {
      return (await list(`/commits/${sha}/pulls?per_page=100`, "pull requests")).flatMap(pull);
    },

    async pullRequest(number) {
      const pull = await get(`/pulls/${number}`);
      const headSha = field(field(pull, "head"), "sha");
      if (typeof headSha !== "string") throw new Error("GitHub did not return a pull request");
      const files = await all(`/pulls/${number}/files`, "files");
      const reviews = await all(`/pulls/${number}/reviews`, "reviews");
      return {
        number,
        author: person(field(pull, "user")),
        headSha,
        changedFiles: files.flatMap((file) =>
          [field(file, "filename"), field(file, "previous_filename")].filter(
            (name): name is string => typeof name === "string",
          ),
        ),
        reviews: reviews.map((review): Review => {
          const state = field(review, "state");
          const commitId = field(review, "commit_id");
          const submittedAt = field(review, "submitted_at");
          return {
            ...person(field(review, "user")),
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
  };
}
