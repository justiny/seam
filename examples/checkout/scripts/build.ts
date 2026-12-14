// Builds the checkout fixture into dist/ as a static site.
// Run through `npm run build`, which typechecks first and compiles src/ afterwards.

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type TokenTree = { [key: string]: string | TokenTree };

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(appRoot, "..", "..");
const dist = join(appRoot, "dist");

function isTokenTree(value: unknown): value is TokenTree {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((child) => typeof child === "string" || isTokenTree(child));
}

/** Flattens `{ space: { "6": "24px" } }` into `--space-6: 24px;` lines. */
function customProperties(tree: TokenTree, path: string[] = []): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string"
      ? [`  --${[...path, key].join("-")}: ${value};`]
      : customProperties(value, [...path, key]),
  );
}

function buildTokensCss(): string {
  const tokensPath = join(repoRoot, "tokens", "tokens.json");
  const tokens: unknown = JSON.parse(readFileSync(tokensPath, "utf8"));
  if (!isTokenTree(tokens)) {
    throw new Error(`${tokensPath} must be nested objects with string values.`);
  }
  return [
    "/* Generated from tokens/tokens.json by examples/checkout/scripts/build.ts. Do not edit. */",
    ":root {",
    ...customProperties(tokens),
    "}",
    "",
  ].join("\n");
}

function git(args: string[]): string {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();
}

/** The commit this build was made from. A build outside a git commit fails. */
function buildSha(): string {
  const sha = git(["rev-parse", "HEAD"]);
  if (git(["status", "--porcelain"]) !== "") {
    console.warn(`warning: uncommitted changes. /seam-build.json still reports ${sha}.`);
  }
  return sha;
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

writeFileSync(join(dist, "tokens.css"), buildTokensCss());
// One flat file, served at /checkout. A static host serves checkout.html for that path with no
// redirect, so the page's relative URLs resolve the same way under any path prefix.
cpSync(join(appRoot, "src", "checkout.html"), join(dist, "checkout.html"));
// The site root: a plain page linking to each scenario.
cpSync(join(appRoot, "src", "index.html"), join(dist, "index.html"));
cpSync(join(appRoot, "src", "checkout.css"), join(dist, "checkout.css"));
cpSync(join(appRoot, "src", "components", "plan-card.css"), join(dist, "plan-card.css"));
const fonts = join(repoRoot, "node_modules", "@fontsource", "inter", "files");
for (const weight of [400, 600, 700]) {
  const file = `inter-latin-${weight}-normal.woff2`;
  cpSync(join(fonts, file), join(dist, "fonts", file));
}
cpSync(join(appRoot, "fixtures"), join(dist, "fixtures"), { recursive: true });

const sha = buildSha();
writeFileSync(join(dist, "seam-build.json"), `${JSON.stringify({ sha })}\n`);
console.log(`Built examples/checkout at ${sha}`);
