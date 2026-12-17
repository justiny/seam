import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { writeBundle } from "@seam/scanner";
import { build } from "esbuild";
import { copyDemoFonts } from "../../packages/ui/src/build-demo.ts";
import { cleanCommit, collect } from "./evidence.ts";

const dir = import.meta.dirname;
const root = resolve(dir, "../..");
export async function buildReview(
  out: string,
  result: Awaited<ReturnType<typeof collect>>,
  hosted = false,
) {
  const { bundle, artifacts, contract, scenarios, counts, markdown, complete } = result;
  const written = writeBundle(out, bundle, artifacts);
  if (!written.ok) throw new Error(JSON.stringify(written.errors));
  writeFileSync(join(out, "brief.md"), markdown);
  const ui = join(root, "packages/ui/public");
  copyDemoFonts(out);
  copyFileSync(join(ui, "tokens.css"), join(out, "tokens.css"));
  copyFileSync(join(ui, "favicon.svg"), join(out, "favicon.svg"));
  copyFileSync(join(dir, "review.html"), join(out, "index.html"));
  await build({
    entryPoints: [join(dir, "src/review.tsx")],
    bundle: true,
    minify: true,
    jsx: "automatic",
    outdir: out,
    define: {
      EVIDENCE: JSON.stringify({
        hosted,
        bundle,
        contract,
        scenarios,
        counts: Object.fromEntries(counts),
        complete,
      }),
    },
  });
}

if (import.meta.main) {
  const commit = cleanCommit(root);
  const parent = join(root, "reconciliation-evidence");
  mkdirSync(parent, { recursive: true });
  const temp = mkdtempSync(join(parent, ".building-"));
  try {
    const result = await collect(commit, join(temp, "practice"));
    await buildReview(temp, result);
    if (cleanCommit(root) !== commit) throw new Error("HEAD changed during review build");
    const out = join(parent, `${result.bundle.run}-review`);
    renameSync(temp, out);
    console.log(join(out, "index.html"));
    if (!result.complete) {
      console.error("Evidence incomplete or checks failed. Review the gaps before deciding.");
      process.exitCode = 1;
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
