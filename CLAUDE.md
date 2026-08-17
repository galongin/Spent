@AGENTS.md

# Spent: project context

Context for future Claude Code sessions working on this codebase.

## Project context

Spent is a local-only personal finance tracker for Israeli financial institutions. It is an **open-source project** intended for users to self-host. The user is based in Israel, building this for personal use first and then publishing.

Key priorities (in order):
1. **Beautiful, comfortable UI** - this is a top concern. Don't ship anything that looks rough.
2. **Open-source friendly** - users should be able to clone, run, and customize without code edits.
3. **Security** - credentials encrypted at rest, never logged, server-only scraping.
4. **Extensibility** - architected for additional banks and AI providers from day one.

## Stack reminders

- **Next.js 16** with App Router. Server components by default. Client components only where state/interactivity is needed.
- **TypeScript strict mode** - no `any` unless justified with a comment.
- **shadcn/ui v4 + base-ui** - note this uses `base-ui` under the hood, not Radix. The `asChild` prop does NOT exist; use the `render` prop or style the primitive directly. Select `onValueChange` returns `string | null`, not `string`.
- **better-sqlite3** + **israeli-bank-scrapers** must be in `serverExternalPackages` in `next.config.ts` (native bindings can't be bundled).
- **Tailwind CSS v4** - uses the new `@theme` directive in `globals.css`, not `tailwind.config.js`.

## Conventions

- No em dashes anywhere in code, comments, docs, or commit messages.
- Conventional commits: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`.
- Comments only where the "why" isn't obvious.
- `import "server-only"` at the top of every file in `src/server/`.

## Architecture

### Data flow

1. User completes setup wizard at `/setup` (3 steps: bank, AI, done).
2. Bank credentials stored encrypted in `bank_credentials` table.
3. AI provider config stored in `settings` table (Claude API key also encrypted).
4. User clicks "Sync Now" - SSE stream from `POST /api/sync`:
   - Calls scraper wrapper in `src/server/scrapers/`
   - Inserts transactions with count-based dedup (see `src/server/lib/dedup.ts`)
   - Calls AI provider for uncategorized transactions in batches of 50
5. Dashboard reads via `GET /api/transactions`, `GET /api/summary`, `GET /api/categories`.

### Key files

- `src/server/db/index.ts` - SQLite singleton (globalThis pattern for HMR safety, WAL mode)
- `src/server/db/migrations/001_initial.sql` - schema and seed categories
- `src/server/db/queries/transactions.ts` - dedup-on-insert logic, query/summary functions
- `src/server/lib/encryption.ts` - AES-256-GCM helpers, auto-generates key file on first use
- `src/server/lib/dedup.ts` - SHA-256 hash of stable transaction fields
- `src/server/scrapers/index.ts` - error sanitization, maps provider to CompanyTypes enum
- `src/server/ai/factory.ts` - returns ClaudeProvider, OllamaProvider, or null
- `src/server/ai/prompts.ts` - the categorization prompt (shared between Claude and Ollama)
- `src/app/api/sync/route.ts` - SSE streaming sync route
- `src/components/dashboard/dashboard.tsx` - top-level dashboard component
- `src/lib/types.ts` - all shared types + `BANK_PROVIDERS` array

### Adding a new bank

1. Add to `BANK_PROVIDERS` in `src/lib/types.ts` with credential field schema.
2. Map to `CompanyTypes` enum in `src/server/scrapers/index.ts` `PROVIDER_MAP`.
3. Set `enabled: true`. Everything else flows through.

### Adding a new AI provider

1. Implement the `AIProvider` interface from `src/server/ai/types.ts`.
2. Add to `createAIProvider()` factory in `src/server/ai/factory.ts`.
3. Add provider option to setup wizard `src/components/setup/ai-step.tsx`.
4. Add settings key handling to `src/app/api/setup/ai/route.ts`.

## Testing the app

```bash
npm run dev               # starts on 127.0.0.1:3000
```

For end-to-end testing without real credentials, call the setup API directly:

```typescript
fetch('/api/setup/bank', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    provider: 'isracard',
    credentials: { id: 'test', card6Digits: '123456', password: 'test' }
  })
})
```

To reset state: delete `data/spent.db*` and `data/.encryption-key`.

## Known quirks

- The `israeli-bank-scrapers` library uses Puppeteer with hardcoded Asia/Jerusalem timezone.
- Some banks (Yahav) only support 6 months of history.
- Most banks except OneZero do NOT support 2FA - users must disable it on the bank side.
- The `identifier` field is not reliably unique across banks. Our dedup uses a composite hash + count, so we don't rely on it. The hash includes the full timestamp, so a re-scrape that shifts the time-of-day would slip past; `insertTransactions` adds an identifier-based guard (same credential + identifier + amount + description on the same day = the same transaction).
- `detectKind` (`src/server/lib/transfers.ts`) marks bank lines as `transfer` (excluded from expense/income totals) for credit-card bill payments and clear self/savings-return moves (`CREDIT_CARD_PAYMENT_PATTERNS` + `SELF_TRANSFER_PATTERNS`). Deposits into savings stay an expense under the `Savings & Investments` category (gemel/pension/securities buys); person-to-person transfers (Bit/Paybox) deliberately keep counting.
- `claude-haiku-4-5-20251001` is the default Claude model (cost-effective for categorization). The user can pick another model in Settings > AI; the list lives in `CLAUDE_MODELS` in `src/lib/types.ts` (stored as the `ai_claude_model` global setting).
- The Claude credential can be an API key (`sk-ant-api...`) or an OAuth token (`sk-ant-oat...`); `ClaudeProvider` auto-detects by prefix and sends OAuth tokens as `Authorization: Bearer` with the `anthropic-beta: oauth-2025-04-20` header.

## Transaction file import

Historical backfill beyond the bank's ~12-month scrape limit: upload a CSV/XLS/XLSX export in the account's detail sheet (Settings > Banks & cards). Format mappers live in `src/server/import/` (registry in `parse.ts`; v1 supports Leumi account exports). Rows newer than the credential's oldest scraped transaction are skipped (date-only rows can't dedup-hash-match scraped timestamps). HTML files saved as .xls by bank export tools are rejected with a convert-in-Excel message. Client gate: `IMPORT_SUPPORTED_PROVIDERS` in `src/lib/types.ts`.

## Transaction splitting (cash/ATM withdrawals)

A cash/ATM withdrawal can be split into several categorized portions (e.g. ₪1,000 = ₪500 Groceries + ₪500 Home). Implemented with **child rows**, not an allocation table, so every existing aggregation works unchanged:

- The original row becomes an excluded **container**: `is_split_parent = 1`, `is_excluded = 1`, `category_id = NULL`. Because all summary queries already filter `is_excluded = 0`, the container drops out of every total with no query edits.
- One child row per portion (`split_parent_id = <parent>`, `category_source = 'user'`, `kind = 'expense'`, **always `status = 'completed'`** so portions count even when the raw withdrawal is still pending). Children carry a synthetic `dedup_hash` (`split-<parentId>-<i>`) and NULL identifier, so a re-scrape never collides with or duplicates them. `foreign_keys = ON` + `ON DELETE CASCADE` means deleting the parent removes its children.
- `queryTransactions` hides children in the flat list (`split_parent_id IS NULL`) unless a category filter is active, in which case children show (they carry the category) and the container falls away on its own.
- Eligibility lives in the **client-safe** `src/lib/cash-withdrawal.ts` (`isCashWithdrawal`, gated on `getProviderInfo(provider)?.kind === "bank"` + `CASH_WITHDRAWAL_PATTERNS`; savings withdrawals like `משיכה מחיסכון` are deliberately not matched). Used by both the table (offer the action) and the split API route (guard).
- API: `POST/GET/DELETE /api/transactions/[id]/split`. POST validates cash eligibility, ≥2 parts, leaf expense categories, and that parts sum to the withdrawal amount (±0.01), then replaces any existing split. The exclude route refuses to toggle a split parent. Queries: `getSplitParentRow`, `getSplitChildren`, `createTransactionSplit`, `removeTransactionSplit` in `src/server/db/queries/transactions.ts`. UI: `src/components/dashboard/split-transaction-dialog.tsx` + the row's actions menu / expand chevron in `transactions-table.tsx`.

## Out of scope (for now)

- Budgets and budget alerts
- Transaction exports (CSV, OFX)
- Multi-user / auth
- Mobile app (Phase 2)
- Hebrew UI (English only for Phase 1)
- Custom categories (only predefined seeded ones for now)

## Original spec

See `~/.claude/plans/personal-finance-tracker-cozy-reef.md` for the full original design spec.
