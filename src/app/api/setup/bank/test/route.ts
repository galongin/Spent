import { NextResponse } from "next/server";
import {
  getBankCredentials,
  getRequiresManualTwoFactor,
} from "@/server/db/queries/bank-credentials";
import { scrapeBank } from "@/server/scrapers";
import { BANK_PROVIDERS, type BankProvider } from "@/lib/types";
import { getWorkspaceIdFromRequest } from "@/server/lib/workspace-context";

export async function POST(request: Request) {
  const workspaceId = getWorkspaceIdFromRequest(request);
  const body = (await request.json()) as {
    provider: string;
    credentialId?: number;
    credentials?: Record<string, string>;
  };

  const credentials =
    body.credentials ??
    (body.credentialId != null
      ? getBankCredentials(workspaceId, body.credentialId)
      : null);

  if (!credentials) {
    return NextResponse.json(
      { success: false, message: "No credentials found for this account" },
      { status: 400 }
    );
  }

  // Programmatic-2FA providers (One Zero) need an interactive SMS enrollment
  // that only the sync flow provides. Without the stored long-term token the
  // generic scrape below would fail with a cryptic otpCodeRetriever error.
  const providerInfo = BANK_PROVIDERS.find((b) => b.id === body.provider);
  if (
    providerInfo?.supportsProgrammaticTwoFactor &&
    !credentials.otpLongTermToken
  ) {
    return NextResponse.json({
      success: false,
      message: `${providerInfo.name} needs a one-time SMS code before it can be tested. Save the credentials and run a sync - Spent will ask for the code and remember it for future syncs.`,
    });
  }

  const manualTwoFactor =
    body.credentialId != null
      ? getRequiresManualTwoFactor(workspaceId, body.credentialId)
      : false;

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  const result = await scrapeBank(
    workspaceId,
    body.provider as BankProvider,
    credentials,
    sevenDaysAgo,
    { manualTwoFactor }
  );

  if (!result.success) {
    return NextResponse.json({
      success: false,
      message: result.errorMessage ?? "Connection test failed",
    });
  }

  return NextResponse.json({
    success: true,
    message: "Connection successful",
    accountsFound: result.accounts.length,
  });
}
