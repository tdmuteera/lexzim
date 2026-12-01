import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { applyRequestIdHeader, requestIdFromRequest } from "@/lib/diagnostics/request-id";
import { getFastHealth } from "@/lib/diagnostics/health";
import { getDb, noteDbConnectivityFailure, noteDbConnectivitySuccess } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/health — Vercel/cron healthcheck + pool warm-up.
 * Runs a lightweight SELECT 1 to keep the Supabase pooler connection warm
 * and prevent cold-handshake delays (3-7 s from eu-west-1 pooler).
 */
export async function GET(request: Request) {
  const requestId = requestIdFromRequest(request);
  const fast = getFastHealth();

  let dbOk = false;
  let dbMs: number | null = null;
  try {
    const t0 = Date.now();
    await getDb().execute(sql`select 1`);
    dbMs = Date.now() - t0;
    dbOk = true;
    noteDbConnectivitySuccess();
  } catch {
    noteDbConnectivityFailure();
  }

  const body = { ...fast, db: dbOk, dbMs, requestId };

  return applyRequestIdHeader(
    NextResponse.json(body, {
      status: fast.ok ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
      },
    }),
    requestId,
  );
}
