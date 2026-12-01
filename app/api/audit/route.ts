import { and, desc, eq, ilike, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { auditLogs, users } from "@/lib/db/schema";
import { jsonError, jsonOk } from "@/lib/auth/http";
import { requirePermission } from "@/lib/rbac/guards";

/** Firm audit history. Requires audit.view. Supports ?q=, ?entityType=, ?limit=. */
export async function GET(request: Request) {
  try {
    const session = await requirePermission("audit.view");
    const db = getDb();

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() ?? "";
    const entityType = searchParams.get("entityType")?.trim() ?? "";
    const rawLimit = Number(searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 100;

    const conditions = [eq(auditLogs.firmId, session.firm.id)];

    if (q) {
      conditions.push(
        or(
          ilike(auditLogs.action, `%${q}%`),
          ilike(auditLogs.entityType, `%${q}%`),
        )!,
      );
    }

    if (entityType) {
      conditions.push(eq(auditLogs.entityType, entityType));
    }

    const rows = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        createdAt: auditLogs.createdAt,
        actorName: users.fullName,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);

    return jsonOk({
      items: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return jsonError(err, request);
  }
}
