// Serves dist/ on 127.0.0.1 for local checks. Usage: npm run serve [-- <port> [<directory>]]

import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(
  process.argv[3] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "dist"),
);
const port = Number(process.argv[2] ?? 4173);

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Maps a URL path to a file under dist/, or undefined when it is outside dist/ or missing. */
async function resolveFile(urlPath: string): Promise<string | undefined> {
  const candidate = normalize(join(dist, decodeURIComponent(urlPath)));
  if (candidate !== dist && !candidate.startsWith(dist + sep)) return undefined;
  // As static hosts do: /checkout is served from checkout.html.
  for (const path of [candidate, `${candidate}.html`, join(candidate, "index.html")]) {
    const info = await stat(path).catch(() => undefined);
    if (info?.isFile()) return path;
  }
  return undefined;
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const file = await resolveFile(url.pathname);
    if (file === undefined) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found\n");
      return;
    }
    const contentType = contentTypes[extname(file)] ?? "application/octet-stream";
    response.writeHead(200, { "content-type": contentType }).end(await readFile(file));
  } catch {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("Bad request\n");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`examples/checkout on http://127.0.0.1:${port}/checkout`);
});
