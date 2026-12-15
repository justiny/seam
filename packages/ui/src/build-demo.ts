import { copyFileSync, mkdirSync } from "node:fs";
import { basename, resolve } from "node:path";

// Only these public assets may enter the Pages artifact. Never copy a checkout or scan.
export function buildDemo(destination: string) {
  mkdirSync(destination, { recursive: true });
  for (const asset of [
    "demo/index.html",
    "demo/demo.css",
    "demo/demo.js",
    "public/tokens.css",
    "public/seam.css",
  ]) {
    copyFileSync(resolve(import.meta.dirname, "..", asset), resolve(destination, basename(asset)));
  }
}

if (import.meta.main)
  buildDemo(resolve(import.meta.dirname, "../../../examples/checkout/dist/demo"));
