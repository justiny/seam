// Builds the hosted copy of Seam: the real screens, read-only, over saved answers.
//
// The site is static. It holds the same pages as the local app and a `data/` folder of what
// the local server answered for one project (see snapshot.ts). Nothing here is written for the
// hosted copy alone except two meta tags: where a page's data is, and what it is an example of.

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SNAPSHOTS } from "./snapshot.ts";

const PUBLIC = resolve(import.meta.dirname, "../public");

/** The one project the hosted copy shows, and the line every screen opens with. */
const SNAPSHOT = "carbon";
const EXAMPLE =
  "This is an example, and it is read-only. Seam scanned IBM Carbon's React library, an open source design system, as an outsider would. To see your own project, run Seam in its repository.";

/** Only these files of the local app are published. The dev page and any checkout are not. */
const PAGES = ["index", "drift", "contract", "lenses", "ledger", "agreement"];
const SCRIPTS = [
  "agreement-links",
  "agreement",
  "api",
  "contract",
  "drift",
  "elements",
  "finding-view",
  "ledger",
  "lenses",
  "overview",
  "saved-records",
];
const ASSETS = ["favicon.svg", "tokens.css", "seam.css"];

function buildApp(output: string): void {
  mkdirSync(output, { recursive: true });
  const tags = [
    '<meta name="seam-snapshot" content="/data" />',
    `<meta name="seam-example" content="${EXAMPLE}" />`,
  ].join("\n    ");
  for (const page of PAGES) {
    const html = readFileSync(join(PUBLIC, `${page}.html`), "utf8");
    const charset = '<meta charset="utf-8" />';
    if (!html.includes(charset)) throw new Error(`${page}.html has no charset tag to follow.`);
    writeFileSync(join(output, `${page}.html`), html.replace(charset, `${charset}\n    ${tags}`));
  }
  for (const file of [...SCRIPTS.map((script) => `${script}.js`), ...ASSETS])
    cpSync(join(PUBLIC, file), join(output, file));
  cpSync(join(PUBLIC, "fonts"), join(output, "fonts"), { recursive: true });
  cpSync(join(SNAPSHOTS, SNAPSHOT), join(output, "data"), { recursive: true });
}

export async function buildCloudflare(root: string) {
  const output = resolve(root, "dist-cloudflare");
  rmSync(output, { recursive: true, force: true });
  buildApp(output);

  // The fictional demo and pilot pages are gone. Their old addresses open the real app.
  writeFileSync(
    join(output, "_redirects"),
    [
      "/carbon/* / 301",
      "/checkout/* / 301",
      "/pilot/* / 301",
      "/practice/* / 301",
      "/compare/ / 301",
      "/follow-through/ / 301",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(output, "404.html"),
    '<!doctype html><html lang="en"><title>Seam · Page missing</title><link rel="icon" href="/favicon.svg"><a href="/">Return to Seam</a></html>',
  );
  // connect-src lets a page read its own saved data. Nothing else leaves or enters.
  writeFileSync(
    join(output, "_headers"),
    `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'
  Cache-Control: no-cache
`,
  );
  return output;
}
if (import.meta.main) await buildCloudflare(resolve(import.meta.dirname, "../../.."));
