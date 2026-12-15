// The file handling around a coding agent's run: a copy of one commit for it to edit, and
// afterwards a list of every file that differs. The agent never works in the real checkout.

import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The files of one commit, extracted into a new folder. No `.git`, no installed packages, no
 * scan data and no uncommitted work: only what the commit holds.
 */
export function copyOfCommit(root: string, commit: string): string {
  const dir = mkdtempSync(join(tmpdir(), "seam-copy-"));
  const archive = execFileSync("git", ["archive", "--format=tar", commit], {
    cwd: root,
    maxBuffer: 256 * 1024 * 1024,
  });
  execFileSync("tar", ["-x", "-C", dir], { input: archive });
  return dir;
}

/** Every path under a folder, with whether it is an ordinary file. Links are not followed. */
function walk(dir: string, prefix = ""): Map<string, boolean> {
  const found = new Map<string, boolean>();
  for (const name of readdirSync(dir).sort()) {
    const path = prefix === "" ? name : `${prefix}/${name}`;
    const stat = lstatSync(join(dir, name));
    if (stat.isDirectory()) {
      for (const [inner, file] of walk(join(dir, name), path)) found.set(inner, file);
    } else {
      found.set(path, stat.isFile());
    }
  }
  return found;
}

/**
 * What differs between an untouched copy and the one the agent worked in. A path that is no
 * longer an ordinary file counts as removed: a link is never read, since it could point
 * anywhere on the machine.
 */
export function collectChanges(
  before: string,
  after: string,
): { files: { path: string; text: string }[]; removed: string[] } {
  const was = walk(before);
  const now = walk(after);
  const files: { path: string; text: string }[] = [];
  const removed: string[] = [];
  for (const [path, ordinary] of now) {
    if (!ordinary) {
      removed.push(path);
      continue;
    }
    const text = readFileSync(join(after, path));
    if (was.get(path) === true && readFileSync(join(before, path)).equals(text)) continue;
    files.push({ path, text: text.toString("utf8") });
  }
  for (const path of was.keys()) if (!now.has(path)) removed.push(path);
  return { files, removed: removed.sort() };
}
