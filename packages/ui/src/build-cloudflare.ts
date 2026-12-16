import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { buildDemo } from "./build-demo.ts";

// Cloudflare serves the demo at /. Keep the scanned checkout on GitHub Pages.
export function buildCloudflare(root: string) {
  const output = resolve(root, "dist-cloudflare");
  // Pages uploads the entire directory, including leftovers from previous builds.
  rmSync(output, { recursive: true, force: true });
  buildDemo(output);
  return output;
}

if (import.meta.main) buildCloudflare(resolve(import.meta.dirname, "../../.."));
