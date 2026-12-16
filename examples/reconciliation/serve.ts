import { join } from "node:path";
import { context } from "esbuild";

export async function serve(directory: string, port = 0) {
  const server = await context({});
  const address = await server.serve({ host: "127.0.0.1", port, servedir: directory });
  return { url: `http://127.0.0.1:${address.port}/`, close: () => server.dispose() };
}

if (import.meta.main) {
  const { url } = await serve(join(import.meta.dirname, "dist"), 4174);
  console.log(`Reconciliation pilot at ${url}`);
}
