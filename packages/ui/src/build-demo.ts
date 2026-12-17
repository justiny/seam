import { copyFileSync, mkdirSync } from "node:fs";
import { basename, resolve } from "node:path";

// Only these public assets may enter the Pages artifact. Never copy a checkout or scan.
export function buildDemo(destination: string) {
  copyDemoFonts(destination);
  for (const asset of [
    "demo/index.html",
    "demo/demo.css",
    "demo/demo.js",
    "public/favicon.svg",
    "public/tokens.css",
    "public/seam.css",
  ]) {
    copyFileSync(resolve(import.meta.dirname, "..", asset), resolve(destination, basename(asset)));
  }
}

export function copyDemoFonts(destination: string) {
  mkdirSync(resolve(destination, "fonts"), { recursive: true });
  for (const name of [
    "space-grotesk-latin-wght-normal.woff2",
    "inter-latin-wght-normal.woff2",
    "ibm-plex-mono-latin-400-normal.woff2",
    "ibm-plex-mono-latin-500-normal.woff2",
    "space-grotesk-OFL.txt",
    "inter-OFL.txt",
    "ibm-plex-mono-OFL.txt",
  ]) {
    copyFileSync(
      resolve(import.meta.dirname, "../public/fonts", name),
      resolve(destination, "fonts", name),
    );
  }
}

if (import.meta.main)
  buildDemo(resolve(import.meta.dirname, "../../../examples/checkout/dist/demo"));
