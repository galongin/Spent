import "server-only";

import { spawn } from "node:child_process";
import os from "node:os";

import type {
  AIProvider,
  CategoryForCategorization,
  CategoryMapping,
  PastCorrection,
  TransactionForCategorization,
} from "../types";
import { buildCategorizationPrompt, SYSTEM_PROMPT } from "../prompts";
import { parseResponse } from "./claude";

const TIMEOUT_MS = 300_000;

function runClaude(prompt: string, model: string): Promise<string> {
  // Bank descriptions are untrusted text, so Claude gets no tools.
  const args = [
    "-p",
    "--model", model,
    "--system-prompt", SYSTEM_PROMPT,
    "--tools", "",
    "--strict-mcp-config",
    "--safe-mode",
    "--no-session-persistence",
  ];
  const env = { ...process.env };
  // A separate login folder lets a sandboxed service refresh its own token.
  if (env.SPENT_CLAUDE_CONFIG_DIR) env.CLAUDE_CONFIG_DIR = env.SPENT_CLAUDE_CONFIG_DIR;

  return new Promise((resolve, reject) => {
    const child = spawn(env.SPENT_CLAUDE_BIN || "claude", args, {
      cwd: os.tmpdir(),
      env,
      timeout: TIMEOUT_MS,
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => reject(new Error(`Could not run Claude Code: ${e.message}`)));
    child.on("close", (code) => {
      if (code === 0) return resolve(out);
      reject(new Error(`Claude Code failed: ${(err || out).trim().slice(0, 300) || `exit ${code}`}`));
    });
    // The close handler reports the failure if the process exits early.
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
  });
}

export class ClaudeCodeProvider implements AIProvider {
  constructor(private model: string) {}

  async categorize(
    transactions: TransactionForCategorization[],
    categories: CategoryForCategorization[],
    options?: { allowProposals?: boolean; pastCorrections?: PastCorrection[] }
  ): Promise<CategoryMapping[]> {
    const allowProposals = options?.allowProposals ?? false;
    const prompt = buildCategorizationPrompt(
      transactions,
      categories,
      allowProposals,
      options?.pastCorrections ?? []
    );
    const text = await runClaude(prompt, this.model);
    return parseResponse(text, categories.map((c) => c.name), allowProposals);
  }
}
