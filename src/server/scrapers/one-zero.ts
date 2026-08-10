import "server-only";

import { CompanyTypes, createScraper } from "israeli-bank-scrapers";
import type { ScrapeResult, ScrapedTransaction } from "./types";
import { ensureOneZeroFetchPatch } from "./one-zero-fetch-patch";

/**
 * OneZero is the only scraper in israeli-bank-scrapers that actually implements
 * programmatic 2FA. The library exposes triggerTwoFactorAuth and
 * getLongTermTwoFactorToken on the base interface but only OneZero's concrete
 * class wires them up.
 *
 * Note: scraper.scrape() does NOT surface the persistent OTP token (it's
 * generated inside login() but dropped before returning). To capture the token
 * we run the two-step explicit flow ourselves:
 *
 *   1. triggerTwoFactorAuth(phoneNumber)   -> sends the SMS
 *   2. await user-supplied OTP via the bridge
 *   3. getLongTermTwoFactorToken(otpCode)  -> returns the long-term token
 *   4. scrape({ ..., otpLongTermToken })   -> actually fetches data
 *
 * The caller persists the token so subsequent syncs skip steps 1-3.
 */

export interface OneZeroFirstSyncOptions {
  email: string;
  password: string;
  phoneNumber: string;
  startDate: Date;
  /** Awaits the user-supplied OTP. Rejects on cancel/timeout. */
  awaitOtp: () => Promise<string>;
  /** Called when the OTP is collected so the UI can switch from "awaiting OTP" to "logging in". */
  onOtpSubmitted?: () => void;
}

export interface OneZeroSubsequentSyncOptions {
  email: string;
  password: string;
  otpLongTermToken: string;
  startDate: Date;
}

export interface OneZeroFirstSyncResult extends ScrapeResult {
  otpLongTermToken?: string;
}

const SCRAPER_TIMEOUT_MS = 60000;

/**
 * The library's OneZero HTTP calls have no timeout and throw raw TypeErrors
 * when the identity server returns an error payload (e.g. OTP rate limiting).
 * Bound each step and convert throws into readable scrape failures.
 */
async function step<T>(
  what: string,
  run: () => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false; errorMessage: string }> {
  let timeoutHandle: NodeJS.Timeout | undefined;
  try {
    const value = await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error(`${what} timed out`)),
          SCRAPER_TIMEOUT_MS
        );
      }),
    ]);
    return { ok: true, value };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "unexpected error";
    // A JSON-parse error on '<' means One Zero's Cloudflare returned an HTML
    // block page instead of an API response. That is an IP-reputation block
    // (often from repeated attempts), not a rate limit - retrying from the
    // same network makes it worse; a different network (phone hotspot) is a
    // fresh IP that gets through.
    const isCloudflareBlock = /Unexpected token '<'|<!DOCTYPE|<html/i.test(detail);
    const advice = isCloudflareBlock
      ? "One Zero's firewall (Cloudflare) is blocking this network's address, usually after repeated attempts. Stop retrying for now and enroll One Zero once from a different network - your phone's hotspot works well since it's a fresh address. Once enrolled, future syncs need far fewer requests."
      : "If this keeps happening, One Zero may be throttling code requests - wait an hour before trying again.";
    return { ok: false, errorMessage: `${what} failed. ${advice}` };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

function buildScraper(startDate: Date) {
  ensureOneZeroFetchPatch();
  return createScraper({
    companyId: CompanyTypes.oneZero,
    startDate,
    combineInstallments: false,
    showBrowser: false,
    timeout: SCRAPER_TIMEOUT_MS,
  });
}

function mapAccounts(
  scrapeResult: Awaited<ReturnType<ReturnType<typeof buildScraper>["scrape"]>>
): ScrapeResult["accounts"] {
  return (scrapeResult.accounts ?? []).map((account) => ({
    accountNumber: account.accountNumber,
    transactions: account.txns.map(
      (txn): ScrapedTransaction => ({
        type: txn.type === "installments" ? "installments" : "normal",
        identifier: txn.identifier ?? undefined,
        date: txn.date,
        processedDate: txn.processedDate,
        originalAmount: txn.originalAmount,
        originalCurrency: txn.originalCurrency,
        chargedAmount: txn.chargedAmount,
        chargedCurrency: txn.chargedCurrency ?? undefined,
        description: txn.description,
        memo: txn.memo ?? undefined,
        installments: txn.installments
          ? { number: txn.installments.number, total: txn.installments.total }
          : undefined,
        status: txn.status === "completed" ? "completed" : "pending",
      })
    ),
  }));
}

export async function scrapeOneZeroFirstTime(
  opts: OneZeroFirstSyncOptions
): Promise<OneZeroFirstSyncResult> {
  const scraper = buildScraper(opts.startDate);

  const triggerStep = await step("Requesting the SMS code", () =>
    scraper.triggerTwoFactorAuth(opts.phoneNumber)
  );
  if (!triggerStep.ok) {
    return { success: false, accounts: [], errorMessage: triggerStep.errorMessage };
  }
  const trigger = triggerStep.value;
  if (!trigger.success) {
    return {
      success: false,
      accounts: [],
      errorMessage:
        trigger.errorMessage ?? "Failed to send 2FA code to your phone.",
    };
  }

  let otpCode: string;
  try {
    otpCode = await opts.awaitOtp();
  } catch (err) {
    return {
      success: false,
      accounts: [],
      errorMessage:
        err instanceof Error ? err.message : "OTP entry was cancelled.",
    };
  }
  opts.onOtpSubmitted?.();

  const tokenStep = await step("Verifying the SMS code", () =>
    scraper.getLongTermTwoFactorToken(otpCode)
  );
  if (!tokenStep.ok) {
    return { success: false, accounts: [], errorMessage: tokenStep.errorMessage };
  }
  const tokenResult = tokenStep.value;
  if (!tokenResult.success) {
    return {
      success: false,
      accounts: [],
      errorMessage:
        tokenResult.errorMessage ??
        "The one-time code was rejected by One Zero.",
    };
  }

  const longTermToken = tokenResult.longTermTwoFactorAuthToken;

  const scrapeStep = await step("Fetching transactions", () =>
    scraper.scrape({
      email: opts.email,
      password: opts.password,
      otpLongTermToken: longTermToken,
    })
  );
  if (!scrapeStep.ok) {
    // Keep the token: the 2FA enrollment succeeded even though the scrape
    // failed, so the next sync can skip the SMS.
    return {
      success: false,
      accounts: [],
      errorMessage: scrapeStep.errorMessage,
      otpLongTermToken: longTermToken,
    };
  }
  const scrapeResult = scrapeStep.value;

  if (!scrapeResult.success) {
    return {
      success: false,
      accounts: [],
      errorMessage: scrapeResult.errorMessage ?? "Scrape failed after login.",
      otpLongTermToken: longTermToken,
    };
  }

  return {
    success: true,
    accounts: mapAccounts(scrapeResult),
    otpLongTermToken: longTermToken,
  };
}

export async function scrapeOneZeroWithToken(
  opts: OneZeroSubsequentSyncOptions
): Promise<ScrapeResult> {
  const scraper = buildScraper(opts.startDate);
  const scrapeStep = await step("Fetching transactions", () =>
    scraper.scrape({
      email: opts.email,
      password: opts.password,
      otpLongTermToken: opts.otpLongTermToken,
    })
  );
  if (!scrapeStep.ok) {
    return { success: false, accounts: [], errorMessage: scrapeStep.errorMessage };
  }
  const scrapeResult = scrapeStep.value;

  if (!scrapeResult.success) {
    return {
      success: false,
      accounts: [],
      errorMessage: scrapeResult.errorMessage ?? "Scrape failed.",
    };
  }

  return {
    success: true,
    accounts: mapAccounts(scrapeResult),
  };
}
