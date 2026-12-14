// A one-off for a live check. Not part of the repo: delete after use.
// Starts the real seam-mcp over stdio and calls draft_proposal once, publishing with --publish.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const root = new URL("../..", import.meta.url).pathname;
const publish = process.argv.includes("--publish");
const env = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined));
const client = new Client({ name: "seam-live-check", version: "0.0.0" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [new URL("./src/bin.ts", import.meta.url).pathname],
    cwd: root,
    env,
    stderr: "inherit",
  }),
);
const contract = await client.callTool({ name: "get_contract", arguments: { component: "plan-card" } });
const revision = contract.structuredContent.data.contract.revision;
const result = await client.callTool({
  name: "draft_proposal",
  arguments: {
    component: "plan-card",
    baseRevision: revision,
    reason:
      "A test proposal for a live check of stale approvals. It lists print layout as out of scope. It is not meant to merge and will be closed after the check.",
    patch: [
      { op: "add", path: "/outOfScope/-", value: "print layout" },
      { op: "replace", path: "/revision", value: revision + 1 },
    ],
    publish,
  },
});
const { data, error } = result.structuredContent;
console.log(JSON.stringify(error ?? data.pullRequest ?? { valid: true, proposedRevision: data.proposedRevision }));
await client.close();
