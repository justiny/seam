#!/usr/bin/env node
// Starts the MCP server for the checkout in the current folder. Standard output is the
// protocol channel, so nothing here writes to it.

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { automationClient, checkoutRepo, createGitHubClient, personToken } from "@seam/core";
import { createMcpServer } from "./index.ts";

const root = process.cwd();
const repo = checkoutRepo(root);
const person = repo === undefined ? undefined : personToken();
// Publishing uses this token and no other. It is never taken from the person's sign-in.
const bot = automationClient(repo, process.env);

const options = {
  root,
  ...(repo === undefined
    ? {}
    : { github: createGitHubClient({ ...repo, ...(person ? { token: person } : {}) }) }),
  ...(bot ? { bot } : {}),
};

serveStdio(() => createMcpServer(options));
