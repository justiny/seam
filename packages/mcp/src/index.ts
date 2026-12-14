// The MCP server: four tools that give a coding agent the same facts a person sees. It
// speaks over stdio and only ever to the process that started it.

import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { createTools, type ToolOptions, type ToolResult } from "./tools.ts";

export {
  createTools,
  type DraftInput,
  type ToolError,
  type ToolOptions,
  type ToolResult,
} from "./tools.ts";

/** A result goes out as JSON text, and as structured content for clients that read it. */
function answer(result: ToolResult) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
    structuredContent: { ...result },
    ...("error" in result ? { isError: true } : {}),
  };
}

const component = z.string().describe('A contract id, such as "plan-card".');
const readOnly = { readOnlyHint: true };

export function createMcpServer(options: ToolOptions): McpServer {
  const tools = createTools(options);
  const server = new McpServer({ name: "seam", version: "0.1.0" });

  server.registerTool(
    "get_contract",
    {
      title: "Get a contract",
      description:
        "A component's signed contract and its sign-off state: the signed revision, the owners of each group, and any open pull request that would change it with which groups have signed.",
      inputSchema: z.object({ component }),
      annotations: readOnly,
    },
    async (input) => answer(await tools.get_contract(input.component)),
  );

  server.registerTool(
    "list_drift",
    {
      title: "List drift",
      description:
        "Findings: places where the product did not meet a contract. Each has its state, what was expected, what was observed and the evidence. Leave out the component for every contract. A scenario listed under coverage.notChecked was not checked, which is not a pass.",
      inputSchema: z.object({ component: component.optional() }),
      annotations: readOnly,
    },
    async (input) => answer(await tools.list_drift(input.component)),
  );

  server.registerTool(
    "list_usages",
    {
      title: "List usages",
      description:
        'Where a component is used. Each entry is labelled by kind: "scenario" for a scenario its contract lists, "import" for a file that statically imports its source by a relative path.',
      inputSchema: z.object({ component }),
      annotations: readOnly,
    },
    async (input) => answer(await tools.list_usages(input.component)),
  );

  server.registerTool(
    "draft_proposal",
    {
      title: "Draft a proposal",
      description:
        "Checks a proposed contract change against the current revision. The patch is JSON Patch (test, replace, add, remove) and must raise /revision by exactly one. A draft written against an older revision is rejected. With publish: true it opens a pull request with a bot's token, or returns the open pull request that already names the finding. It never signs, approves or merges: people do that.",
      inputSchema: z.object({
        component,
        baseRevision: z
          .number()
          .int()
          .describe("The contract revision the patch was written against, from get_contract."),
        reason: z.string().describe("Why the contract should change, for the people who sign."),
        patch: z
          .array(
            z.object({
              op: z.enum(["test", "replace", "add", "remove"]),
              path: z.string(),
              value: z.unknown().optional(),
            }),
          )
          .describe("JSON Patch operations on the contract file."),
        findingKey: z.string().optional().describe("The finding this answers, from list_drift."),
        publish: z.boolean().optional().describe("Open a pull request. Off by default."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (input) =>
      answer(
        await tools.draft_proposal({
          component: input.component,
          baseRevision: input.baseRevision,
          reason: input.reason,
          patch: input.patch,
          ...(input.findingKey === undefined ? {} : { findingKey: input.findingKey }),
          ...(input.publish === undefined ? {} : { publish: input.publish }),
        }),
      ),
  );

  return server;
}
