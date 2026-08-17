import { NextResponse } from "next/server";
import {
  getSplitParentRow,
  getSplitChildren,
  createTransactionSplit,
  removeTransactionSplit,
  type SplitPart,
} from "@/server/db/queries/transactions";
import { getAllCategories } from "@/server/db/queries/categories";
import { isCashWithdrawal } from "@/lib/cash-withdrawal";
import { getWorkspaceIdFromRequest } from "@/server/lib/workspace-context";

const MAX_PARTS = 20;
const SUM_TOLERANCE = 0.01;

function parseId(id: string): number | null {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const workspaceId = getWorkspaceIdFromRequest(request);
  const { id } = await params;
  const numericId = parseId(id);
  if (numericId === null) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const parent = getSplitParentRow(workspaceId, numericId);
  if (!parent) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  return NextResponse.json({
    isSplitParent: parent.isSplitParent,
    eligible:
      parent.splitParentId === null &&
      parent.chargedAmount < 0 &&
      isCashWithdrawal(parent.description, parent.provider),
    total: Math.abs(parent.chargedAmount),
    children: getSplitChildren(workspaceId, numericId),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const workspaceId = getWorkspaceIdFromRequest(request);
  const { id } = await params;
  const numericId = parseId(id);
  if (numericId === null) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    parts?: unknown;
  };

  const parent = getSplitParentRow(workspaceId, numericId);
  if (!parent) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (parent.splitParentId !== null) {
    return NextResponse.json(
      { error: "This transaction is already part of a split." },
      { status: 400 }
    );
  }
  if (
    parent.chargedAmount >= 0 ||
    !isCashWithdrawal(parent.description, parent.provider)
  ) {
    return NextResponse.json(
      { error: "Only cash or ATM withdrawals can be split." },
      { status: 400 }
    );
  }

  if (!Array.isArray(body.parts) || body.parts.length < 2) {
    return NextResponse.json(
      { error: "A split needs at least two parts." },
      { status: 400 }
    );
  }
  if (body.parts.length > MAX_PARTS) {
    return NextResponse.json(
      { error: `A split can have at most ${MAX_PARTS} parts.` },
      { status: 400 }
    );
  }

  const leafExpenseIds = new Set(
    getAllCategories(workspaceId, "expense", { leavesOnly: true }).map(
      (c) => c.id
    )
  );

  const parts: SplitPart[] = [];
  for (const raw of body.parts) {
    const p = raw as { categoryId?: unknown; amount?: unknown };
    const amount = Number(p.amount);
    const categoryId = Number(p.categoryId);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Each part must have a positive amount." },
        { status: 400 }
      );
    }
    if (!Number.isInteger(categoryId) || !leafExpenseIds.has(categoryId)) {
      return NextResponse.json(
        { error: "Each part must use a valid spending category." },
        { status: 400 }
      );
    }
    parts.push({ amount, categoryId });
  }

  const target = Math.abs(parent.chargedAmount);
  const sum = parts.reduce((acc, p) => acc + p.amount, 0);
  if (Math.abs(sum - target) > SUM_TOLERANCE) {
    return NextResponse.json(
      {
        error: `The parts must add up to ${target.toFixed(2)} (currently ${sum.toFixed(2)}).`,
      },
      { status: 400 }
    );
  }

  createTransactionSplit(workspaceId, parent, parts);
  return NextResponse.json({ success: true });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const workspaceId = getWorkspaceIdFromRequest(request);
  const { id } = await params;
  const numericId = parseId(id);
  if (numericId === null) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const parent = getSplitParentRow(workspaceId, numericId);
  if (!parent) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (!parent.isSplitParent) {
    return NextResponse.json(
      { error: "This transaction is not split." },
      { status: 400 }
    );
  }

  removeTransactionSplit(workspaceId, numericId);
  return NextResponse.json({ success: true });
}
