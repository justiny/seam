// seam.db: a local SQLite cache over the scan bundles. It is never committed and never the
// source of truth. Deleting it and rebuilding from the bundles gives the same answers.

import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Bundle, loadBundle } from "./bundle.ts";
import { type FindingRecord, summariseFindings } from "./findings.ts";
import type { ValidationError } from "./validation.ts";

export const DB_FILE = "seam.db";
export const BUNDLES_DIR = "seam-bundles";

const BUNDLE_FILE = /^[0-9]{8}T[0-9]{9}Z-[a-z0-9-]+-[0-9a-f]{7}\.json$/;

const SCHEMA = `
CREATE TABLE bundles (
  run TEXT PRIMARY KEY,
  runner TEXT NOT NULL,
  scanner TEXT NOT NULL,
  target TEXT NOT NULL,
  build TEXT NOT NULL,
  checked TEXT NOT NULL,
  not_checked TEXT NOT NULL,
  path TEXT NOT NULL
) STRICT;
CREATE TABLE observations (
  run TEXT NOT NULL REFERENCES bundles(run),
  build TEXT NOT NULL,
  contract TEXT NOT NULL,
  contract_revision INTEGER NOT NULL,
  requirement TEXT NOT NULL,
  scenario TEXT NOT NULL,
  check_name TEXT NOT NULL,
  expected TEXT NOT NULL,
  observed TEXT NOT NULL,
  outcome TEXT NOT NULL,
  evidence TEXT
) STRICT;
CREATE TABLE findings (
  key TEXT PRIMARY KEY,
  contract TEXT NOT NULL,
  requirement TEXT NOT NULL,
  scenario TEXT NOT NULL,
  check_name TEXT NOT NULL,
  first_failed_run TEXT NOT NULL,
  failed_run TEXT NOT NULL,
  failed_build TEXT NOT NULL,
  failed_contract_revision INTEGER NOT NULL,
  expected TEXT NOT NULL,
  observed TEXT NOT NULL,
  evidence TEXT,
  latest_run TEXT NOT NULL,
  latest_build TEXT NOT NULL,
  latest_outcome TEXT NOT NULL
) STRICT;
`;

export type RebuildResult =
  | { ok: true; bundles: number; observations: number; findings: number }
  | { ok: false; errors: ValidationError[] };

/** Every bundle file under a directory, at any depth, sorted by path. */
function bundleFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => BUNDLE_FILE.test(basename(name)))
    .sort()
    .map((name) => join(dir, name));
}

/**
 * Throws the old index away and builds a new one from the bundle files. A bundle that does not
 * validate, or a run id that appears twice, stops the rebuild: the index must be trustworthy.
 */
export function rebuildIndex(dbPath: string, bundlesDir: string): RebuildResult {
  if (!existsSync(bundlesDir)) {
    return {
      ok: false,
      errors: [{ code: "index/no-bundles", pointer: "", message: `${bundlesDir} does not exist` }],
    };
  }

  const bundles: { bundle: Bundle; path: string }[] = [];
  const errors: ValidationError[] = [];
  const seen = new Map<string, string>();
  for (const path of bundleFiles(bundlesDir)) {
    const loaded = loadBundle(path);
    if (!loaded.ok) {
      errors.push(...loaded.errors.map((e) => ({ ...e, message: `${path}: ${e.message}` })));
      continue;
    }
    const first = seen.get(loaded.bundle.run);
    if (first !== undefined) {
      errors.push({
        code: "index/duplicate-run",
        pointer: "/run",
        message: `${path}: run ${loaded.bundle.run} is also in ${first}`,
      });
      continue;
    }
    seen.set(loaded.bundle.run, path);
    bundles.push({ bundle: loaded.bundle, path });
  }
  if (errors.length > 0) return { ok: false, errors };

  rmSync(dbPath, { force: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(SCHEMA);
    db.exec("BEGIN");
    const insertBundle = db.prepare("INSERT INTO bundles VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    const insertObservation = db.prepare(
      "INSERT INTO observations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    let observations = 0;
    for (const { bundle, path } of bundles) {
      insertBundle.run(
        bundle.run,
        bundle.runner,
        bundle.scanner,
        bundle.inputs.target,
        bundle.inputs.build,
        JSON.stringify(bundle.coverage.checked),
        JSON.stringify(bundle.coverage.notChecked),
        path,
      );
      const revisions = new Map(bundle.inputs.contracts.map((c) => [c.id, c.revision]));
      for (const o of bundle.observations) {
        // INV-5: each row names its requirement, scenario, check, build and contract revision.
        insertObservation.run(
          bundle.run,
          bundle.inputs.build,
          o.contract,
          revisions.get(o.contract) ?? 0,
          o.requirement,
          o.scenario,
          o.check,
          o.expected,
          o.observed,
          o.outcome,
          o.evidence ?? null,
        );
        observations += 1;
      }
    }

    const records = summariseFindings(bundles.map((entry) => entry.bundle));
    const insertFinding = db.prepare(
      "INSERT INTO findings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const r of records) {
      insertFinding.run(
        r.key,
        r.contract,
        r.requirement,
        r.scenario,
        r.check,
        r.firstFailedRun,
        r.failed.run,
        r.failed.build,
        r.failed.contractRevision,
        r.failed.expected,
        r.failed.observed,
        r.failed.evidence ?? null,
        r.latest.run,
        r.latest.build,
        r.latest.outcome,
      );
    }
    db.exec("COMMIT");
    return { ok: true, bundles: bundles.length, observations, findings: records.length };
  } finally {
    db.close();
  }
}

/** What the index knows about the most recent scan. */
export interface LatestScan {
  run: string;
  build: string;
  checked: string[];
  notChecked: { scenario: string; reason: string }[];
}

/** The file the newest indexed bundle was read from, if there is one. */
export function latestBundlePath(dbPath: string): string | undefined {
  if (!existsSync(dbPath)) return undefined;
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return undefined;
  }
  try {
    const row = db.prepare("SELECT path FROM bundles ORDER BY run DESC LIMIT 1").get();
    return row === undefined ? undefined : text(row, "path");
  } catch {
    return undefined;
  } finally {
    db.close();
  }
}

/** The file one indexed run's bundle was read from, if that run is indexed. */
export function bundlePath(dbPath: string, run: string): string | undefined {
  if (!existsSync(dbPath)) return undefined;
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return undefined;
  }
  try {
    const row = db.prepare("SELECT path FROM bundles WHERE run = ?").get(run);
    return row === undefined ? undefined : text(row, "path");
  } catch {
    return undefined;
  } finally {
    db.close();
  }
}

/** One indexed scan, for a history view. */
export interface ScanSummary {
  run: string;
  runner: string;
  build: string;
  checked: number;
  notChecked: number;
  failed: number;
}

/** Every indexed scan, newest first. An index that is missing or unreadable has none. */
export function readScans(dbPath: string): ScanSummary[] {
  if (!existsSync(dbPath)) return [];
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return [];
  }
  try {
    const rows = db
      .prepare(
        `SELECT b.run, b.runner, b.build, b.checked, b.not_checked,
           (SELECT COUNT(*) FROM observations o WHERE o.run = b.run AND o.outcome = 'fail') AS failed
         FROM bundles b ORDER BY b.run DESC`,
      )
      .all();
    return rows.map((row) => ({
      run: text(row, "run"),
      runner: text(row, "runner"),
      build: text(row, "build"),
      checked: stringList(text(row, "checked")).length,
      notChecked: notCheckedList(text(row, "not_checked")).length,
      failed: integer(row, "failed"),
    }));
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export interface IndexSnapshot {
  bundles: number;
  latestScan: LatestScan | undefined;
  records: FindingRecord[];
}

export type IndexResult =
  { ok: true; index: IndexSnapshot } | { ok: false; errors: ValidationError[] };

type Row = Record<string, unknown>;

function text(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`index column ${column} is not text`);
  return value;
}

function integer(row: Row, column: string): number {
  const value = row[column];
  if (typeof value !== "number") throw new Error(`index column ${column} is not a number`);
  return value;
}

function outcome(row: Row, column: string): "pass" | "fail" {
  const value = text(row, column);
  if (value !== "pass" && value !== "fail") throw new Error(`index column ${column} is ${value}`);
  return value;
}

function stringList(json: string): string[] {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

function notCheckedList(json: string): LatestScan["notChecked"] {
  const value: unknown = JSON.parse(json);
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const scenario = "scenario" in item ? item.scenario : undefined;
    const reason = "reason" in item ? item.reason : undefined;
    return typeof scenario === "string" && typeof reason === "string" ? [{ scenario, reason }] : [];
  });
}

/** Reads the index. It fails when there is no index yet, or the file is not one. */
export function readIndex(dbPath: string): IndexResult {
  const fail = (code: string, message: string): IndexResult => ({
    ok: false,
    errors: [{ code, pointer: "", message }],
  });
  if (!existsSync(dbPath)) {
    return fail("index/missing", `${dbPath} does not exist; run "seam index rebuild"`);
  }

  let db: DatabaseSync;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch (error) {
    return fail("index/unreadable", error instanceof Error ? error.message : "unknown error");
  }
  try {
    const count = db.prepare("SELECT COUNT(*) AS n FROM bundles").get();
    const last = db.prepare("SELECT * FROM bundles ORDER BY run DESC LIMIT 1").get();
    const rows = db.prepare("SELECT * FROM findings ORDER BY key").all();
    const records = rows.map((row): FindingRecord => {
      const evidence = row.evidence;
      return {
        key: text(row, "key"),
        contract: text(row, "contract"),
        requirement: text(row, "requirement"),
        scenario: text(row, "scenario"),
        check: text(row, "check_name"),
        firstFailedRun: text(row, "first_failed_run"),
        failed: {
          run: text(row, "failed_run"),
          build: text(row, "failed_build"),
          contractRevision: integer(row, "failed_contract_revision"),
          expected: text(row, "expected"),
          observed: text(row, "observed"),
          ...(typeof evidence === "string" ? { evidence } : {}),
        },
        latest: {
          run: text(row, "latest_run"),
          build: text(row, "latest_build"),
          outcome: outcome(row, "latest_outcome"),
        },
      };
    });
    return {
      ok: true,
      index: {
        bundles: count === undefined ? 0 : integer(count, "n"),
        latestScan:
          last === undefined
            ? undefined
            : {
                run: text(last, "run"),
                build: text(last, "build"),
                checked: stringList(text(last, "checked")),
                notChecked: notCheckedList(text(last, "not_checked")),
              },
        records,
      },
    };
  } catch (error) {
    return fail("index/unreadable", error instanceof Error ? error.message : "unknown error");
  } finally {
    db.close();
  }
}
