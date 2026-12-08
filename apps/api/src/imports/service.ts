// Service Imports de migration initiale (SP17 — US-P-10, integrations.md §6) :
//  - import tracé (import_jobs) ;
//  - contrôle qualité ligne à ligne ;
//  - types supportés en v1 : clients.
//
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.

import { sql } from 'drizzle-orm';

import { normalizePhone } from '../common/phone.js';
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
  if (lines.length < 2)
    throw new HttpError(
      'Fichier vide : en-têtes + au moins une ligne attendus.',
      400,
      'bad_request'
    );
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
  if (d.phone && !normalizePhone(d.phone)) {
    errors.push({ column: 'phone', message: `Téléphone invalide : « ${d.phone} ».` });
  }
  if (!d.first_name && !d.last_name && !d.legal_name) {
    errors.push({ column: 'first_name', message: 'Nom requis (prénom/nom ou raison sociale).' });
  }
  return errors;
}

/** Plafond de lignes par import (garde-fou : un fichier plus gros se découpe). */
export const MAX_IMPORT_ROWS = 10_000;

export interface RowErrorEntry {
  rowNumber: number;
  column?: string;
  message: string;
  rawRow: ParsedRow['data'];
}

/**
 * Contrôle qualité ligne à ligne : règles de colonnes + doublons de téléphone
 * (dans le fichier ET avec les clients déjà en base). Sans ces doublons, la
 * contrainte d'unicité `clients_phone_key` faisait échouer TOUT l'import.
 * Partagé par l'aperçu et l'import : ce que l'aperçu annonce est ce qui sera fait.
 */
export async function classifyClientRows(
  rows: ParsedRow[]
): Promise<{ errors: RowErrorEntry[]; valid: ParsedRow[] }> {
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new HttpError(
      `Fichier trop volumineux : ${rows.length} lignes (maximum ${MAX_IMPORT_ROWS}). Découpez-le.`,
      400,
      'bad_request'
    );
  }
  const errors: RowErrorEntry[] = [];
  const candidates: ParsedRow[] = [];
  for (const row of rows) {
    const rowErrors = validateClientRow(row);
    if (rowErrors.length > 0) {
      errors.push(
        ...rowErrors.map(e => ({
          rowNumber: row.rowNumber,
          column: e.column,
          message: e.message,
          rawRow: row.data,
        }))
      );
    } else {
      candidates.push(row);
    }
  }

  // Doublons dans le fichier : la première occurrence gagne.
  const seen = new Map<string, number>();
  const unique: ParsedRow[] = [];
  for (const row of candidates) {
    const phone = normalizePhone(row.data.phone) ?? row.data.phone;
    const first = seen.get(phone);
    if (first !== undefined) {
      errors.push({
        rowNumber: row.rowNumber,
        column: 'phone',
        message: `Téléphone en doublon dans le fichier (déjà ligne ${first}).`,
        rawRow: row.data,
      });
    } else {
      seen.set(phone, row.rowNumber);
      unique.push(row);
    }
  }

  // Doublons avec les clients existants.
  let valid = unique;
  if (unique.length > 0) {
    const prisma = getPrisma();
    const existing = await prisma.client.findMany({
      where: {
        deletedAt: null,
        phone: { in: unique.map(r => normalizePhone(r.data.phone) ?? r.data.phone) },
      },
      select: { phone: true },
    });
    const taken = new Set(existing.map(c => c.phone));
    valid = [];
    for (const row of unique) {
      const phone = normalizePhone(row.data.phone) ?? row.data.phone;
      if (taken.has(phone)) {
        errors.push({
          rowNumber: row.rowNumber,
          column: 'phone',
          message: `Téléphone déjà utilisé par un client existant : « ${row.data.phone} ».`,
          rawRow: row.data,
        });
      } else {
        valid.push(row);
      }
    }
  }
  errors.sort((a, b) => a.rowNumber - b.rowNumber);
  return { errors, valid };
}

export interface ImportPreview {
  columns: string[];
  missingColumns: string[];
  totalRows: number;
  validRows: number;
  errorRows: number;
  errors: { row: number; column?: string; message: string }[];
  errorsTruncated: boolean;
  sample: Record<string, string>[];
}

/** Aperçu d'un import SANS rien écrire : colonnes, lignes valides, erreurs ligne à ligne. */
export async function previewClientsImport(content: string): Promise<ImportPreview> {
  const rows = parseCsv(content);
  const columns = Object.keys(rows[0]?.data ?? {});
  const missingColumns = REQUIRED_CLIENT_COLUMNS.filter(c => !columns.includes(c));
  const { errors, valid } = await classifyClientRows(rows);
  const errorRowNumbers = new Set(errors.map(e => e.rowNumber));
  return {
    columns,
    missingColumns,
    totalRows: rows.length,
    validRows: valid.length,
    errorRows: errorRowNumbers.size,
    errors: errors
      .slice(0, 200)
      .map(e => ({ row: e.rowNumber, column: e.column, message: e.message })),
    errorsTruncated: errors.length > 200,
    sample: rows.slice(0, 5).map(r => r.data),
  };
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

  // Opérateur unique : plus de résolution de tenant (migration 0052).
  const rows = parseCsv(input.content);
  // Avant de créer le job : un fichier refusé (trop gros) ne laisse pas d'import orphelin.
  const { errors, valid } = await classifyClientRows(rows);

  const job = await prisma.importJob.create({
    data: {
      importType: 'clients',
      filename: input.filename,
      status: 'en_cours',
      totalRows: rows.length,
      structureId: input.structureId,
      createdBy: input.actor,
    },
    select: { id: true },
  });

  let imported = 0;
  if (valid.length > 0) {
    try {
      // Référence lisible par ligne, distincte de l'UUID interne (migration
      // 0120) — `createMany` ne peut pas appeler `nextval()` par ligne, donc
      // on tire un lot de numéros en une seule requête avant l'insertion.
      const seqRows = await getDb().execute<{ n: string }>(sql`
        SELECT nextval('client_no_seq')::text AS n FROM generate_series(1, ${valid.length})
      `);
      await prisma.client.createMany({
        data: valid.map((row, i) => ({
          clientNo: `CL-${String(seqRows.rows[i].n).padStart(8, '0')}`,
          structureId: input.structureId,
          type: row.data.type === 'personne_morale' ? 'personne_morale' : 'personne_physique',
          firstName: row.data.first_name || null,
          lastName: row.data.last_name || null,
          legalName: row.data.legal_name || null,
          phone: row.data.phone ? normalizePhone(row.data.phone) : null,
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
        sampleErrors: errors
          .slice(0, 5)
          .map(e => ({ row: e.rowNumber, column: e.column, message: e.message })),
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
/** BUG B27 (campagne de recette) : `import_jobs` est lu via Prisma, qui ne
 *  voit JAMAIS le contexte RLS posé par le middleware (voir db/prisma-
 *  client.ts) — la policy posée en migration 0116 ne protège donc rien sur
 *  ce chemin précis. Le filtrage par agence doit être fait explicitement
 *  ici, en lisant la visibilité de l'acteur via `getDb()` (Drizzle, qui lui
 *  porte bien le contexte RLS), puis en l'appliquant à la requête Prisma —
 *  même idiome que `structures/service.ts` (`app_current_structure() IS
 *  NULL` = acteur non restreint). */
async function visibleStructureIds(): Promise<string[] | null> {
  const rows = await getDb().execute<{ unrestricted: boolean; visible: string[] | null }>(sql`
    SELECT (app_current_structure() IS NULL) AS unrestricted, app_visible_structures() AS visible
  `);
  const row = rows.rows[0];
  if (!row || row.unrestricted) return null;
  return row.visible ?? [];
}

export async function listImports(): Promise<unknown[]> {
  const prisma = getPrisma();
  const visible = await visibleStructureIds();
  return prisma.importJob.findMany({
    where: visible ? { OR: [{ structureId: { in: visible } }, { structureId: null }] } : undefined,
    orderBy: { createdAt: 'desc' },
  });
}

/** Détail d'un import + ses erreurs (rapport de contrôle qualité). */
export async function getImportDetail(jobId: string): Promise<{ job: unknown; errors: unknown[] }> {
  const prisma = getPrisma();
  const visible = await visibleStructureIds();
  const job = await prisma.importJob.findFirst({
    where: visible
      ? { id: jobId, OR: [{ structureId: { in: visible } }, { structureId: null }] }
      : { id: jobId },
  });
  if (!job) throw new HttpError('Import introuvable.', 404, 'not_found');
  const errors = await prisma.importError.findMany({
    where: { importJobId: jobId },
    orderBy: { rowNumber: 'asc' },
  });
  return { job, errors };
}
