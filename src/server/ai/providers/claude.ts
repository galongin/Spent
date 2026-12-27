import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import type {
  AIProvider,
  CategoryForCategorization,
  CategoryMapping,
  PastCorrection,
  TransactionForCategorization,
} from "../types";
import { buildCategorizationPrompt, SYSTEM_PROMPT } from "../prompts";
import { DEFAULT_CLAUDE_MODEL } from "@/lib/types";

function parseConfidence(raw: unknown): number | undefined {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return undefined;
  const clamped = Math.round(n);
  if (clamped < 1 || clamped > 7) return undefined;
  return clamped;
}

export class ClaudeProvider implements AIProvider {
  private client: Anthropic;
  private isOAuth: boolean;
  private model: string;

  constructor(credential: string, model: string = DEFAULT_CLAUDE_MODEL) {
    this.model = model;
    // OAuth tokens (sk-ant-oat...) must go on Authorization: Bearer with the
    // oauth beta header; the SDK's apiKey option sends x-api-key instead.
    this.isOAuth = credential.startsWith("sk-ant-oat");
    this.client = this.isOAuth
      ? new Anthropic({
          authToken: credential,
          defaultHeaders: { "anthropic-beta": "oauth-2025-04-20" },
        })
      : new Anthropic({ apiKey: credential });
  }

  async categorize(
    transactions: TransactionForCategorization[],
    categories: CategoryForCategorization[],
    options?: { allowProposals?: boolean; pastCorrections?: PastCorrection[] }
  ): Promise<CategoryMapping[]> {
    const allowProposals = options?.allowProposals ?? false;
    const pastCorrections = options?.pastCorrections ?? [];
    const prompt = buildCategorizationPrompt(
      transactions,
      categories,
      allowProposals,
      pastCorrections
    );

    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create({
        model: this.model,
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: prompt }],
      });
    } catch (err) {
      if (this.isOAuth && err instanceof Anthropic.AuthenticationError) {
        throw new Error(
          "Claude OAuth token was rejected or has expired. Paste a fresh token in Settings > AI."
        );
      }
      throw err;
    }

    const text =
      response.content[0].type === "text" ? response.content[0].text : "";

    return parseResponse(text, categories.map((c) => c.name), allowProposals);
  }
}

export function parseResponse(
  text: string,
  validCategories: string[],
  allowProposals: boolean
): CategoryMapping[] {
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];

  const parsed: unknown[] = JSON.parse(jsonMatch[0]);
  const validSet = new Set(validCategories.map((c) => c.toLowerCase()));

  const results: CategoryMapping[] = [];
  for (const item of parsed) {
    if (
      typeof item !== "object" ||
      item === null ||
      typeof (item as Record<string, unknown>).index !== "number" ||
      typeof (item as Record<string, unknown>).categoryName !== "string"
    ) {
      continue;
    }
    const typed = item as {
      index: number;
      categoryName: string;
      confidence?: unknown;
    };
    const name = typed.categoryName.trim();
    const isExisting = validSet.has(name.toLowerCase());
    if (!isExisting && !allowProposals) continue;
    results.push({
      index: typed.index,
      categoryName: name,
      isNew: !isExisting,
      confidence: parseConfidence(typed.confidence),
    });
  }
  return results;
}
