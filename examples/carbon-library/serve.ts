// Serves Carbon's built Storybook on this machine so the scanner can open its stories.
// Any static file server would do. The scan names the build itself, with --build.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { PORT, storybook } from "./paths.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const send = (status: number, type: string, body: string | Buffer) => {
    response.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    response.end(body);
  };
  try {
    const file = resolve(storybook, `.${url.pathname === "/" ? "/index.html" : url.pathname}`);
    if (file !== storybook && !file.startsWith(storybook + sep)) return send(403, "text/plain", "");
    return send(200, TYPES[extname(file)] ?? "application/octet-stream", await readFile(file));
  } catch {
    return send(404, "text/plain", "not found");
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Carbon Storybook at http://127.0.0.1:${PORT}`);
});
