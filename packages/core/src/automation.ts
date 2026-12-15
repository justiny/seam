// Only live GitHub responses and signed policy can allow a write. Historical
// evidence can stop one when a read is incomplete, never supply permission.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readDecisions } from "./decisions.ts";
import {
  createGitHubClient,
  findingTrailers,
  type GitHubPort,
  type PastPullRequest,
} from "./github.ts";

/** One credential boundary for the CLI and MCP. No fallback to a human login. */
export function automationClient(
  repo: { owner: string; repo: string } | undefined,
  env: NodeJS.ProcessEnv,
  request: typeof fetch = fetch,
): GitHubPort | undefined {
  const token = env.SEAM_BOT_TOKEN?.trim();
  if (!repo || !token) return undefined;
  const client = createGitHubClient({ ...repo, token, fetch: request });
  const expected = env.SEAM_AUTOMATION_ID?.trim();
  return {
    ...client,
    async viewer() {
      const actor = await client.viewer();
      if (
        !actor.login.trim() ||
        actor.login === "ghost" ||
        !Number.isSafeInteger(actor.id) ||
        !actor.id ||
        actor.id < 1 ||
        (expected && String(actor.id) !== expected)
      )
        throw new Error(
          "Automation paused. GitHub could not verify the configured automation identity.",
        );
      return actor;
    },
  };
}

export function incomplete(reason: string): never {
  throw new Error(
    `Automation paused. Incomplete history: ${reason}. Restore the missing evidence or request human review.`,
  );
}

// Recognize only explicit merge records, never gaps in GitHub's issue numbering.
function mergedPulls(root: string): { number: number; implementation: boolean }[] {
  if (!existsSync(join(root, ".git"))) return [];
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let log: string;
  let shallow: string;
  try {
    shallow = git("rev-parse", "--is-shallow-repository").trim();
    log = git("log", "--first-parent", "--merges", "--format=%s");
  } catch {
    return incomplete("the Git merge history could not be read");
  }
  if (shallow !== "false") incomplete("a full Git checkout is required");
  return log.split("\n").flatMap((line) => {
    const match =
      /^Merge pull request #(\d+) (?:from [^/]+\/seam\/(draft|implement)-|under rule )/.exec(line);
    return match ? [{ number: Number(match[1]), implementation: match[2] === "implement" }] : [];
  });
}

export function isImplementation(pull: PastPullRequest) {
  return pull.headRef.startsWith("seam/implement-");
}

function markers(body: string) {
  return body
    .split(/\r?\n/)
    .filter((line) => /^Seam-(Finding|Attempt|Since):/.test(line))
    .map((line) => line.trim())
    .sort()
    .join("\n");
}

export async function automationHistory(
  github: GitHubPort,
  root: string,
): Promise<PastPullRequest[]> {
  const saved = readDecisions(root);
  if (saved.unreadable) incomplete("a saved decision record is unreadable");
  const merged = mergedPulls(root);
  const pulls = await github.recentPullRequests();
  const live = new Map(pulls.map((p) => [p.number, p]));
  if (live.size !== pulls.length) incomplete("GitHub returned duplicate pull requests");
  for (const { number, implementation } of merged) {
    const pull = live.get(number);
    if (!pull?.merged) incomplete(`Git records a merge for #${number} that GitHub cannot confirm`);
    if (implementation && !isImplementation(pull))
      incomplete(`Git records an implementation branch for #${number} that GitHub cannot confirm`);
  }
  for (const { evidence: e } of saved.records) {
    if (e.kind === "delegation") continue;
    const pull = live.get(e.number);
    if (!pull || (e.url && pull.url !== e.url))
      incomplete(`saved pull request #${e.number} is missing or changed repositories`);
    if (e.kind === "pull" && e.status === "merged" && !pull.merged)
      incomplete(`the recorded merge of #${e.number} is no longer visible`);
    if (e.kind !== "pull" || e.description === null) continue;
    // An observed human PR may quote examples. Only compare machine metadata
    // when the branch or a saved automation record identifies a Seam change.
    const automated =
      e.source === "publication" ||
      (e.author.kind === "automation" &&
        findingTrailers(e.description).length > 0 &&
        /^Seam-Attempt: +[1-9]\d*$/m.test(e.description));
    if (automated && /^Seam-Attempt:/m.test(e.description) && !isImplementation(pull))
      incomplete(`the recorded implementation branch on #${e.number} changed`);
    if (
      (automated || isImplementation(pull) || pull.headRef.startsWith("seam/draft-")) &&
      markers(e.description) !== markers(pull.body)
    )
      incomplete(`the finding or attempt metadata on #${e.number} changed`);
  }
  for (const pull of pulls) {
    if (!isImplementation(pull)) continue;
    const lines = markers(pull.body).split("\n");
    if (
      lines.length !== 3 ||
      findingTrailers(pull.body).length !== 1 ||
      !lines.some((line) => /^Seam-Attempt: +[1-9]\d*$/.test(line)) ||
      !lines.some((line) => /^Seam-Since: +\d{8}T\d{9}Z-[a-z0-9-]+-[0-9a-f]{7}$/.test(line))
    )
      incomplete(`invalid attempt metadata on #${pull.number}`);
  }
  return pulls;
}
