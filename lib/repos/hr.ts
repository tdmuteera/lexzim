/**
 * HR staff profiles and contracts (Phase 6 P6-12).
 */
import { and, asc, desc, eq, isNull, ne, or } from "drizzle-orm";
import { AuthError } from "@/lib/auth/types";
import { getDb } from "@/lib/db";
import { hrContracts, hrStaffProfiles, users } from "@/lib/db/schema";
import { jobCategoryImpliesLawyer } from "@/lib/hr/job-categories";
import type { HrContractInput, StaffProfileInput } from "@/lib/hr/validation";
import { allocateEmployeeNumber } from "@/lib/repos/firm-settings";
import { deleteFirmFile } from "@/lib/storage/firm-files";

function profileValuesFromInput(firmId: string, input: StaffProfileInput) {
  return {
    firmId,
    userId: input.userId,
    fullName: input.fullName,
    email: input.email,
    phone: input.phone,
    jobTitle: input.jobTitle,
    jobCategory: input.jobCategory,
    department: input.department,
    employeeNumber: input.employeeNumber,
    idDocumentType: input.idDocumentType,
    idPassport: input.idPassport,
    workLocation: input.workLocation,
    startDate: input.startDate,
    endDate: input.endDate,
    emergencyContactName: input.emergencyContactName,
    emergencyContactPhone: input.emergencyContactPhone,
    nokFullName: input.nokFullName,
    nokRelationship: input.nokRelationship,
    nokPhone1: input.nokPhone1,
    nokPhone2: input.nokPhone2,
    nokAddress: input.nokAddress,
    nokEmail: input.nokEmail,
    nokOccupation: input.nokOccupation,
    nokDeclaredAt: input.nokDeclaredAt,
    nokReceivedAt: input.nokReceivedAt,
    grossSalaryCents: input.grossSalaryCents,
    netSalaryCents: input.netSalaryCents,
    isActive: input.isActive,
    annualLeaveEntitlementDays: input.annualLeaveEntitlementDays,
    notes: input.notes,
    updatedAt: new Date(),
  };
}

async function syncLinkedUserFromProfile(
  firmId: string,
  userId: string | null | undefined,
  input: StaffProfileInput,
) {
  if (!userId) return;
  const db = getDb();
  const patch: {
    fullName?: string;
    jobTitle?: string | null;
    isLawyer?: boolean;
    updatedAt: Date;
  } = { updatedAt: new Date() };
  if (input.fullName) patch.fullName = input.fullName;
  if (input.jobTitle !== undefined) patch.jobTitle = input.jobTitle;
  if (input.markAsLawyer !== null && input.markAsLawyer !== undefined) {
    patch.isLawyer = input.markAsLawyer;
  } else if (jobCategoryImpliesLawyer(input.jobCategory)) {
    patch.isLawyer = true;
  }
  await db
    .update(users)
    .set(patch)
    .where(and(eq(users.firmId, firmId), eq(users.id, userId)));
}

/**
 * Ensure a system login has an HR employee profile (unless test user).
 * Idempotent. Used on Staff create and available for scripts.
 */
export async function ensureEmployeeProfileForUser(input: {
  firmId: string;
  userId: string;
  fullName: string;
  email?: string | null;
  jobTitle?: string | null;
  isTestUser?: boolean;
}) {
  if (input.isTestUser) return null;
  const existing = await getStaffProfileByUserId(input.firmId, input.userId);
  if (existing) return existing.profile;

  const db = getDb();
  const employeeNumber = await allocateEmployeeNumber(input.firmId);
  const rows = await db
    .insert(hrStaffProfiles)
    .values({
      firmId: input.firmId,
      userId: input.userId,
      fullName: input.fullName,
      email: input.email ?? null,
      jobTitle: input.jobTitle ?? null,
      employeeNumber,
      isActive: true,
      updatedAt: new Date(),
    })
    .returning();
  return rows[0] ?? null;
}

/**
 * Idempotent sync: create hr_staff_profiles for any active system-login users
 * in the firm who do not yet have one. Skips test users and directory-only people
 * (isSystemUser = false). Fast: only inserts the missing rows.
 */
export async function ensureStaffProfilesForFirmUsers(firmId: string) {
  const db = getDb();
  const usersWithoutProfiles = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      jobTitle: users.jobTitle,
      isTestUser: users.isTestUser,
    })
    .from(users)
    .leftJoin(
      hrStaffProfiles,
      and(eq(hrStaffProfiles.userId, users.id), eq(hrStaffProfiles.firmId, firmId)),
    )
    .where(
      and(
        eq(users.firmId, firmId),
        eq(users.isActive, true),
        eq(users.isSystemUser, true),
        eq(users.isTestUser, false),
        isNull(hrStaffProfiles.id),
      ),
    );

  for (const u of usersWithoutProfiles) {
    await ensureEmployeeProfileForUser({
      firmId,
      userId: u.id,
      fullName: u.fullName,
      email: u.email,
      jobTitle: u.jobTitle,
      isTestUser: u.isTestUser,
    });
  }
}

export async function listStaffProfiles(
  firmId: string,
  opts?: { activeOnly?: boolean },
) {
  const db = getDb();
  const conditions = [eq(hrStaffProfiles.firmId, firmId)];
  if (opts?.activeOnly) {
    conditions.push(eq(hrStaffProfiles.isActive, true));
  }

  return db
    .select({
      profile: hrStaffProfiles,
      userEmail: users.email,
      userFullName: users.fullName,
      userIsActive: users.isActive,
      userIsLawyer: users.isLawyer,
      userIsSystemUser: users.isSystemUser,
    })
    .from(hrStaffProfiles)
    .leftJoin(users, and(eq(users.id, hrStaffProfiles.userId), eq(users.firmId, firmId)))
    .where(and(...conditions))
    .orderBy(desc(hrStaffProfiles.isActive), asc(hrStaffProfiles.fullName));
}

/** Active employees who do not yet have a LexZim system login. */
export async function listStaffWithoutSystemLogin(firmId: string) {
  const db = getDb();
  return db
    .select({
      profile: hrStaffProfiles,
      userEmail: users.email,
      userFullName: users.fullName,
      userIsActive: users.isActive,
      userIsLawyer: users.isLawyer,
      userIsSystemUser: users.isSystemUser,
    })
    .from(hrStaffProfiles)
    .leftJoin(users, and(eq(users.id, hrStaffProfiles.userId), eq(users.firmId, firmId)))
    .where(
      and(
        eq(hrStaffProfiles.firmId, firmId),
        eq(hrStaffProfiles.isActive, true),
        or(isNull(hrStaffProfiles.userId), eq(users.isSystemUser, false)),
      ),
    )
    .orderBy(asc(hrStaffProfiles.fullName));
}

export async function linkStaffProfileToUser(
  firmId: string,
  profileId: string,
  userId: string,
) {
  await assertUserLinkable(firmId, userId, profileId);
  const db = getDb();
  const rows = await db
    .update(hrStaffProfiles)
    .set({ userId, updatedAt: new Date() })
    .where(and(eq(hrStaffProfiles.firmId, firmId), eq(hrStaffProfiles.id, profileId)))
    .returning();
  if (!rows[0]) {
    throw new AuthError("not_found", "Staff record not found.");
  }
  return rows[0];
}

export async function getStaffProfile(firmId: string, id: string) {
  const db = getDb();
  const rows = await db
    .select({
      profile: hrStaffProfiles,
      userEmail: users.email,
      userFullName: users.fullName,
      userIsActive: users.isActive,
      userIsLawyer: users.isLawyer,
      userIsSystemUser: users.isSystemUser,
    })
    .from(hrStaffProfiles)
    .leftJoin(users, and(eq(users.id, hrStaffProfiles.userId), eq(users.firmId, firmId)))
    .where(and(eq(hrStaffProfiles.firmId, firmId), eq(hrStaffProfiles.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listLinkableUsers(firmId: string) {
  const db = getDb();
  return db
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      isActive: users.isActive,
      isLawyer: users.isLawyer,
      isSystemUser: users.isSystemUser,
      linkedProfileId: hrStaffProfiles.id,
    })
    .from(users)
    .leftJoin(
      hrStaffProfiles,
      and(eq(hrStaffProfiles.userId, users.id), eq(hrStaffProfiles.firmId, firmId)),
    )
    .where(eq(users.firmId, firmId))
    .orderBy(asc(users.fullName));
}

async function assertUserLinkable(firmId: string, userId: string, excludeProfileId?: string) {
  const db = getDb();
  const userRows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.firmId, firmId), eq(users.id, userId)))
    .limit(1);
  if (!userRows[0]) {
    throw new AuthError("validation", "Linked user not found in this firm.");
  }

  const linkRows = await db
    .select({ id: hrStaffProfiles.id })
    .from(hrStaffProfiles)
    .where(
      and(
        eq(hrStaffProfiles.firmId, firmId),
        eq(hrStaffProfiles.userId, userId),
        excludeProfileId ? ne(hrStaffProfiles.id, excludeProfileId) : undefined,
      ),
    )
    .limit(1);
  if (linkRows[0]) {
    throw new AuthError("validation", "This user is already linked to another HR staff record.");
  }
}

export async function getStaffProfileByUserId(firmId: string, userId: string) {
  const db = getDb();
  const rows = await db
    .select({
      profile: hrStaffProfiles,
      userEmail: users.email,
      userFullName: users.fullName,
      userIsActive: users.isActive,
    })
    .from(hrStaffProfiles)
    .leftJoin(users, and(eq(users.id, hrStaffProfiles.userId), eq(users.firmId, firmId)))
    .where(and(eq(hrStaffProfiles.firmId, firmId), eq(hrStaffProfiles.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createStaffProfile(firmId: string, input: StaffProfileInput) {
  if (input.userId) {
    await assertUserLinkable(firmId, input.userId);
  }

  const employeeNumber =
    input.employeeNumber?.trim() || (await allocateEmployeeNumber(firmId));

  const db = getDb();
  const rows = await db
    .insert(hrStaffProfiles)
    .values(profileValuesFromInput(firmId, { ...input, employeeNumber }))
    .returning();
  const row = rows[0]!;
  await syncLinkedUserFromProfile(firmId, row.userId, input);
  return row;
}

export async function updateStaffProfile(
  firmId: string,
  id: string,
  input: StaffProfileInput,
) {
  const existing = await getStaffProfile(firmId, id);
  if (!existing) {
    throw new AuthError("not_found", "Staff record not found.");
  }

  if (input.userId) {
    await assertUserLinkable(firmId, input.userId, id);
  }

  const db = getDb();
  const rows = await db
    .update(hrStaffProfiles)
    .set(profileValuesFromInput(firmId, input))
    .where(and(eq(hrStaffProfiles.firmId, firmId), eq(hrStaffProfiles.id, id)))
    .returning();
  const row = rows[0] ?? null;
  if (row) await syncLinkedUserFromProfile(firmId, row.userId, input);
  return row;
}

export async function archiveStaffProfile(firmId: string, id: string) {
  const existing = await getStaffProfile(firmId, id);
  if (!existing) {
    throw new AuthError("not_found", "Staff record not found.");
  }

  const db = getDb();
  const now = new Date();
  const endDate = existing.profile.endDate ?? now;
  const rows = await db
    .update(hrStaffProfiles)
    .set({ isActive: false, endDate, updatedAt: now })
    .where(and(eq(hrStaffProfiles.firmId, firmId), eq(hrStaffProfiles.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function reactivateStaffProfile(firmId: string, id: string) {
  const existing = await getStaffProfile(firmId, id);
  if (!existing) {
    throw new AuthError("not_found", "Staff record not found.");
  }

  const db = getDb();
  const now = new Date();
  const rows = await db
    .update(hrStaffProfiles)
    .set({ isActive: true, updatedAt: now })
    .where(and(eq(hrStaffProfiles.firmId, firmId), eq(hrStaffProfiles.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteStaffProfile(firmId: string, id: string) {
  const existing = await getStaffProfile(firmId, id);
  if (!existing) {
    throw new AuthError("not_found", "Staff record not found.");
  }

  const contracts = await listHrContracts(firmId, { staffProfileId: id });
  for (const row of contracts) {
    if (row.contract.contractDocumentPath) {
      try {
        await deleteFirmFile(row.contract.contractDocumentPath, firmId);
      } catch {
        /* best effort */
      }
    }
  }

  const db = getDb();
  const rows = await db
    .delete(hrStaffProfiles)
    .where(and(eq(hrStaffProfiles.firmId, firmId), eq(hrStaffProfiles.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function listHrContracts(
  firmId: string,
  opts?: { staffProfileId?: string; status?: string },
) {
  const db = getDb();
  const conditions = [eq(hrContracts.firmId, firmId)];
  if (opts?.staffProfileId) {
    conditions.push(eq(hrContracts.staffProfileId, opts.staffProfileId));
  }
  if (opts?.status) {
    conditions.push(eq(hrContracts.status, opts.status));
  }

  return db
    .select({
      contract: hrContracts,
      staffName: hrStaffProfiles.fullName,
      staffIsActive: hrStaffProfiles.isActive,
    })
    .from(hrContracts)
    .innerJoin(
      hrStaffProfiles,
      and(eq(hrStaffProfiles.id, hrContracts.staffProfileId), eq(hrStaffProfiles.firmId, firmId)),
    )
    .where(and(...conditions))
    .orderBy(desc(hrContracts.startDate), desc(hrContracts.createdAt));
}

export async function getHrContract(firmId: string, id: string) {
  const db = getDb();
  const rows = await db
    .select({
      contract: hrContracts,
      staffName: hrStaffProfiles.fullName,
      staffIsActive: hrStaffProfiles.isActive,
    })
    .from(hrContracts)
    .innerJoin(
      hrStaffProfiles,
      and(eq(hrStaffProfiles.id, hrContracts.staffProfileId), eq(hrStaffProfiles.firmId, firmId)),
    )
    .where(and(eq(hrContracts.firmId, firmId), eq(hrContracts.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createHrContract(firmId: string, input: HrContractInput) {
  const staff = await getStaffProfile(firmId, input.staffProfileId);
  if (!staff) {
    throw new AuthError("validation", "Staff record not found.");
  }

  const db = getDb();
  const rows = await db
    .insert(hrContracts)
    .values({
      firmId,
      staffProfileId: input.staffProfileId,
      title: input.title,
      startDate: input.startDate,
      endDate: input.endDate,
      status: input.status,
      notes: input.notes,
      updatedAt: new Date(),
    })
    .returning();
  return rows[0]!;
}

export async function updateHrContract(
  firmId: string,
  id: string,
  input: HrContractInput,
) {
  const existing = await getHrContract(firmId, id);
  if (!existing) {
    throw new AuthError("not_found", "Contract not found.");
  }

  const staff = await getStaffProfile(firmId, input.staffProfileId);
  if (!staff) {
    throw new AuthError("validation", "Staff record not found.");
  }

  const db = getDb();
  const rows = await db
    .update(hrContracts)
    .set({
      staffProfileId: input.staffProfileId,
      title: input.title,
      startDate: input.startDate,
      endDate: input.endDate,
      status: input.status,
      notes: input.notes,
      updatedAt: new Date(),
    })
    .where(and(eq(hrContracts.firmId, firmId), eq(hrContracts.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteHrContract(firmId: string, id: string) {
  const existing = await getHrContract(firmId, id);
  if (!existing) {
    throw new AuthError("not_found", "Contract not found.");
  }

  if (existing.contract.contractDocumentPath) {
    try {
      await deleteFirmFile(existing.contract.contractDocumentPath, firmId);
    } catch {
      /* best effort */
    }
  }

  const db = getDb();
  const rows = await db
    .delete(hrContracts)
    .where(and(eq(hrContracts.firmId, firmId), eq(hrContracts.id, id)))
    .returning();
  return rows[0] ?? null;
}

export async function setHrContractDocument(
  firmId: string,
  contractId: string,
  fileName: string,
  storagePath: string,
) {
  const db = getDb();
  const rows = await db
    .update(hrContracts)
    .set({
      contractDocumentName: fileName,
      contractDocumentPath: storagePath,
      updatedAt: new Date(),
    })
    .where(and(eq(hrContracts.firmId, firmId), eq(hrContracts.id, contractId)))
    .returning();
  return rows[0] ?? null;
}
