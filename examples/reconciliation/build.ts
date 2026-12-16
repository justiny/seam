import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

export async function buildPilot(outdir: string) {
  const dir = import.meta.dirname;
  await build({
    absWorkingDir: dir,
    entryPoints: ["src/app.tsx"],
    bundle: true,
    minify: true,
    jsx: "automatic",
    outdir,
    loader: { ".woff": "file", ".woff2": "file" },
    plugins: [
      {
        name: "offline-carbon",
        setup(builder) {
          // Use local Plex files in place of Carbon's hosted font faces.
          builder.onLoad({ filter: /styles\.css$/ }, ({ path }) => ({
            contents: readFileSync(path, "utf8").replace(/@font-face\s*\{[^}]*\}/g, ""),
            loader: "css",
          }));
        },
      },
    ],
  });
  copyFileSync(join(dir, "index.html"), join(outdir, "index.html"));
  for (const [name, pkg] of Object.entries({
    carbon: "@carbon/react",
    styles: "@carbon/styles",
    icons: "@carbon/icons-react",
    plex: "@ibm/plex-sans",
    react: "react",
    "react-dom": "react-dom",
  })) {
    const file = new URL(
      name === "plex" ? "./LICENSE.txt" : "./LICENSE",
      import.meta.resolve(`${pkg}/package.json`),
    );
    copyFileSync(file, join(outdir, `${name}-LICENSE.txt`));
  }
}
if (import.meta.main) await buildPilot(join(import.meta.dirname, "dist"));
