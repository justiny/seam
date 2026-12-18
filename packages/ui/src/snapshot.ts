// Saves what the real server answers, so the real screens can be hosted with no server.
//
// A hosted copy is a frozen, read-only picture of one project on one day. This starts the
// local server on that project, asks it everything the screens ask, and writes each answer to
// a file. Nothing is invented. Two things are left out so a public copy stays honest: the
// server is given no GitHub, so nobody is signed in, and proposals saved on this machine are
// dropped.
//
//   node packages/ui/src/snapshot.ts   the Carbon workspace under .targets/

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { startServer } from "@seam/server";

export interface SnapshotOptions {
  /** The project: a folder holding `.seam/` and `seam.db`. */
  root: string;
  /** Where the answers are written. It is emptied first. */
  out: string;
  /** The name the screens show for the project. */
  name: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** A value inside an answer, or undefined when the path is not there. */
function at(value: unknown, ...path: string[]): unknown {
  let node = value;
  for (const key of path) node = isRecord(node) ? node[key] : undefined;
  return node;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Writes one project's answers under `out`. Returns the paths written, relative to it. */
export async function snapshot(options: SnapshotOptions): Promise<string[]> {
  const { root, out, name } = options;
  rmSync(out, { recursive: true, force: true });
  const written: string[] = [];
  const write = (path: string, body: string | Uint8Array) => {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), body);
    written.push(path);
  };

  const before = process.env.SEAM_PROJECT_NAME;
  process.env.SEAM_PROJECT_NAME = name;
  // No GitHub is given, so no answer says who is reading or that they may sign.
  const { server, url } = await startServer({ root, port: 0 });
  try {
    /** Asks the server and saves its answer, refusals included: the screens show the reason. */
    const save = async (path: string, change?: (body: unknown) => void): Promise<unknown> => {
      const response = await fetch(`${url}${path}`);
      const body: unknown = await response.json();
      if (response.status >= 500) {
        throw new Error(
          `${path} answered ${response.status}: ${JSON.stringify(at(body, "error"))}`,
        );
      }
      change?.(body);
      write(`${path.slice(1)}.json`, `${JSON.stringify(body)}\n`);
      await screenshots(body);
      return body;
    };

    /**
     * Saves the screenshots an answer points at. A screen builds a screenshot's address from
     * a run and a file name, so every pair of the two in one answer is tried. One that is not
     * on this machine is left out, and the screen says so.
     */
    const tried = new Set<string>();
    const screenshots = async (body: unknown): Promise<void> => {
      const runs = new Set<string>();
      const names = new Set<string>();
      const walk = (value: unknown): void => {
        if (typeof value === "string") {
          if (/^\d{8}T\d{9}Z-[a-z0-9-]+$/.test(value)) runs.add(value);
          else if (/^[\w.-]+\.png$/.test(value)) names.add(value);
        } else if (Array.isArray(value)) value.forEach(walk);
        else if (isRecord(value)) Object.values(value).forEach(walk);
      };
      walk(body);
      for (const run of runs) {
        for (const name of names) {
          const path = `/evidence/${encodeURIComponent(run)}/${encodeURIComponent(name)}`;
          if (tried.has(path)) continue;
          tried.add(path);
          const response = await fetch(`${url}${path}`);
          if (response.ok) write(path.slice(1), new Uint8Array(await response.arrayBuffer()));
        }
      }
    };

    for (const path of ["/api/coverage", "/api/bundles/latest"]) await save(path);
    // Proposals are drafts saved on one machine. They are not part of a published copy.
    await save("/api/proposals", (body) => {
      if (isRecord(body) && Array.isArray(body.data)) body.data = [];
    });

    const contracts = await save("/api/contracts");
    for (const contract of list(at(contracts, "data"))) {
      const id = at(contract, "id");
      if (typeof id === "string") await save(`/api/lenses/${encodeURIComponent(id)}`);
    }

    await save("/api/findings");

    // Every pull request a screen can link to: the open ones, and the ones History names.
    const numbers = new Set<number>();
    const pulls = await save("/api/pulls");
    const ledger = await save("/api/ledger");
    for (const pull of list(at(pulls, "data", "pulls"))) {
      const number = at(pull, "number");
      if (typeof number === "number") numbers.add(number);
    }
    for (const entry of list(at(ledger, "data", "entries"))) {
      const number = at(entry, "pullRequest", "number");
      if (typeof number === "number") numbers.add(number);
    }
    for (const number of [...numbers].sort((a, b) => a - b)) await save(`/api/pulls/${number}`);
  } finally {
    if (before === undefined) delete process.env.SEAM_PROJECT_NAME;
    else process.env.SEAM_PROJECT_NAME = before;
    await new Promise<void>((done) => server.close(() => done()));
  }
  return written;
}

/** The projects a hosted copy holds, and where each one's saved answers are kept. */
export const SNAPSHOTS = resolve(import.meta.dirname, "../snapshots");

if (import.meta.main) {
  const repo = resolve(import.meta.dirname, "../../..");
  const written = await snapshot({
    root: resolve(repo, ".targets/carbon-workspace"),
    out: join(SNAPSHOTS, "carbon"),
    name: "IBM Carbon library",
  });
  console.log(`Saved ${written.length} files for the Carbon library.`);
}
