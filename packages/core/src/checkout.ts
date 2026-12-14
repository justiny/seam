// The GitHub repo a checkout belongs to, and the person's token for it. The CLI and the MCP
// server both start here.

import { execFileSync } from "node:child_process";
import { parseGitHubRemote } from "./github.ts";

/** `owner/repo` from the checkout's origin remote, or undefined when it is not on GitHub. */
export function checkoutRepo(cwd: string): { owner: string; repo: string } | undefined {
  try {
    const remote = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return parseGitHubRemote(remote);
  } catch {
    return undefined;
  }
}

/** The person's token: `GITHUB_TOKEN`, or what `gh` is signed in with. */
export function personToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.GITHUB_TOKEN !== undefined && env.GITHUB_TOKEN !== "") return env.GITHUB_TOKEN;
  try {
    const token = execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return token === "" ? undefined : token;
  } catch {
    return undefined;
  }
}
