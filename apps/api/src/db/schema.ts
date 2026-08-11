// Schéma Drizzle (tables cœur, Phase 0) — correspond au DDL packages/database.
// Les types d'enum reprennent EXACTEMENT les noms PostgreSQL (migrations/0001).
import {
  boolean,
  char,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  timestamp,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// --- Enums PostgreSQL (noms alignés sur le DDL) ------------------------------
export const tenantStatus = pgEnum('tenant_status', ['essai', 'actif', 'suspendu', 'sortie']);
export const structureType = pgEnum('structure_type', ['siege', 'agence', 'point_de_service']);
export const userLevel = pgEnum('user_level', [
  'plateforme',
  'operateur',
  'organisation',
  'client',
]);
export const userStatus = pgEnum('user_status', ['actif', 'desactive', 'suspendu']);
export const entityStatus = pgEnum('entity_status', [
  'prospect',
  'prospect_qualifie',
  'client',
  'cloture',
  'refuse',
]);
export const kycStatus = pgEnum('kyc_status', [
  'a_valider',
  'valide',
  'pieces_demandees',
  'bloque',
]);
export const productType = pgEnum('product_type', [
  'credit_individuel',
  'credit_groupe',
  'credit_micro_entreprise',
  'epargne',
  'tontine',
  'compose',
]);
export const productStatus = pgEnum('product_status', ['actif', 'suspendu', 'archive']);

// --- Domaine 1 — Plateforme --------------------------------------------------
export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: varchar('name', { length: 120 }).notNull(),
  country: char('country', { length: 2 }).notNull(),
  baseCurrency: char('base_currency', { length: 3 }).notNull(),
  status: tenantStatus('status').notNull().default('essai'),
  config: jsonb('config').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
});

// --- Domaine 2 — Organisation & accès ---------------------------------------
export const structures = pgTable(
  'structures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    parentId: uuid('parent_id').references((): AnyPgColumn => structures.id),
    type: structureType('type').notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    zone: varchar('zone', { length: 80 }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  table => [index('idx_structures_tenant').on(table.tenantId)]
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id), // NULL = super admin plateforme
    structureId: uuid('structure_id').references(() => structures.id),
    level: userLevel('level').notNull(),
    email: varchar('email', { length: 160 }),
    phone: varchar('phone', { length: 20 }),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    status: userStatus('status').notNull().default('actif'),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    failedAttempts: smallint('failed_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  table => [index('idx_users_tenant').on(table.tenantId)]
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenJti: varchar('token_jti', { length: 64 }).notNull().unique(),
    ip: varchar('ip', { length: 45 }),
    userAgent: varchar('user_agent', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
  },
  table => [index('idx_user_sessions_user').on(table.userId)]
);

export const roles = pgTable(
  'roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id), // NULL = rôles plateforme (templates)
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    isTemplate: boolean('is_template').notNull().default(false),
    parentId: uuid('parent_id').references((): AnyPgColumn => roles.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [uniqueIndex('uq_roles_tenant_code').on(table.tenantId, table.code)]
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    module: varchar('module', { length: 80 }).notNull(),
    action: varchar('action', { length: 40 }).notNull(),
  },
  table => [index('idx_role_permissions_role').on(table.roleId)]
);

export const permissionGroups = pgTable('permission_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').references(() => tenants.id),
  name: varchar('name', { length: 120 }).notNull(),
});

export const userGroups = pgTable(
  'user_groups',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id')
      .notNull()
      .references(() => permissionGroups.id, { onDelete: 'cascade' }),
  },
  table => [primaryKey({ columns: [table.userId, table.groupId] })]
);

// --- Domaine 3 — Clients (table unique prospect → client) --------------------
export const clients = pgTable(
  'clients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    structureId: uuid('structure_id')
      .notNull()
      .references(() => structures.id),
    type: varchar('type', { length: 20 }).notNull().default('personne_physique'),
    firstName: varchar('first_name', { length: 80 }),
    lastName: varchar('last_name', { length: 80 }),
    legalName: varchar('legal_name', { length: 160 }),
    phone: varchar('phone', { length: 20 }),
    email: varchar('email', { length: 160 }),
    status: entityStatus('status').notNull().default('prospect'),
    kycStatus: kycStatus('kyc_status').notNull().default('a_valider'),
    kycValidatedAt: timestamp('kyc_validated_at', { withTimezone: true, mode: 'date' }),
    amlCheckedAt: timestamp('aml_checked_at', { withTimezone: true, mode: 'date' }),
    relationshipEnd: date('relationship_end', { mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  table => [
    index('idx_clients_tenant').on(table.tenantId),
    index('idx_clients_structure').on(table.structureId),
  ]
);

// --- Domaine 4 — Produits (cœur, complété en Phase 1) ------------------------
export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    type: productType('type').notNull(),
    currencies: text('currencies').array().notNull().default(['XOF']),
    status: productStatus('status').notNull().default('actif'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_products_tenant_code').on(table.tenantId, table.code)]
);
