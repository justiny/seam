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
  for (const [route, title] of [
    ["compare", "Compare responses"],
    ["follow-through", "Follow-through"],
  ] as const) {
    mkdirSync(join(output, route));
    writeFileSync(
      join(output, route, "index.html"),
      template.replace("Payment density review", title),
    );
  }
  const checkout = join(output, "checkout");
  buildDemo(checkout);
  const path = join(checkout, "index.html");
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace(
      '<header class="seam-bar">',
      '<header class="seam-bar"><a class="seam-button" href="/">Carbon pilot</a>',
    ),
  );
  writeFileSync(
    join(output, "404.html"),
    '<!doctype html><html lang="en"><title>Seam · Page missing</title><a href="/">Return to the Carbon pilot</a></html>',
  );
  writeFileSync(
    join(output, "_headers"),
    `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; connect-src 'none'
  Cache-Control: no-cache
`,
  );
  return output;
}
if (import.meta.main) await buildCloudflare(resolve(import.meta.dirname, "../../.."));
