/**
 * Firm-admin permanent delete for clients with no money history.
 * Clients with trust ledger or fee payments must stay archived only.
 */
import "server-only";

import { and, count, eq, inArray } from "drizzle-orm";
import { AuthError } from "@/lib/auth/types";
import { clientDisplayName } from "@/lib/clients/display";
import { getDb } from "@/lib/db";
import {
  clients,
  documents,
  feePayments,
  invoiceLines,
  invoices,
  matters,
  quotationLines,
  quotations,
  trustLedgerEntries,
} from "@/lib/db/schema";

export async function permanentlyDeleteClient(firmId: string, clientId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(clients)
    .where(and(eq(clients.firmId, firmId), eq(clients.id, clientId)))
    .limit(1);
  const client = rows[0];
  if (!client) {
    throw new AuthError("not_found", "Client not found.");
  }
  if (!client.archivedAt) {
    throw new AuthError(
      "validation",
      "Archive the client first, then use Delete permanently.",
    );
  }

  const matterIds = (
    await db
      .select({ id: matters.id })
      .from(matters)
      .where(and(eq(matters.firmId, firmId), eq(matters.clientId, clientId)))
  ).map((m) => m.id);

  const byClient = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.firmId, firmId), eq(invoices.clientId, clientId)));
  const byMatter =
    matterIds.length > 0
      ? await db
          .select({ id: invoices.id })
          .from(invoices)
          .where(and(eq(invoices.firmId, firmId), inArray(invoices.matterId, matterIds)))
      : [];
  const allInvoiceIds = [...new Set([...byClient, ...byMatter].map((r) => r.id))];

  const [payCount] = allInvoiceIds.length
    ? await db
        .select({ n: count() })
        .from(feePayments)
        .where(
          and(eq(feePayments.firmId, firmId), inArray(feePayments.invoiceId, allInvoiceIds)),
        )
    : [{ n: 0 }];

  const [trustCount] = await db
    .select({ n: count() })
    .from(trustLedgerEntries)
    .where(
      and(eq(trustLedgerEntries.firmId, firmId), eq(trustLedgerEntries.clientId, clientId)),
    );

  if (Number(payCount?.n ?? 0) > 0 || Number(trustCount?.n ?? 0) > 0) {
    throw new AuthError(
      "validation",
      "This client has trust ledger or fee payment history. Keep them archived; permanent delete is blocked to protect financial records.",
    );
  }

  const quoteIds = (
    await db
      .select({ id: quotations.id })
      .from(quotations)
      .where(and(eq(quotations.firmId, firmId), eq(quotations.clientId, clientId)))
  ).map((q) => q.id);

  await db.transaction(async (tx) => {
    if (quoteIds.length > 0) {
      await tx
        .delete(quotationLines)
        .where(
          and(eq(quotationLines.firmId, firmId), inArray(quotationLines.quotationId, quoteIds)),
        );
      await tx
        .delete(quotations)
        .where(and(eq(quotations.firmId, firmId), inArray(quotations.id, quoteIds)));
    }

    if (allInvoiceIds.length > 0) {
      await tx
        .delete(invoiceLines)
        .where(
          and(eq(invoiceLines.firmId, firmId), inArray(invoiceLines.invoiceId, allInvoiceIds)),
        );
      await tx
        .delete(invoices)
        .where(and(eq(invoices.firmId, firmId), inArray(invoices.id, allInvoiceIds)));
    }

    await tx
      .delete(documents)
      .where(and(eq(documents.firmId, firmId), eq(documents.clientId, clientId)));

    await tx.delete(clients).where(and(eq(clients.firmId, firmId), eq(clients.id, clientId)));
  });

  return {
    id: clientId,
    displayName: clientDisplayName(client),
    clientNumber: client.clientNumber,
  };
}
