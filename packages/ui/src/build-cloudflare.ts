import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { publicReview } from "../../../examples/reconciliation/public-snapshot.ts";
import { buildReview } from "../../../examples/reconciliation/review.ts";
import { buildDemo } from "./build-demo.ts";

export async function buildCloudflare(root: string) {
  const output = resolve(root, "dist-cloudflare");
  rmSync(output, { recursive: true, force: true });
  const measured = await publicReview(join(output, "practice"));
  await buildReview(output, measured, true);
  const template = readFileSync(join(output, "index.html"), "utf8")
    .replaceAll('href="./', 'href="/')
    .replaceAll('src="./', 'src="/');
  // The Seam demo is the site. The Carbon pilot lives under /pilot/.
  for (const [route, title] of [
    ["pilot", "Payment density review"],
    ["pilot/compare", "Compare responses"],
    ["pilot/follow-through", "Follow-through"],
  ] as const) {
    mkdirSync(join(output, route), { recursive: true });
    writeFileSync(
      join(output, route, "index.html"),
      template.replace("Payment density review", title),
    );
  }
  // The demo's files stay in /checkout/. The root page loads them from there.
  const checkout = join(output, "checkout");
  buildDemo(checkout);
  const anchor = '<li><a href="#history">History</a></li>';
  const demo = readFileSync(join(checkout, "index.html"), "utf8");
  if (!demo.includes(anchor)) {
    throw new Error(
      "The checkout demo's navigation changed: the Carbon pilot link has nowhere to go.",
    );
  }
  let home = demo.replace(anchor, `${anchor}<li><a href="/pilot/">Carbon pilot</a></li>`);
  for (const asset of ["favicon.svg", "tokens.css", "seam.css", "demo.css", "demo.js"]) {
    const from = asset.endsWith(".js") ? `src="${asset}"` : `href="${asset}"`;
    if (!home.includes(from)) throw new Error(`The checkout demo no longer loads ${asset}.`);
    home = home.replace(from, from.replace(asset, `/checkout/${asset}`));
  }
  writeFileSync(join(output, "index.html"), home);
  // Browsers keep the fragment across a redirect, so old links such as
  // /checkout/#components/proposed land on the same screen at the root.
  writeFileSync(
    join(output, "_redirects"),
    [
      "/checkout/ / 301",
      "/checkout/index.html / 301",
      "/compare/ /pilot/compare/ 301",
      "/follow-through/ /pilot/follow-through/ 301",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(output, "404.html"),
    '<!doctype html><html lang="en"><title>Seam · Page missing</title><link rel="icon" href="/favicon.svg"><a href="/">Return to Seam</a></html>',
  );
  writeFileSync(
    join(output, "_headers"),
    `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; connect-src 'none'
  Cache-Control: no-cache
`,
  );
  return output;
}
if (import.meta.main) await buildCloudflare(resolve(import.meta.dirname, "../../.."));
