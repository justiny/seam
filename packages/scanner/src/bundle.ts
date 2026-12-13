// Writes scan bundles. A bundle is written once: a path that exists is never overwritten.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Bundle, type ValidationError, validateBundle } from "@seam/core";
import type { Artifact } from "./rendered.ts";

export type WriteResult = { ok: true; path: string } | { ok: false; errors: ValidationError[] };

/**
 * Writes a bundle to `<dir>/<run>.json` and its evidence files to `<dir>/<run>/`. It refuses a bundle that does not match the schema,
 * and it refuses to replace a file that is already there.
 */
export function writeBundle(
  dir: string,
  bundle: Bundle,
  artifacts: readonly Artifact[] = [],
): WriteResult {
  const valid = validateBundle(bundle);
  if (!valid.ok) return valid;

  const path = join(dir, `${bundle.run}.json`);
  mkdirSync(dir, { recursive: true });
  try {
    // "wx" fails if the path exists, in one step, so two writers cannot both succeed.
    writeFileSync(path, `${JSON.stringify(bundle, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    const exists = error instanceof Error && "code" in error && error.code === "EEXIST";
    return {
      ok: false,
      errors: [
        {
          code: exists ? "bundle/exists" : "bundle/unwritable",
          pointer: "",
          message: exists
            ? `${path} already exists; a bundle is never overwritten`
            : error instanceof Error
              ? error.message
              : "unknown error",
        },
      ],
    };
  }
  // The bundle file was just created, so this run owns the folder beside it.
  if (artifacts.length > 0) {
    const folder = join(dir, bundle.run);
    mkdirSync(folder, { recursive: true });
    for (const artifact of artifacts) {
      writeFileSync(join(folder, artifact.name), artifact.data, { flag: "wx" });
    }
  }
  return { ok: true, path };
}
