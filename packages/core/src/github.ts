// Every GitHub read goes through GitHubPort. Core never talks to GitHub any other way,
// so tests use a fake and the rest of core stays pure.

export interface PullRequest {
  number: number;
  url: string;
  /** The description text. Trailers are read from it. */
  body: string;
}

export interface GitHubPort {
  /** Pull requests that are open right now. */
  openPullRequests(): Promise<PullRequest[]>;
}

/** A GitHubPort that answers from a list. For tests. */
export class FakeGitHub implements GitHubPort {
  readonly #open: PullRequest[];

  constructor(open: PullRequest[] = []) {
    this.#open = open;
  }

  async openPullRequests(): Promise<PullRequest[]> {
    return this.#open;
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

/** A GitHubPort backed by GitHub's REST API. It reads the first 100 open pull requests. */
export function createGitHubClient(options: GitHubClientOptions): GitHubPort {
  const request = options.fetch ?? fetch;
  return {
    async openPullRequests() {
      const url = `https://api.github.com/repos/${options.owner}/${options.repo}/pulls?state=open&per_page=100`;
      const response = await request(url, {
        headers: {
          accept: "application/vnd.github+json",
          ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
      const list: unknown = await response.json();
      if (!Array.isArray(list)) throw new Error("GitHub did not return a list of pull requests");
      return list.flatMap((item: unknown): PullRequest[] => {
        if (typeof item !== "object" || item === null) return [];
        const number = "number" in item ? item.number : undefined;
        const htmlUrl = "html_url" in item ? item.html_url : undefined;
        const body = "body" in item ? item.body : undefined;
        if (typeof number !== "number" || typeof htmlUrl !== "string") return [];
        return [{ number, url: htmlUrl, body: typeof body === "string" ? body : "" }];
      });
    },
  };
}
