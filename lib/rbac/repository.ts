/**
 * RBAC repository stubs / helpers.
 * EVERY firm-scoped query MUST filter firm_id (users, audit, firm_settings, …).
 */
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { permissions, rolePermissions, roles, userPermissions } from "@/lib/db/schema";
import { AuthError } from "@/lib/auth/types";
import { expandAccessTicks } from "@/lib/rbac/access-ticks";

export async function getRoles() {
  const db = getDb();
  return db.select().from(roles).orderBy(roles.name);
}

export async function getRoleByCode(code: string) {
  const db = getDb();
  const rows = await db.select().from(roles).where(eq(roles.code, code)).limit(1);
  return rows[0] ?? null;
}

export async function getPermissionsForRole(roleId: string) {
  const db = getDb();
  return db
    .select({
      id: permissions.id,
      code: permissions.code,
      name: permissions.name,
      description: permissions.description,
      module: permissions.module,
    })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, roleId));
}

export async function getPermissionCodesForRole(roleId: string): Promise<string[]> {
  const {
    getCachedRolePermissionCodes,
    setCachedRolePermissionCodes,
  } = await import("@/lib/auth/hot-cache");
  const cached = getCachedRolePermissionCodes(roleId);
  if (cached) return cached;
  const rows = await getPermissionsForRole(roleId);
  const codes = rows.map((r) => r.code);
  setCachedRolePermissionCodes(roleId, codes);
  return codes;
}

function withProtectedMp(roleCode: string, codes: string[]): string[] {
  if (roleCode !== "managing_partner") return codes;
  const set = new Set(codes);
  set.add("users.manage");
  set.add("dashboard.view");
  set.add("clients.delete");
  set.add("clients.view_all");
  set.add("matters.view_all");
  set.add("knowledge.reports.view");
  set.add("knowledge.reports.manage");
  set.add("finance.view_all_client_accounts");
  set.add("finance.payments.view");
  set.add("finance.payments.create");
  set.add("finance.requisitions.view");
  set.add("finance.requisitions.request");
  set.add("finance.requisitions.approve");
  set.add("finance.requisitions.pay");
  set.add("finance.commission.view");
  set.add("finance.commission.configure");
  set.add("finance.proforma.delete");
  set.add("users.activity.view");
  set.add("invoice.approve");
  set.add("leave.approve");
  set.add("payroll.advance.approve");
  return [...set];
}

/**
 * Anyone with the Finance desk tick also gets the Phase 11 tabs for receipts,
 * requesting money, and commission. Approval and payment of requisitions stay
 * separate rights, so opening those tabs does not subscribe someone to approval emails.
 */
function withFinanceDeskPhase11(codes: string[]): string[] {
  const set = new Set(codes);
  if (!set.has("finance.view") && !set.has("finance.payments.view")) {
    return codes;
  }
  set.add("finance.payments.view");
  set.add("finance.payments.create");
  set.add("finance.requisitions.view");
  set.add("finance.requisitions.request");
  set.add("finance.commission.view");
  return [...set];
}

/** Training / event reports: anyone with a dashboard can view and upload. */
function withKnowledgeReportsForEveryone(codes: string[]): string[] {
  const set = new Set(codes);
  if (!set.has("dashboard.view") && !set.has("knowledge.reports.view")) {
    return codes;
  }
  set.add("knowledge.reports.view");
  set.add("knowledge.reports.manage");
  return [...set];
}

/**
 * Practice staff get self-service leave/advances without full HR.
 * Lawyers also get my-clients finance (invoices / payments / debtors).
 */
function withPracticeSelfService(roleCode: string, codes: string[]): string[] {
  const practice = new Set([
    "senior_associate",
    "junior_associate",
    "secretary",
  ]);
  if (!practice.has(roleCode)) return codes;
  const set = new Set(codes);
  if (set.has("dashboard.view")) {
    set.add("hr.leave.request");
    set.add("hr.advances.request");
  }
  if (
    (roleCode === "senior_associate" || roleCode === "junior_associate") &&
    set.has("matters.view")
  ) {
    set.add("billing.my_clients.view");
  }
  return [...set];
}

/**
 * Per-person grants if any rows exist; otherwise the role matrix.
 * Managing Partner role always keeps users.manage and dashboard.view.
 */
export async function getEffectivePermissionCodes(input: {
  userId: string;
  roleId: string;
  roleCode: string;
  firmId: string;
  /** Default true. Set false when editing per-person ticks (exclude overlay). */
  includeDelegations?: boolean;
}): Promise<string[]> {
  const {
    getCachedUserPermissionCodes,
    setCachedUserPermissionCodes,
  } = await import("@/lib/auth/hot-cache");
  const cached = getCachedUserPermissionCodes(input.userId);
  let base: string[];
  if (cached !== undefined) {
    if (cached === null) {
      const roleCodes = await getPermissionCodesForRole(input.roleId);
      base = withProtectedMp(input.roleCode, roleCodes);
    } else {
      base = withProtectedMp(input.roleCode, expandAccessTicks(cached));
    }
  } else {
    const db = getDb();
    const rows = await db
      .select({ code: permissions.code })
      .from(userPermissions)
      .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
      .where(eq(userPermissions.userId, input.userId));

    if (rows.length === 0) {
      setCachedUserPermissionCodes(input.userId, null);
      const roleCodes = await getPermissionCodesForRole(input.roleId);
      base = withProtectedMp(input.roleCode, roleCodes);
    } else {
      const codes = rows.map((r) => r.code);
      setCachedUserPermissionCodes(input.userId, codes);
      base = withProtectedMp(input.roleCode, expandAccessTicks(codes));
    }
  }

  base = withPracticeSelfService(
    input.roleCode,
    withKnowledgeReportsForEveryone(withFinanceDeskPhase11(base)),
  );

  if (input.includeDelegations === false) return base;

  const { listActiveDelegationCapabilities } = await import("@/lib/rbac/delegation");
  const delegated = await listActiveDelegationCapabilities(input.firmId, input.userId);
  if (delegated.length === 0) return base;
  return withPracticeSelfService(
    input.roleCode,
    withKnowledgeReportsForEveryone(
      withFinanceDeskPhase11([...new Set([...base, ...delegated])]),
    ),
  );
}

export async function replaceUserPermissionCodes(input: {
  userId: string;
  firmId: string;
  codes: string[];
  actorUserId: string;
  targetRoleCode: string;
}): Promise<string[]> {
  const unique = [...new Set(input.codes.map((c) => c.trim()).filter(Boolean))];
  const isProtectedMp = input.targetRoleCode === "managing_partner";
  const isSelf = input.actorUserId === input.userId;
  if ((isProtectedMp || isSelf) && !unique.includes("users.manage")) {
    throw new AuthError(
      "validation",
      isSelf
        ? "You cannot remove your own User access tick (users.manage)."
        : "The Managing Partner must keep User access (users.manage).",
    );
  }
  if (isProtectedMp && !unique.includes("dashboard.view")) {
    unique.push("dashboard.view");
  }
  if (isProtectedMp && !unique.includes("clients.delete")) {
    unique.push("clients.delete");
  }
  if (isProtectedMp && !unique.includes("clients.view_all")) {
    unique.push("clients.view_all");
  }
  if (isProtectedMp && !unique.includes("matters.view_all")) {
    unique.push("matters.view_all");
  }
  if (isProtectedMp && !unique.includes("finance.view_all_client_accounts")) {
    unique.push("finance.view_all_client_accounts");
  }
  if (isProtectedMp && !unique.includes("users.activity.view")) {
    unique.push("users.activity.view");
  }

  const db = getDb();
  const permRows =
    unique.length === 0
      ? []
      : await db
          .select({ id: permissions.id, code: permissions.code })
          .from(permissions)
          .where(inArray(permissions.code, unique));

  const found = new Set(permRows.map((p) => p.code));
  const missing = unique.filter((c) => !found.has(c));
  if (missing.length) {
    throw new AuthError("validation", `Unknown permission: ${missing.join(", ")}.`);
  }

  await db
    .delete(userPermissions)
    .where(
      and(eq(userPermissions.userId, input.userId), eq(userPermissions.firmId, input.firmId)),
    );

  if (permRows.length) {
    await db.insert(userPermissions).values(
      permRows.map((p) => ({
        userId: input.userId,
        permissionId: p.id,
        firmId: input.firmId,
      })),
    );
  }

  const { clearCachedUserPermissionCodes } = await import("@/lib/auth/hot-cache");
  clearCachedUserPermissionCodes(input.userId);
  return permRows.map((p) => p.code);
}

export async function copyRolePermissionsToUser(userId: string, firmId: string, roleId: string) {
  const db = getDb();
  const rows = await db
    .select({ permissionId: rolePermissions.permissionId })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, roleId));
  if (!rows.length) return;
  await db.insert(userPermissions).values(
    rows.map((r) => ({
      userId,
      permissionId: r.permissionId,
      firmId,
    })),
  );
  const { clearCachedUserPermissionCodes } = await import("@/lib/auth/hot-cache");
  clearCachedUserPermissionCodes(userId);
}
