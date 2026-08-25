// Service Imports de migration initiale (SP17 — US-P-10, integrations.md §6) :
//  - import tracé (import_jobs) ;
//  - contrôle qualité ligne à ligne ;
//  - types supportés en v1 : clients.
//
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';

export type ImportType = 'clients';

export interface ParsedRow {
  rowNumber: number;
  data: Record<string, string>;
}

export interface ImportResult {
  jobId: string;
  status: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  importedRows: number;
}

const REQUIRED_CLIENT_COLUMNS = ['first_name', 'last_name', 'phone'];

/** Parse un CSV simple (délimiteur ; ou ,) avec en-têtes. Gère les guillemets. */
export function parseCsv(text: string): ParsedRow[] {
  const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) throw new HttpError('Fichier vide : en-têtes + au moins une ligne attendus.', 400, 'bad_request');
  const delimiter = lines[0].includes(';') ? ';' : ',';
  const header = splitCsvLine(lines[0], delimiter);
  return lines.slice(1).map((line, i) => {
    const cells = splitCsvLine(line, delimiter);
    const data: Record<string, string> = {};
    header.forEach((col, idx) => {
      data[col.trim()] = (cells[idx] ?? '').trim();
    });
    return { rowNumber: i + 2, data };
  });
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === delimiter && !quoted) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

interface RowError {
  column?: string;
  message: string;
}

function validateClientRow(row: ParsedRow): RowError[] {
  const errors: RowError[] = [];
  const d = row.data;
  for (const col of REQUIRED_CLIENT_COLUMNS) {
    if (!d[col]) errors.push({ column: col, message: 'Colonne requise manquante.' });
  }
  if (d.phone && !/^\+?[0-9]{6,15}$/.test(d.phone)) {
    errors.push({ column: 'phone', message: `Téléphone invalide : « ${d.phone} ».` });
  }
  if (!d.first_name && !d.last_name && !d.legal_name) {
    errors.push({ column: 'first_name', message: 'Nom requis (prénom/nom ou raison sociale).' });
  }
  return errors;
}

/**
 * Importe les clients d'un fichier CSV (migration initiale — US-P-10).
 */
export async function importClients(input: {
  filename: string;
  content: string;
  structureId: string;
  actor: string;
}): Promise<ImportResult> {
  const prisma = getPrisma();
  const db = getDb();

  // SQL function RLS — doit passer par Drizzle
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)).rows[0]
    ?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');

  const rows = parseCsv(input.content);

  const job = await prisma.importJob.create({
    data: {
      tenantId,
      importType: 'clients',
      filename: input.filename,
      status: 'en_cours',
      totalRows: rows.length,
      createdBy: input.actor,
    },
    select: { id: true },
  });

  const errors: { rowNumber: number; column?: string; message: string; rawRow: ParsedRow['data'] }[] = [];
  const valid: ParsedRow[] = [];

  for (const row of rows) {
    const rowErrors = validateClientRow(row);
    if (rowErrors.length > 0) {
      errors.push(...rowErrors.map(e => ({ rowNumber: row.rowNumber, column: e.column, message: e.message, rawRow: row.data })));
    } else {
      valid.push(row);
    }
  }

  let imported = 0;
  if (valid.length > 0) {
    try {
      await prisma.client.createMany({
        data: valid.map(row => ({
          tenantId,
          structureId: input.structureId,
          type: row.data.type === 'personne_morale' ? 'personne_morale' : 'personne_physique',
          firstName: row.data.first_name || null,
          lastName: row.data.last_name || null,
          legalName: row.data.legal_name || null,
          phone: row.data.phone || null,
          email: row.data.email || null,
          status: 'prospect',
          kycStatus: 'a_valider',
          createdBy: input.actor,
        })),
      });
      imported = valid.length;
    } catch (err) {
      const cause = err as { cause?: { message?: string } };
      const message = cause.cause?.message ?? (err as Error).message;
      await prisma.importJob.update({
        where: { id: job.id },
        data: {
          status: 'echec',
          validRows: 0,
          importedRows: 0,
          report: {
            summary: `Import annulé — erreur base de données : ${message}`,
            errorsCount: 0,
            sampleErrors: [],
          },
          finishedAt: new Date(),
        },
      });
      throw err;
    }
  }

  if (errors.length > 0) {
    await prisma.importError.createMany({
      data: errors.map(e => ({
        importJobId: job.id,
        rowNumber: e.rowNumber,
        columnName: e.column ?? null,
        message: e.message,
        rawRow: e.rawRow as never,
      })),
    });
  }

  const status = imported === rows.length ? 'termine' : imported > 0 ? 'partiel' : 'echec';
  await prisma.importJob.update({
    where: { id: job.id },
    data: {
      status,
      validRows: valid.length,
      errorRows: errors.length,
      importedRows: imported,
      report: {
        summary:
          status === 'termine'
            ? `Import réussi : ${imported}/${rows.length} lignes.`
            : status === 'partiel'
              ? `Import partiel : ${imported} lignes importées, ${errors.length} en erreur (rapport fourni).`
              : `Import refusé : aucune ligne valide (${errors.length} erreurs).`,
        errorsCount: errors.length,
        sampleErrors: errors.slice(0, 5).map(e => ({ row: e.rowNumber, column: e.column, message: e.message })),
      },
      finishedAt: new Date(),
    },
  });

  await auditWrite({
    action: 'imports.clients',
    entityType: 'import_jobs',
    entityId: job.id,
    after: { filename: input.filename, total: rows.length, imported, errors: errors.length },
  });

  return {
    jobId: job.id,
    status,
    totalRows: rows.length,
    validRows: valid.length,
    errorRows: errors.length,
    importedRows: imported,
  };
}

/** Liste des imports du tenant (traçabilité US-P-10). */
export async function listImports(): Promise<unknown[]> {
  const prisma = getPrisma();
  return prisma.importJob.findMany({
    orderBy: { createdAt: 'desc' },
  });
}

/** Détail d'un import + ses erreurs (rapport de contrôle qualité). */
export async function getImportDetail(jobId: string): Promise<{ job: unknown; errors: unknown[] }> {
  const prisma = getPrisma();
  const job = await prisma.importJob.findFirst({ where: { id: jobId } });
  if (!job) throw new HttpError('Import introuvable.', 404, 'not_found');
  const errors = await prisma.importError.findMany({
    where: { importJobId: jobId },
    orderBy: { rowNumber: 'asc' },
  });
  return { job, errors };
}
