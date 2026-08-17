import { NextResponse } from "next/server";
import {
  addExcludedMerchant,
  deleteExcludedMerchantByKey,
  setTransactionExcluded,
} from "@/server/db/queries/excluded-merchants";
import {
  getTransactionContext,
  getSplitParentRow,
} from "@/server/db/queries/transactions";
import { getWorkspaceIdFromRequest } from "@/server/lib/workspace-context";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const workspaceId = getWorkspaceIdFromRequest(request);
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    excluded?: unknown;
    alwaysForMerchant?: unknown;
  };

  if (typeof body.excluded !== "boolean") {
    return NextResponse.json(
      { error: "body.excluded must be a boolean" },
      { status: 400 }
    );
  }

  const ctx = getTransactionContext(workspaceId, numericId);
  if (!ctx) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  // A split container is kept excluded on purpose (its child portions carry the
  // spending). Letting the user re-include it would double-count the amount.
  const splitRow = getSplitParentRow(workspaceId, numericId);
  if (splitRow?.isSplitParent) {
    return NextResponse.json(
      { error: "Remove the split before changing this transaction." },
      { status: 400 }
    );
  }

  setTransactionExcluded(workspaceId, numericId, body.excluded);

  if (body.alwaysForMerchant === true) {
    if (body.excluded) {
      addExcludedMerchant(workspaceId, ctx.provider, ctx.description);
    } else {
      deleteExcludedMerchantByKey(workspaceId, ctx.provider, ctx.description);
    }
  }

  return NextResponse.json({ success: true });
}
