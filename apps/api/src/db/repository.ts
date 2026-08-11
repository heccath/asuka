// Repository générique (SP2-T1) — couche d'accès par-dessus Drizzle.
//
// Toutes les tables du socle partagent les mêmes conventions : PK uuid `id`,
// soft delete `deleted_at`, `updated_at`. Un seul repo par entité suffit —
// il hérite du scopage RLS : les requêtes passent par getDb() → transaction +
// tenant + structure de la requête courante (aucun filtre manuel à écrire).
//
// Règles de la couche (décisions actées — backlog SP2-T1, database-schema §11.4) :
//  - jamais de DELETE physique : softDelete uniquement (throw si pas de
//    colonne deleted_at — table de liaison, pas de suppression silencieuse) ;
//  - findById / list excluent les lignes soft-deletées ;
//  - audit automatique (before/after JSONB) quand `entityType` est fourni —
//    l'écriture est ATOMIQUE à l'opération (même transaction, même connexion).
//
// NOTE typage : les builders Drizzle (select/insert/update) ne s'infèrent pas
// sur une table générique (contrainte `TableLikeHasEmptySelection`), on caste
// donc localement ; la signature publique reste fortement typée (T['$inferSelect']
// / T['$inferInsert']) grâce à la contrainte sur la table concrète.
import { and, asc, eq, isNull, type SQL } from 'drizzle-orm';
import { type AnyPgColumn, type AnyPgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { getTableColumns } from 'drizzle-orm/utils';

import { auditWrite } from './audit.js';
import { getDb } from './context.js';

type Row<T extends AnyPgTable> = T['$inferSelect'];
type NewRow<T extends AnyPgTable> = T['$inferInsert'];

export interface RepositoryOptions {
  /** Nom logique de l'entité pour l'audit (ex. 'clients'). Absent = pas d'audit. */
  entityType?: string;
}

export interface ListOptions {
  where?: SQL | undefined;
  orderBy?: SQL | undefined;
  limit?: number;
  offset?: number;
}

export interface Repository<T extends AnyPgTable> {
  findById(id: string): Promise<Row<T> | undefined>;
  list(opts?: ListOptions): Promise<Row<T>[]>;
  insert(data: NewRow<T>): Promise<Row<T>>;
  update(id: string, data: Partial<NewRow<T>>): Promise<Row<T> | undefined>;
  softDelete(id: string): Promise<Row<T> | undefined>;
}

/**
 * Crée un repository typé pour une table Drizzle.
 *
 * Exemple :
 * ```ts
 * const clientRepo = createRepository(clients, { entityType: 'clients' });
 * const client = await clientRepo.findById(req.params.id); // scopé RLS
 * await clientRepo.softDelete(client.id);                  // deleted_at + audit
 * ```
 */
export function createRepository<T extends AnyPgTable>(
  table: T,
  options: RepositoryOptions = {}
): Repository<T> {
  const config = getTableConfig(table);
  const cols = getTableColumns(table) as Record<string, AnyPgColumn>;

  // Clé primaire — convention du socle : colonne `id` (PK uuid).
  // NB : getTableConfig().primaryKeys ne liste que les PK d'extraConfig, et
  // `isPrimaryKey` n'est pas exposé par getTableColumns → détection par nom.
  // Les tables à PK COMPOSITE (user_groups, tontine_members…) n'ont pas de
  // `id` : findById/update/softDelete seraient faux (repli sur 1 seule colonne)
  // → garde explicite, insert/list restent utilisables.
  const pk =
    cols.id ??
    (config.primaryKeys.length === 1
      ? Object.values(cols).find(c => c.name === config.primaryKeys[0]?.name)
      : undefined);
  const pkName = pk?.name;
  if (!pkName) {
    throw new Error(
      `createRepository : table ${config.name} sans PK unique 'id' — findById/update/softDelete non supportés (PK composite ?)`
    );
  }

  const hasDeletedAt = 'deletedAt' in cols;
  const hasUpdatedAt = 'updatedAt' in cols;
  const deletedAt = hasDeletedAt ? cols.deletedAt : null;
  const updatedAt = hasUpdatedAt ? cols.updatedAt : null;

  // Convention d'action d'audit : `<entité>.<verbe>` (database-schema §11.4,
  // ex. cash_operation.create / kyc.validate) — sans entityType, pas d'audit.
  const audit = async (
    verb: string,
    entityId: string | null,
    before?: unknown,
    after?: unknown
  ): Promise<void> => {
    if (!options.entityType) return;
    await auditWrite({
      action: `${options.entityType}.${verb}`,
      entityType: options.entityType,
      entityId,
      before,
      after,
    });
  };

  return {
    async findById(id: string): Promise<Row<T> | undefined> {
      const rows = (await getDb()
        .select()
        .from(table as never)
        .where(and(eq(pk, id), deletedAt ? isNull(deletedAt) : undefined))
        .limit(1)) as Row<T>[];
      return rows[0];
    },

    async list(opts: ListOptions = {}): Promise<Row<T>[]> {
      const conditions: SQL[] = [];
      if (opts.where) conditions.push(opts.where);
      if (deletedAt) conditions.push(isNull(deletedAt));
      // Le type du builder Drizzle varie à chaque étape du chaînage (Omit<…>)
      // et dépend de la table (inconnue à ce niveau) : builder local non typé,
      // résultat recasté vers Row<T> en sortie — compromis documenté (voir
      // NOTE typage en tête de fichier).
      /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
      let query = getDb()
        .select()
        .from(table as never) as any;
      if (conditions.length) query = query.where(and(...conditions));
      query = opts.orderBy ? query.orderBy(opts.orderBy) : query.orderBy(asc(pk));
      if (opts.limit !== undefined) query = query.limit(opts.limit);
      if (opts.offset !== undefined) query = query.offset(opts.offset);
      /* eslint-enable */
      return (await query) as Row<T>[];
    },

    async insert(data: NewRow<T>): Promise<Row<T>> {
      const rows = (await getDb()
        .insert(table as never)
        .values(data)
        .returning()) as Row<T>[];
      const row = rows[0];
      await audit('create', String(row[pkName]), undefined, row);
      return row;
    },

    async update(id: string, data: Partial<NewRow<T>>): Promise<Row<T> | undefined> {
      const before = await this.findById(id);
      if (!before) return undefined;
      const setData = updatedAt ? { ...data, updatedAt: new Date() } : data;
      const rows = (await getDb()
        .update(table as never)
        .set(setData as NewRow<T>)
        .where(eq(pk, id))
        .returning()) as Row<T>[];
      const row = rows[0];
      await audit('update', id, before, row);
      return row;
    },

    async softDelete(id: string): Promise<Row<T> | undefined> {
      if (!deletedAt) {
        throw new Error(
          `softDelete : la table ${config.name} n'a pas de colonne deleted_at — suppression non autorisée`
        );
      }
      const before = await this.findById(id);
      if (!before) return undefined;
      const rows = (await getDb()
        .update(table as never)
        .set({ deletedAt: new Date() } as NewRow<T>)
        .where(eq(pk, id))
        .returning()) as Row<T>[];
      const row = rows[0];
      await audit('soft_delete', id, before, row);
      return row;
    },
  };
}
