// Schéma Drizzle (tables cœur, Phase 0) — correspond au DDL packages/database.
// Les types d'enum reprennent EXACTEMENT les noms PostgreSQL (migrations/0001).
import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// --- Enums PostgreSQL (noms alignés sur le DDL) ------------------------------
// Renommé en 0062 : l'enum s'appelait `tenant_status` avant l'abandon du
// multi-tenant, mais il est porté par `operator.status` (opérateur unique).
export const operatorStatus = pgEnum('operator_status', ['essai', 'actif', 'suspendu', 'sortie']);
export const structureType = pgEnum('structure_type', ['siege', 'agence', 'point_de_service']);
export const userLevel = pgEnum('user_level', [
  'plateforme',
  'operateur',
  'organisation',
  'client',
]);
export const userStatus = pgEnum('user_status', [
  'actif',
  'en_attente',
  'desactive',
  'suspendu',
  'refusee',
]);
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
  'refuse',
]);
export const amlStatus = pgEnum('aml_status', ['ok', 'gel', 'vigilance_renforcee', 'ppe']);
export const productType = pgEnum('product_type', [
  'credit_individuel',
  'credit_groupe',
  'credit_micro_entreprise',
  'epargne',
  'tontine',
  'compose',
]);
export const productStatus = pgEnum('product_status', ['actif', 'suspendu', 'archive']);

// --- Domaine 1 — Opérateur ---------------------------------------------------
// Opérateur UNIQUE de la plateforme (migration 0052, ADR-007). La table ne
// contient qu'une ligne : elle porte l'identité, la devise, le branding et la
// configuration. L'index `operator_singleton_idx` interdit une seconde ligne.
export const operator = pgTable('operator', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: varchar('name', { length: 120 }).notNull(),
  country: char('country', { length: 2 }).notNull(),
  baseCurrency: char('base_currency', { length: 3 }).notNull(),
  status: operatorStatus('status').notNull().default('essai'),
  // Identité & légal (0046)
  legalName: varchar('legal_name', { length: 160 }),
  sigle: varchar('sigle', { length: 40 }),
  registrationNumber: varchar('registration_number', { length: 60 }),
  taxId: varchar('tax_id', { length: 40 }),
  licenseNumber: varchar('license_number', { length: 60 }),
  licenseDate: date('license_date', { mode: 'date' }),
  incorporationDate: date('incorporation_date', { mode: 'date' }),
  // Contact & adresse (0046)
  headquartersAddress: text('headquarters_address'),
  city: varchar('city', { length: 80 }),
  region: varchar('region', { length: 80 }),
  postalCode: varchar('postal_code', { length: 20 }),
  contactPhone: varchar('contact_phone', { length: 40 }),
  contactEmail: varchar('contact_email', { length: 160 }),
  website: varchar('website', { length: 160 }),
  directorName: varchar('director_name', { length: 120 }),
  directorEmail: varchar('director_email', { length: 160 }),
  // Branding (0046)
  displayName: varchar('display_name', { length: 120 }),
  logoUrl: varchar('logo_url', { length: 255 }),
  logoDarkUrl: varchar('logo_dark_url', { length: 255 }),
  faviconUrl: varchar('favicon_url', { length: 255 }),
  primaryColor: varchar('primary_color', { length: 7 }),
  secondaryColor: varchar('secondary_color', { length: 7 }),
  config: jsonb('config').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
});

// --- Domaine 2 — Organisation & accès ---------------------------------------
export const structures = pgTable('structures', {
  id: uuid('id').primaryKey().defaultRandom(),
  parentId: uuid('parent_id').references((): AnyPgColumn => structures.id),
  type: structureType('type').notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  zone: varchar('zone', { length: 80 }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  structureId: uuid('structure_id').references(() => structures.id),
  level: userLevel('level').notNull(),
  email: varchar('email', { length: 160 }),
  phone: varchar('phone', { length: 20 }),
  firstName: varchar('first_name', { length: 80 }),
  lastName: varchar('last_name', { length: 80 }),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  inviteToken: varchar('invite_token', { length: 64 }),
  inviteExpiresAt: timestamp('invite_expires_at', { withTimezone: true, mode: 'date' }),
  status: userStatus('status').notNull().default('actif'),
  statusMotif: text('status_motif'),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  failedAttempts: smallint('failed_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  // Sous-utilisateurs (fin-C1, phase 4) : auto-référence, anti-cycle et
  // profondeur maximale imposées en base par un trigger (migration
  // 0104_users_manager.sql), pas seulement côté application.
  managerId: uuid('manager_id').references((): AnyPgColumn => users.id),
});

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

export const roles = pgTable('roles', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 40 }).notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  isTemplate: boolean('is_template').notNull().default(false),
  parentId: uuid('parent_id').references((): AnyPgColumn => roles.id),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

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
    // Référence lisible, distincte de l'UUID interne (migration 0120,
    // séquence client_no_seq, même convention que contract_no/account_no).
    clientNo: varchar('client_no', { length: 40 })
      .notNull()
      .default(sql`('CL-' || lpad(nextval('client_no_seq')::text, 8, '0'))`)
      .unique(),
    // Optionnel — affectation d'agence différée (0038, zone déclarative).
    structureId: uuid('structure_id').references(() => structures.id),
    type: varchar('type', { length: 20 }).notNull().default('personne_physique'),
    firstName: varchar('first_name', { length: 80 }),
    lastName: varchar('last_name', { length: 80 }),
    legalName: varchar('legal_name', { length: 160 }),
    phone: varchar('phone', { length: 20 }),
    email: varchar('email', { length: 160 }),
    status: entityStatus('status').notNull().default('prospect'),
    kycStatus: kycStatus('kyc_status').notNull().default('a_valider'),
    kycValidatedAt: timestamp('kyc_validated_at', { withTimezone: true, mode: 'date' }),
    amlStatus: amlStatus('aml_status').notNull().default('ok'),
    amlCheckedAt: timestamp('aml_checked_at', { withTimezone: true, mode: 'date' }),
    kycRefusalMotif: text('kyc_refusal_motif'),
    onboardingChannel: varchar('onboarding_channel', { length: 20 }).notNull().default('guichet'),
    kycDecidedBy: uuid('kyc_decided_by').references(() => users.id),
    kycDecidedAt: timestamp('kyc_decided_at', { withTimezone: true, mode: 'date' }),
    relationshipEnd: date('relationship_end', { mode: 'date' }),
    anonymizedAt: timestamp('anonymized_at', { withTimezone: true, mode: 'date' }),
    // Phase 7 — préférence de canal pour les notifications qui le concernent
    // (décision crédit, échéance...) ; 'sms' | 'email' | 'les_deux'.
    notificationChannel: varchar('notification_channel', { length: 10 }).notNull().default('sms'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  table => [
    index('idx_clients_structure').on(table.structureId),
    index('idx_clients_phone').on(table.phone),
    index('idx_clients_kyc_status').on(table.kycStatus),
  ]
);

export const kycRefusals = pgTable(
  'kyc_refusals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    refusedBy: uuid('refused_by')
      .notNull()
      .references(() => users.id),
    motif: text('motif').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_kyc_refusals_client').on(table.clientId)]
);

// Consentement RGPD (phase 6, migration 0105) — fin-A4a/CONF-C01. `purpose` et
// `legalBasis` sont des chaînes libres à dessein (voir le commentaire de la
// migration) : leur qualification exacte relève d'une décision de conformité.
export const clientConsents = pgTable(
  'client_consents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id),
    purpose: varchar('purpose', { length: 40 }).notNull(),
    legalBasis: varchar('legal_basis', { length: 40 }).notNull(),
    version: varchar('version', { length: 20 }).notNull(),
    granted: boolean('granted').notNull().default(true),
    proof: text('proof'),
    collectedBy: uuid('collected_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
  },
  table => [index('idx_client_consents_client').on(table.clientId)]
);

// --- Domaine 4 — Produits (cœur, complété en Phase 1) ------------------------
export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 40 }).notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  type: productType('type').notNull(),
  currencies: text('currencies').array().notNull().default(['XOF']),
  status: productStatus('status').notNull().default('actif'),
  version: integer('version').notNull().default(1),
  // Phase 7 (fin-B1) : ces deux colonnes n'existaient pas avant cette phase —
  // catalogue client filtré par souscription en ligne.
  souscriptionEnLigne: boolean('souscription_en_ligne').notNull().default(false),
  libreService: boolean('libre_service').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

// --- Domaine 2 bis — RBAC : liaison user ↔ rôle (migration 0007) ------------
export const userRoles = pgTable(
  'user_roles',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
  },
  table => [primaryKey({ columns: [table.userId, table.roleId] })]
);

// --- Domaine 8 — Notifications (SP2-T4) -------------------------------------
export const notificationStatus = pgEnum('notification_status', [
  'planifiee',
  'envoyee',
  'echouee',
]);

export const notificationTemplates = pgTable(
  'notification_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 40 }).notNull(),
    channel: varchar('channel', { length: 20 }).notNull(),
    // Objet de l'email (migration 0063). NULL : le canal SMS n'en a pas besoin.
    subject: varchar('subject', { length: 160 }),
    body: text('body').notNull(),
    variables: text('variables').array().notNull().default([]),
  }
  // NB : pas de created_at dans le DDL 0001 — UNIQUE(tenant_id, code) garantit
  // un seul template par code ; l'ordre de sélection n'est pas un problème.
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    templateId: uuid('template_id').references(() => notificationTemplates.id),
    recipientType: varchar('recipient_type', { length: 20 }).notNull(),
    recipientId: uuid('recipient_id').notNull(),
    context: jsonb('context').notNull().default({}),
    status: notificationStatus('status').notNull().default('planifiee'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_notifications_recipient').on(table.recipientId, table.createdAt)]
);

export const notificationDeliveries = pgTable(
  'notification_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    channel: varchar('channel', { length: 20 }).notNull(),
    providerRef: varchar('provider_ref', { length: 120 }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true, mode: 'date' }),
    cost: numeric('cost', { precision: 19, scale: 2 }).notNull().default('0'),
  },
  table => [index('idx_notification_deliveries_notif').on(table.notificationId)]
);

// --- Domaine 4 — Crédits & contrats (Sprint 5-6) ----------------------------
export const applicationStatus = pgEnum('application_status', [
  'brouillon',
  'soumise',
  'en_evaluation',
  'en_comite',
  'approuvee',
  'refusee',
  'complements',
  'annulee',
]);
export const voteType = pgEnum('vote_type', ['pour', 'contre', 'abstention']);
export const contractType = pgEnum('contract_type', ['credit', 'epargne', 'credit_epargne']);
export const contractStatus = pgEnum('contract_status', [
  'actif',
  'solde',
  'impaye',
  'contentieux',
  'radie',
  'cloture',
]);
export const scheduleType = pgEnum('schedule_type', ['initial', 'reechelonne', 'moratoire']);
export const installmentStatus = pgEnum('installment_status', [
  'a_venir',
  'payee',
  'partielle',
  'impayee',
  'suspendue',
]);
export const repaymentChannel = pgEnum('repayment_channel', [
  'guichet',
  'mobile_money',
  'carte',
  'virement',
  'hors_ligne',
]);
export const excessAllocation = pgEnum('excess_allocation', [
  'echeances_suivantes',
  'compte_attente',
]);
export const guaranteeType = pgEnum('guarantee_type', [
  'caution',
  'nantissement',
  'hypotheque',
  'epargne_garantie',
]);
export const guaranteeStatus = pgEnum('guarantee_status', [
  'constituee',
  'en_mise_en_demeure',
  'evaluee',
  'realisee',
  'liberee',
]);
export const disbursementStatus = pgEnum('disbursement_status', [
  'planifie',
  'en_attente',
  'execute',
  'echec',
  'annule',
]);
export const syncStatus = pgEnum('sync_status', ['en_attente', 'confirme']);

export const loanApplications = pgTable(
  'loan_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    amountRequested: numeric('amount_requested', { precision: 19, scale: 2 }).notNull(),
    duration: smallint('duration').notNull(),
    status: applicationStatus('status').notNull().default('brouillon'),
    preQualification: jsonb('pre_qualification'),
    // Version du produit épinglée (migration 0095). Le défaut Drizzle est
    // indicatif : en base, un trigger BEFORE INSERT pose la version courante.
    productVersion: integer('product_version').notNull().default(1),
    consentVersion: varchar('consent_version', { length: 20 }),
    consentAt: timestamp('consent_at', { withTimezone: true, mode: 'date' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    // D1 (migration 0075) : crédit de groupe + annulation motivée.
    groupId: uuid('group_id'),
    cancelledReason: text('cancelled_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
    updatedBy: uuid('updated_by').references(() => users.id),
  },
  table => [index('idx_loan_apps_client').on(table.clientId, table.status)]
);

// Historique daté des étapes d'une demande (D1, migration 0075).
export const loanApplicationEvents = pgTable(
  'loan_application_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => loanApplications.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 40 }).notNull(),
    fromStatus: applicationStatus('from_status'),
    toStatus: applicationStatus('to_status'),
    actorId: uuid('actor_id').references(() => users.id),
    comment: text('comment'),
    payload: jsonb('payload').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_loan_app_events_application').on(table.applicationId, table.createdAt)]
);

// Garanties déclarées au stade de la demande (D1, migration 0076) : copiées
// dans `guarantees` (rattachées au contrat) à l'octroi.
export const loanApplicationGuarantees = pgTable(
  'loan_application_guarantees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => loanApplications.id, { onDelete: 'cascade' }),
    type: guaranteeType('type').notNull(),
    description: varchar('description', { length: 255 }),
    valuation: numeric('valuation', { precision: 19, scale: 2 }).notNull().default('0'),
    guaranteeId: uuid('guarantee_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
  },
  table => [index('idx_loan_app_guarantees_application').on(table.applicationId)]
);

export const committeeVotes = pgTable(
  'committee_votes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => loanApplications.id, { onDelete: 'cascade' }),
    voterId: uuid('voter_id')
      .notNull()
      .references(() => users.id),
    vote: voteType('vote').notNull(),
    comment: text('comment'),
    votedAt: timestamp('voted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [unique('uq_committee_votes_app_voter').on(table.applicationId, table.voterId)]
);

export const applicationDecisions = pgTable(
  'application_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => loanApplications.id, { onDelete: 'cascade' }),
    decidedBy: uuid('decided_by')
      .notNull()
      .references(() => users.id),
    approvedBy: uuid('approved_by').references(() => users.id),
    otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
    decision: varchar('decision', { length: 20 }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_app_decisions_application').on(table.applicationId)]
);

export const productParameters = pgTable(
  'product_parameters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 60 }).notNull(),
    value: jsonb('value').notNull(),
  },
  table => [unique('uq_product_parameters_key').on(table.productId, table.key)]
);

export const productFees = pgTable(
  'product_fees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    feeType: varchar('fee_type', { length: 40 }).notNull(),
    mode: varchar('mode', { length: 20 }).notNull().default('forfait'),
    value: numeric('value', { precision: 19, scale: 2 }).notNull(),
    imputation: varchar('imputation', { length: 20 }).notNull().default('client'),
  },
  table => [unique('uq_product_fees_type').on(table.productId, table.feeType)]
);

export const contracts = pgTable('contracts', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id')
    .notNull()
    .references(() => clients.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  structureId: uuid('structure_id')
    .notNull()
    .references(() => structures.id),
  contractNo: varchar('contract_no', { length: 40 }).notNull(),
  type: contractType('type').notNull(),
  status: contractStatus('status').notNull().default('actif'),
  amount: numeric('amount', { precision: 19, scale: 2 }),
  currency: char('currency', { length: 3 }).notNull().default('XOF'),
  interestRate: numeric('interest_rate', { precision: 7, scale: 4 }),
  paramsSnapshot: jsonb('params_snapshot').notNull().default({}),
  // Version du produit épinglée (migration 0095, trigger BEFORE INSERT).
  productVersion: integer('product_version').notNull().default(1),
  issuedAt: date('issued_at', { mode: 'date' }),
  maturityDate: date('maturity_date', { mode: 'date' }),
  approvedBy: uuid('approved_by').references(() => users.id),
  otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
  // D1 (migration 0075) : demande d'origine — un seul contrat par demande.
  applicationId: uuid('application_id'),
  // D1 (migration 0077) : groupe emprunteur d'un crédit de groupe.
  groupId: uuid('group_id'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
});

export const loanSchedules = pgTable(
  'loan_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id, { onDelete: 'cascade' }),
    type: scheduleType('type').notNull().default('initial'),
    generatedAt: timestamp('generated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    generatedBy: uuid('generated_by').references(() => users.id),
  },
  table => [index('idx_loan_schedules_contract').on(table.contractId)]
);

export const installments = pgTable(
  'installments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scheduleId: uuid('schedule_id')
      .notNull()
      .references(() => loanSchedules.id, { onDelete: 'cascade' }),
    dueDate: date('due_date', { mode: 'date' }).notNull(),
    principal: numeric('principal', { precision: 19, scale: 2 }).notNull().default('0'),
    interest: numeric('interest', { precision: 19, scale: 2 }).notNull().default('0'),
    fees: numeric('fees', { precision: 19, scale: 2 }).notNull().default('0'),
    total: numeric('total', { precision: 19, scale: 2 }).notNull(),
    status: installmentStatus('status').notNull().default('a_venir'),
    paidAmount: numeric('paid_amount', { precision: 19, scale: 2 }).notNull().default('0'),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    graceUntil: date('grace_until', { mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_installments_schedule').on(table.scheduleId)]
);

export const repayments = pgTable(
  'repayments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    installmentId: uuid('installment_id').references(() => installments.id),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    currency: char('currency', { length: 3 }).notNull().default('XOF'),
    channel: repaymentChannel('channel').notNull(),
    excessAllocation: excessAllocation('excess_allocation')
      .notNull()
      .default('echeances_suivantes'),
    lateInterest: numeric('late_interest', { precision: 19, scale: 2 }).notNull().default('0'),
    receiptRef: varchar('receipt_ref', { length: 40 }),
    clientUuid: uuid('client_uuid'),
    syncStatus: syncStatus('sync_status').notNull().default('confirme'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_repayments_contract').on(table.contractId)]
);

export const guarantees = pgTable(
  'guarantees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    type: guaranteeType('type').notNull(),
    description: varchar('description', { length: 255 }),
    valuation: numeric('valuation', { precision: 19, scale: 2 }),
    status: guaranteeStatus('status').notNull().default('constituee'),
    realization: jsonb('realization'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_guarantees_contract').on(table.contractId)]
);

export const loanEvaluations = pgTable(
  'loan_evaluations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => loanApplications.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(1),
    evaluatorId: uuid('evaluator_id').references(() => users.id),
    monthlyIncome: numeric('monthly_income', { precision: 19, scale: 2 }).notNull().default('0'),
    monthlyExpenses: numeric('monthly_expenses', { precision: 19, scale: 2 })
      .notNull()
      .default('0'),
    rnd: numeric('rnd', { precision: 19, scale: 2 }).notNull().default('0'),
    debtRatio: numeric('debt_ratio', { precision: 7, scale: 4 }).notNull().default('0'),
    capacity: numeric('capacity', { precision: 19, scale: 2 }).notNull().default('0'),
    fiveC: jsonb('five_c').notNull().default({}),
    recommendation: varchar('recommendation', { length: 20 }).notNull().default('reserve'),
    justification: text('justification'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [unique('uq_loan_eval_application').on(table.applicationId, table.version)]
);

export const disbursements = pgTable(
  'disbursements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    applicationId: uuid('application_id').references(() => loanApplications.id),
    registerId: uuid('register_id').references(() => cashRegisters.id),
    channel: repaymentChannel('channel').notNull().default('guichet'),
    grossAmount: numeric('gross_amount', { precision: 19, scale: 2 }).notNull(),
    feesTotal: numeric('fees_total', { precision: 19, scale: 2 }).notNull().default('0'),
    insurancePremium: numeric('insurance_premium', { precision: 19, scale: 2 })
      .notNull()
      .default('0'),
    savingsBlocked: numeric('savings_blocked', { precision: 19, scale: 2 }).notNull().default('0'),
    netAmount: numeric('net_amount', { precision: 19, scale: 2 }).notNull().default('0'),
    status: disbursementStatus('status').notNull().default('planifie'),
    providerRef: varchar('provider_ref', { length: 120 }),
    receiptNo: varchar('receipt_no', { length: 40 }),
    otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
    syncStatus: syncStatus('sync_status').notNull().default('confirme'),
    clientUuid: uuid('client_uuid'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_disbursements_contract').on(table.contractId)]
);

// --- Domaine 5 — Caisse & trésorerie (Sprint 5-6) ----------------------------
export const cashRegisterType = pgEnum('cash_register_type', [
  'principale',
  'agence',
  'point_service',
  'mobile',
]);
export const cashRegisterStatus = pgEnum('cash_register_status', ['fermee', 'ouverte']);
export const cashOpType = pgEnum('cash_op_type', [
  'encaissement',
  'decaissement',
  'depot_banque',
  'retrait_banque',
  'transfert',
]);
export const cashOpCategory = pgEnum('cash_op_category', [
  'echeance',
  'epargne',
  'tontine',
  'caution',
  'frais',
  'credit',
  'autre',
]);
export const cashOpStatus = pgEnum('cash_op_status', [
  'enregistree',
  'en_attente_double_validation',
  'validee',
  'resaisie',
  'annulee',
]);
export const transferStatus = pgEnum('transfer_status', [
  'emis',
  'en_transit',
  'receptionne',
  'cloture',
]);
export const closureStatus = pgEnum('closure_status', ['brouillon', 'soumise', 'validee']);

export const savingsAccounts = pgTable('savings_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id')
    .notNull()
    .references(() => clients.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  accountNo: varchar('account_no', { length: 40 }).notNull(),
  balance: numeric('balance', { precision: 19, scale: 2 }).notNull().default('0'),
  blockedAmount: numeric('blocked_amount', { precision: 19, scale: 2 }).notNull().default('0'),
  interestRate: numeric('interest_rate', { precision: 7, scale: 4 }),
  status: varchar('status', { length: 20 }).notNull().default('actif'),
  closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
  closeReason: text('close_reason'),
  openedBy: uuid('opened_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

// Historique du cycle de vie d'un compte d'épargne (migration 0070).
export const savingsAccountEvents = pgTable('savings_account_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => savingsAccounts.id),
  type: varchar('type', { length: 20 }).notNull(),
  amount: numeric('amount', { precision: 19, scale: 2 }).notNull().default('0'),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
});

// Intérêts mensuels : un enregistrement par compte et par mois (idempotence).
export const savingsInterestAccruals = pgTable('savings_interest_accruals', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => savingsAccounts.id),
  period: varchar('period', { length: 7 }).notNull(),
  amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
  rate: numeric('rate', { precision: 7, scale: 4 }).notNull(),
  txnId: uuid('txn_id').references(() => savingsTransactions.id),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const cashRegisters = pgTable(
  'cash_registers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    structureId: uuid('structure_id')
      .notNull()
      .references(() => structures.id),
    type: cashRegisterType('type').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    currencies: text('currencies').array().notNull().default(['XOF']),
    fundFloor: numeric('fund_floor', { precision: 19, scale: 2 }).notNull().default('0'),
    cashCap: numeric('cash_cap', { precision: 19, scale: 2 }).notNull().default('0'),
    opCap: numeric('op_cap', { precision: 19, scale: 2 }).notNull().default('0'),
    responsibleId: uuid('responsible_id').references(() => users.id),
    status: cashRegisterStatus('status').notNull().default('fermee'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_cash_registers_structure').on(table.structureId)]
);

export const cashOperations = pgTable(
  'cash_operations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    registerId: uuid('register_id')
      .notNull()
      .references(() => cashRegisters.id),
    operationDate: date('operation_date', { mode: 'date' }).notNull().defaultNow(),
    type: cashOpType('type').notNull(),
    category: cashOpCategory('category').notNull().default('autre'),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    currency: char('currency', { length: 3 }).notNull().default('XOF'),
    exchangeRate: numeric('exchange_rate', { precision: 19, scale: 6 }).notNull().default('1'),
    clientId: uuid('client_id').references(() => clients.id),
    contractId: uuid('contract_id').references(() => contracts.id),
    accountId: uuid('account_id').references(() => savingsAccounts.id),
    counterpartUser: uuid('counterpart_user').references(() => users.id),
    otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
    status: cashOpStatus('status').notNull().default('enregistree'),
    receiptNo: varchar('receipt_no', { length: 40 }),
    clientUuid: uuid('client_uuid'),
    syncStatus: syncStatus('sync_status').notNull().default('confirme'),
    resaisieFlag: boolean('resaisie_flag').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_cash_ops_register_date').on(table.registerId, table.operationDate)]
);

export const cashTransfers = pgTable(
  'cash_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromRegister: uuid('from_register')
      .notNull()
      .references(() => cashRegisters.id),
    toRegister: uuid('to_register')
      .notNull()
      .references(() => cashRegisters.id),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    currency: char('currency', { length: 3 }).notNull().default('XOF'),
    transportRef: varchar('transport_ref', { length: 80 }),
    status: transferStatus('status').notNull().default('emis'),
    receivedBy: uuid('received_by').references(() => users.id),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
  },
  table => [index('idx_cash_transfers_from').on(table.fromRegister)]
);

export const cashClosures = pgTable(
  'cash_closures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    registerId: uuid('register_id')
      .notNull()
      .references(() => cashRegisters.id),
    closureDate: date('closure_date', { mode: 'date' }).notNull().defaultNow(),
    journalNo: integer('journal_no').notNull(),
    theoreticalBalance: numeric('theoretical_balance', { precision: 19, scale: 2 })
      .notNull()
      .default('0'),
    countedBalance: numeric('counted_balance', { precision: 19, scale: 2 }).notNull().default('0'),
    discrepancy: numeric('discrepancy', { precision: 19, scale: 2 }).notNull().default('0'),
    status: closureStatus('status').notNull().default('brouillon'),
    validatedBy: uuid('validated_by').references(() => users.id),
    otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
    pvNo: varchar('pv_no', { length: 40 }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
  },
  table => [unique('uq_cash_closures_register_date').on(table.registerId, table.closureDate)]
);

export const cashCounts = pgTable(
  'cash_counts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    closureId: uuid('closure_id')
      .notNull()
      .references(() => cashClosures.id, { onDelete: 'cascade' }),
    denomination: numeric('denomination', { precision: 19, scale: 2 }).notNull(),
    quantity: integer('quantity').notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
  },
  table => [index('idx_cash_counts_closure').on(table.closureId)]
);

export const discrepancyType = pgEnum('discrepancy_type', ['excedent', 'deficit']);
export const discrepancyStatus = pgEnum('discrepancy_status', [
  'ouverte',
  'en_entretien',
  'regularisee',
]);

export const discrepancyProcedures = pgTable(
  'discrepancy_procedures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    closureId: uuid('closure_id')
      .notNull()
      .references(() => cashClosures.id, { onDelete: 'cascade' }),
    type: discrepancyType('type').notNull(),
    procedureStatus: discrepancyStatus('procedure_status').notNull().default('ouverte'),
    pvRef: varchar('pv_ref', { length: 80 }),
    otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
    justification: text('justification'),
    resolvedBy: uuid('resolved_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
  },
  table => [index('idx_discrepancy_procedures_closure').on(table.closureId)]
);

// --- Domaine 6 bis — Recouvrement & difficultés (Sprint 7-8) -----------------
export const arrearStatus = pgEnum('arrear_status', [
  'sous_surveillance',
  'douteuse',
  'compromise',
  'regularise',
]);
export const collectionActionType = pgEnum('collection_action_type', [
  'sms',
  'appel',
  'lettre',
  'visite',
  'mobilisation_caution',
  'mise_en_demeure',
]);
export const litigationStatus = pgEnum('litigation_status', [
  'ouvert',
  'avec_huissier',
  'audience',
  'clos',
]);
export const writeOffStatus = pgEnum('write_off_status', ['proposee', 'validee', 'rejetee']);
export const reportPeriodicity = pgEnum('report_periodicity', [
  'quotidien',
  'hebdomadaire',
  'mensuel',
  'a_la_demande',
]);
export const reschedulingStatus = pgEnum('rescheduling_status', [
  'demandee',
  'approuvee',
  'refusee',
]);
export const internalTransferStatus = pgEnum('internal_transfer_status', [
  'initie',
  'execute',
  'echoue',
  'annule',
]);

export const arrears = pgTable(
  'arrears',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    installmentId: uuid('installment_id')
      .notNull()
      .references(() => installments.id),
    dueDate: date('due_date', { mode: 'date' }).notNull(),
    daysOverdue: smallint('days_overdue').notNull().default(0),
    status: arrearStatus('status').notNull().default('sous_surveillance'),
    collectionScore: smallint('collection_score'),
    nextAction: varchar('next_action', { length: 40 }),
    nextActionAt: date('next_action_at', { mode: 'date' }),
    nextActionDue: date('next_action_due', { mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [unique('uq_arrears_installment').on(table.installmentId)]
);

export const collectionActions = pgTable(
  'collection_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    arrearId: uuid('arrear_id')
      .notNull()
      .references(() => arrears.id, { onDelete: 'cascade' }),
    actionType: collectionActionType('action_type').notNull(),
    executedBy: uuid('executed_by')
      .notNull()
      .references(() => users.id),
    result: text('result'),
    executedAt: timestamp('executed_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    channelRef: varchar('channel_ref', { length: 80 }),
  },
  table => [index('idx_collection_actions_arrear').on(table.arrearId)]
);

export const reschedulings = pgTable(
  'reschedulings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id),
    downPayment: numeric('down_payment', { precision: 19, scale: 2 }).notNull().default('0'),
    newScheduleId: uuid('new_schedule_id').references(() => loanSchedules.id),
    counter: smallint('counter').notNull().default(0),
    status: reschedulingStatus('status').notNull().default('demandee'),
    approvedBy: uuid('approved_by').references(() => users.id),
    otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_reschedulings_contract').on(table.contractId)]
);

export const transitStatus = pgEnum('transit_status', ['en_attente', 'solde', 'anormal']);

export const transitAccounts = pgTable('transit_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 80 }).notNull(),
  balance: numeric('balance', { precision: 19, scale: 2 }).notNull().default('0'),
  status: transitStatus('status').notNull().default('en_attente'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

// Phase 7 (fin-B7) : réception de paiement mobile money, idempotente par
// (provider, providerTransactionId) — deux notifications du même webhook ne
// créent qu'une seule ligne (critère de sortie explicite). L'argent reçu
// reste en transit (`transitAccounts`) jusqu'à son rattachement à un
// contrat identifié.
export const mobileMoneyPayments = pgTable(
  'mobile_money_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: varchar('provider', { length: 40 }).notNull(),
    providerTransactionId: varchar('provider_transaction_id', { length: 120 }).notNull(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id),
    contractId: uuid('contract_id').references(() => contracts.id),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('recu'),
    transitAccountId: uuid('transit_account_id').references(() => transitAccounts.id),
    rawPayload: jsonb('raw_payload'),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    reconciledAt: timestamp('reconciled_at', { withTimezone: true, mode: 'date' }),
  },
  table => [
    unique('uq_mobile_money_payments_provider_tx').on(table.provider, table.providerTransactionId),
    index('idx_mobile_money_payments_client').on(table.clientId),
  ]
);

// Phase 8 (fin-E2) : file de synchronisation hors-ligne — existe depuis la
// migration 0001 (idempotence déjà garantie par UNIQUE(entity_uuid)), mais
// jamais alimentée avant cette phase (aucun module `sync` n'existait).
export const syncQueueStatus = pgEnum('sync_queue_status', [
  'en_attente',
  'en_cours',
  'traitee',
  'en_conflit',
  'rejetee',
]);

export const syncQueue = pgTable('sync_queue', {
  id: uuid('id').primaryKey().defaultRandom(),
  deviceId: varchar('device_id', { length: 80 }).notNull(),
  entityType: varchar('entity_type', { length: 40 }).notNull(),
  // client_uuid de l'opération (idempotence) — PAS l'identifiant métier du
  // client dans le payload, un concept différent (voir sync/service.ts).
  entityUuid: uuid('entity_uuid').notNull(),
  payload: jsonb('payload').notNull(),
  status: syncQueueStatus('status').notNull().default('en_attente'),
  attempts: smallint('attempts').notNull().default(0),
  receiptNo: varchar('receipt_no', { length: 40 }),
  result: jsonb('result'),
  processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' }),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
});

// --- Domaine 7bis — Contentieux, radiation & fin de cycle (Sprint 14-15) -----
export const litigationCases = pgTable(
  'litigation_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    openedAt: date('opened_at', { mode: 'date' }).notNull().defaultNow(),
    openedBy: uuid('opened_by')
      .notNull()
      .references(() => users.id),
    status: litigationStatus('status').notNull().default('ouvert'),
    totalCosts: numeric('total_costs', { precision: 19, scale: 2 }).notNull().default('0'),
    recovered: numeric('recovered', { precision: 19, scale: 2 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_litigation_cases_contract').on(table.contractId)]
);

export const litigationEvents = pgTable(
  'litigation_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => litigationCases.id, { onDelete: 'cascade' }),
    eventType: varchar('event_type', { length: 40 }).notNull(),
    description: text('description'),
    amount: numeric('amount', { precision: 19, scale: 2 }),
    eventAt: timestamp('event_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_litigation_events_case').on(table.caseId)]
);

export const litigationCosts = pgTable(
  'litigation_costs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => litigationCases.id, { onDelete: 'cascade' }),
    costType: varchar('cost_type', { length: 40 }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    imputation: varchar('imputation', { length: 20 }).notNull().default('client'),
    invoiced: boolean('invoiced').notNull().default(false),
  },
  table => [index('idx_litigation_costs_case').on(table.caseId)]
);

export const writeOffs = pgTable(
  'write_offs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id),
    proposedBy: uuid('proposed_by')
      .notNull()
      .references(() => users.id),
    approvedBy: uuid('approved_by').references(() => users.id),
    approvedBy2: uuid('approved_by_2').references(() => users.id),
    otpVerifiedAt: timestamp('otp_verified_at', { withTimezone: true, mode: 'date' }),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    status: writeOffStatus('status').notNull().default('proposee'),
    reason: text('reason'),
    rejectedBy: uuid('rejected_by').references(() => users.id),
    rejectedAt: timestamp('rejected_at', { withTimezone: true, mode: 'date' }),
    offBalanceSince: date('off_balance_since', { mode: 'date' }),
    postWriteoffRecovered: numeric('post_writeoff_recovered', { precision: 19, scale: 2 })
      .notNull()
      .default('0'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [
    index('idx_write_offs_contract').on(table.contractId),
    index('idx_write_offs_status').on(table.status),
  ]
);

export const reportDefinitions = pgTable('report_definitions', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(),
  type: varchar('type', { length: 20 }).notNull(),
  config: jsonb('config').notNull().default({}),
  recipients: text('recipients').array().notNull().default([]),
  periodicity: reportPeriodicity('periodicity').notNull().default('mensuel'),
  nextRunAt: timestamp('next_run_at', { withTimezone: true, mode: 'date' }),
  enabled: boolean('enabled').notNull().default(true),
  format: varchar('format', { length: 10 }).notNull().default('csv'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const reportRuns = pgTable(
  'report_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    definitionId: uuid('definition_id')
      .notNull()
      .references(() => reportDefinitions.id, { onDelete: 'cascade' }),
    runAt: timestamp('run_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    params: jsonb('params').notNull().default({}),
    fileRef: varchar('file_ref', { length: 255 }),
    createdBy: uuid('created_by').references(() => users.id),
  },
  table => [index('idx_report_runs_definition').on(table.definitionId, table.runAt)]
);

export const savingsTxnType = pgEnum('savings_txn_type', [
  'depot',
  'retrait',
  'interets_crediteurs',
  'transfert',
]);

export const savingsTransactions = pgTable(
  'savings_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => savingsAccounts.id),
    type: savingsTxnType('type').notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    channel: repaymentChannel('channel').notNull().default('guichet'),
    receiptRef: varchar('receipt_ref', { length: 40 }),
    preavisOk: boolean('preavis_ok').notNull().default(false),
    clientUuid: uuid('client_uuid'),
    syncStatus: syncStatus('sync_status').notNull().default('confirme'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
  },
  table => [index('idx_savings_txn_account').on(table.accountId)]
);

export const internalTransfers = pgTable('internal_transfers', {
  id: uuid('id').primaryKey().defaultRandom(),
  fromAccountId: uuid('from_account_id')
    .notNull()
    .references(() => savingsAccounts.id),
  toAccountId: uuid('to_account_id')
    .notNull()
    .references(() => savingsAccounts.id),
  amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
  fee: numeric('fee', { precision: 19, scale: 2 }).notNull().default('0'),
  status: internalTransferStatus('status').notNull().default('initie'),
  debitTxnId: uuid('debit_txn_id').references(() => savingsTransactions.id),
  creditTxnId: uuid('credit_txn_id').references(() => savingsTransactions.id),
  clientUuid: uuid('client_uuid'),
  syncStatus: syncStatus('sync_status').notNull().default('confirme'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

// --- Domaine 10 — Comptabilité (Sprint 10-11, migrations 0001 + 0011) --------
export const accountClassType = pgEnum('account_class_type', [
  'actif',
  'passif',
  'charge',
  'produit',
  'hors_bilan',
]);
export const journalStatus = pgEnum('journal_status', ['brouillon', 'validee', 'contre_passee']);
export const periodStatus = pgEnum('period_status', [
  'ouverte',
  'cloturee',
  'rouverte',
  'verrouillee',
]);
export const depreciationMode = pgEnum('depreciation_mode', ['lineaire', 'degressif']);
export const assetStatus = pgEnum('asset_status', ['en_service', 'cede', 'sorti']);
export const provisionCategory = pgEnum('provision_category', [
  'saine',
  'sous_surveillance',
  'douteuse',
  'compromise',
]);
export const provisionStatus = pgEnum('provision_status', ['calculee', 'validee', 'ajustee']);
export const bankStatementStatus = pgEnum('bank_statement_status', [
  'importe',
  'en_rapprochement',
  'valide',
]);
export const reconciliationStatus = pgEnum('reconciliation_status', [
  'lettre',
  'en_attente',
  'ecart',
  'justifie',
]);

export const chartAccounts = pgTable('chart_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 20 }).notNull(),
  label: varchar('label', { length: 160 }).notNull(),
  class: smallint('class').notNull(),
  type: accountClassType('type').notNull(),
  isSystem: boolean('is_system').notNull().default(false),
  isHidden: boolean('is_hidden').notNull().default(false),
  analytics: jsonb('analytics').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  journal: varchar('journal', { length: 40 }).notNull(),
  entryNo: varchar('entry_no', { length: 40 }).notNull(),
  entryDate: date('entry_date', { mode: 'date' }).notNull().defaultNow(),
  sourceType: varchar('source_type', { length: 40 }),
  sourceId: uuid('source_id'),
  status: journalStatus('status').notNull().default('brouillon'),
  createdBy: uuid('created_by').references(() => users.id),
  validatedBy: uuid('validated_by').references(() => users.id),
  validatedAt: timestamp('validated_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const journalLines = pgTable(
  'journal_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => journalEntries.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => chartAccounts.id),
    debit: numeric('debit', { precision: 19, scale: 2 }).notNull().default('0'),
    credit: numeric('credit', { precision: 19, scale: 2 }).notNull().default('0'),
    amountCurrency: char('amount_currency', { length: 3 }).notNull().default('XOF'),
    structureId: uuid('structure_id').references(() => structures.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_journal_lines_entry').on(table.entryId)]
);

export const accountingPeriods = pgTable('accounting_periods', {
  id: uuid('id').primaryKey().defaultRandom(),
  year: smallint('year').notNull(),
  month: smallint('month'),
  status: periodStatus('status').notNull().default('ouverte'),
  reopenedBy: uuid('reopened_by').references(() => users.id),
  reopenReason: text('reopen_reason'),
  closedBy: uuid('closed_by').references(() => users.id),
  closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const bankAccounts = pgTable('bank_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountNo: varchar('account_no', { length: 40 }).notNull(),
  bankName: varchar('bank_name', { length: 120 }).notNull(),
  label: varchar('label', { length: 120 }).notNull(),
  currency: char('currency', { length: 3 }).notNull().default('XOF'),
  chartAccountId: uuid('chart_account_id')
    .notNull()
    .references(() => chartAccounts.id),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const bankStatements = pgTable(
  'bank_statements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bankAccountId: uuid('bank_account_id')
      .notNull()
      .references(() => bankAccounts.id),
    periodStart: date('period_start', { mode: 'date' }).notNull(),
    periodEnd: date('period_end', { mode: 'date' }).notNull(),
    openingBalance: numeric('opening_balance', { precision: 19, scale: 2 }).notNull().default('0'),
    closingBalance: numeric('closing_balance', { precision: 19, scale: 2 }).notNull().default('0'),
    status: bankStatementStatus('status').notNull().default('importe'),
    fileName: varchar('file_name', { length: 255 }),
    importedBy: uuid('imported_by').references(() => users.id),
    importedAt: timestamp('imported_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    validatedBy: uuid('validated_by').references(() => users.id),
    validatedAt: timestamp('validated_at', { withTimezone: true, mode: 'date' }),
  },
  table => [index('idx_bank_statements_account').on(table.bankAccountId, table.periodStart)]
);

export const bankStatementLines = pgTable(
  'bank_statement_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    statementId: uuid('statement_id')
      .notNull()
      .references(() => bankStatements.id, { onDelete: 'cascade' }),
    lineDate: date('line_date', { mode: 'date' }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    ref: varchar('ref', { length: 80 }),
    balanceAfter: numeric('balance_after', { precision: 19, scale: 2 }),
  },
  table => [index('idx_bank_statement_lines_stmt').on(table.statementId)]
);

export const reconciliationItems = pgTable(
  'reconciliation_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    statementLineId: uuid('statement_line_id')
      .notNull()
      .references(() => bankStatementLines.id, { onDelete: 'cascade' }),
    entryId: uuid('entry_id').references(() => journalEntries.id),
    status: reconciliationStatus('status').notNull().default('en_attente'),
    justification: text('justification'),
    matchedBy: uuid('matched_by').references(() => users.id),
    matchedAt: timestamp('matched_at', { withTimezone: true, mode: 'date' }),
  },
  table => [unique('uq_reconciliation_items_line').on(table.statementLineId)]
);

// --- Domaine 10bis — Immobilisations & provisions (Sprint 12-13, migration 0012) --
export const fixedAssets = pgTable('fixed_assets', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(),
  acquisitionValue: numeric('acquisition_value', { precision: 19, scale: 2 }).notNull(),
  acquisitionDate: date('acquisition_date', { mode: 'string' }),
  depreciationMode: depreciationMode('depreciation_mode').notNull().default('lineaire'),
  usefulLife: smallint('useful_life').notNull(),
  netBookValue: numeric('net_book_value', { precision: 19, scale: 2 }).notNull(),
  chartAccountId: uuid('chart_account_id').references(() => chartAccounts.id),
  depreciationAccountId: uuid('depreciation_account_id').references(() => chartAccounts.id),
  status: assetStatus('status').notNull().default('en_service'),
  disposalDate: date('disposal_date', { mode: 'string' }),
  disposalValue: numeric('disposal_value', { precision: 19, scale: 2 }),
  soldTo: varchar('sold_to', { length: 120 }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const assetDepreciations = pgTable(
  'asset_depreciations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => fixedAssets.id, { onDelete: 'cascade' }),
    period: date('period', { mode: 'string' }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    cumulative: numeric('cumulative', { precision: 19, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [unique('uq_asset_depreciations_period').on(table.assetId, table.period)]
);

export const provisions = pgTable('provisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  period: date('period', { mode: 'string' }).notNull(),
  category: provisionCategory('category').notNull(),
  rate: numeric('rate', { precision: 7, scale: 4 }).notNull(),
  baseAmount: numeric('base_amount', { precision: 19, scale: 2 }).notNull().default('0'),
  provisionAmount: numeric('provision_amount', { precision: 19, scale: 2 }).notNull().default('0'),
  status: provisionStatus('status').notNull().default('calculee'),
  justification: text('justification'),
  validatedBy: uuid('validated_by').references(() => users.id),
  adjustedBy: uuid('adjusted_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

// --- Domaine 9 — Plateforme & onboarding (SP16, US-P-01 → 06) ---------------
// `tenant_wizard_steps` et `tenant_feature_flags` (table suivante) ont été
// supprimées en base par la migration 0052 (ADR-007, opérateur unique) : leur
// contenu portait l'onboarding multi-tenant, disparu avec la console `/pf`.
// Ces deux déclarations Drizzle n'avaient pas été retirées du schéma (aucune
// table correspondante en base, aucun import ailleurs dans le code — audit
// single-operator-audit.mjs, phase 2 du plan ERP global).

// --- Domaine 10 — Intégrations & imports (SP17, US-P-07 → 10) -------------
export const integrationProviders = pgTable('integration_providers', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 120 }).notNull(),
  category: varchar('category', { length: 20 }).notNull(),
  isAggregator: boolean('is_aggregator').notNull().default(false),
  supportsWebhooks: boolean('supports_webhooks').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const integrationConfigs = pgTable('integration_configs', {
  id: uuid('id').primaryKey().defaultRandom(),
  providerId: uuid('provider_id')
    .notNull()
    .references(() => integrationProviders.id),
  environment: varchar('environment', { length: 12 }).notNull().default('sandbox'),
  status: varchar('status', { length: 12 }).notNull().default('configured'),
  credentials: jsonb('credentials').notNull().default({}),
  merchantCode: varchar('merchant_code', { length: 60 }),
  thresholds: jsonb('thresholds').notNull().default({}),
  fees: jsonb('fees').notNull().default({}),
  sandboxValidatedAt: timestamp('sandbox_validated_at', { withTimezone: true, mode: 'date' }),
  activatedAt: timestamp('activated_at', { withTimezone: true, mode: 'date' }),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const importJobs = pgTable('import_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  filename: varchar('filename', { length: 255 }).notNull(),
  status: varchar('status', { length: 12 }).notNull().default('en_attente'),
  totalRows: integer('total_rows').notNull().default(0),
  validRows: integer('valid_rows').notNull().default(0),
  errorRows: integer('error_rows').notNull().default(0),
  importedRows: integer('imported_rows').notNull().default(0),
  report: jsonb('report').notNull().default({}),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
});

export const importErrors = pgTable(
  'import_errors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importJobId: uuid('import_job_id')
      .notNull()
      .references(() => importJobs.id, { onDelete: 'cascade' }),
    rowNumber: integer('row_number').notNull(),
    columnName: varchar('column_name', { length: 80 }),
    message: text('message').notNull(),
    rawRow: jsonb('raw_row').notNull().default({}),
  },
  table => [index('idx_import_errors_job').on(table.importJobId)]
);

// --- Domaine 11 — Portail self-service & facturation (SP18-19, US-P-12 → 21)
export const billingStatus = pgEnum('billing_status', ['emise', 'payee', 'partielle']);

export const billingInvoices = pgTable('billing_invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  period: date('period', { mode: 'date' }).notNull(),
  status: billingStatus('status').notNull().default('emise'),
  amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
  amountPaid: numeric('amount_paid', { precision: 19, scale: 2 }).notNull().default('0'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const billingLineItems = pgTable(
  'billing_line_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => billingInvoices.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 40 }).notNull(),
    structureId: uuid('structure_id').references(() => structures.id),
    qty: integer('qty').notNull().default(1),
    unitPrice: numeric('unit_price', { precision: 19, scale: 2 }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
  },
  table => [index('idx_billing_items_invoice').on(table.invoiceId)]
);

export const billingPayments = pgTable(
  'billing_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => billingInvoices.id, { onDelete: 'cascade' }),
    method: varchar('method', { length: 30 }).notNull(),
    reference: varchar('reference', { length: 120 }),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    receivedBy: uuid('received_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [index('idx_billing_payments_invoice').on(table.invoiceId)]
);

// --- Domaine 12 — Tontines (migration 0001, plan P2) ------------------------
export const tontines = pgTable('tontines', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(),
  type: varchar('type', { length: 20 }).notNull().default('rotative'),
  periodicity: varchar('periodicity', { length: 20 }).notNull().default('mensuelle'),
  contribution: numeric('contribution', { precision: 19, scale: 2 }).notNull(),
  cycleLength: smallint('cycle_length').notNull().default(12),
  management: varchar('management', { length: 20 }).notNull().default('imf'),
  status: varchar('status', { length: 20 }).notNull().default('actif'),
  penaltyAmount: numeric('penalty_amount', { precision: 19, scale: 2 }).notNull().default('0'),
  graceDays: smallint('grace_days').notNull().default(0),
  closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const tontineMembers = pgTable(
  'tontine_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tontineId: uuid('tontine_id')
      .notNull()
      .references(() => tontines.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id),
    rotationOrder: smallint('rotation_order'),
    status: varchar('status', { length: 20 }).notNull().default('actif'),
  },
  table => [
    unique('uq_tontine_members_tontine_client').on(table.tontineId, table.clientId),
    index('idx_tontine_members_tontine').on(table.tontineId),
  ]
);

export const tontineSessions = pgTable(
  'tontine_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tontineId: uuid('tontine_id')
      .notNull()
      .references(() => tontines.id, { onDelete: 'cascade' }),
    sessionNo: smallint('session_no').notNull(),
    date: date('date', { mode: 'date' }).notNull(),
    potAmount: numeric('pot_amount', { precision: 19, scale: 2 }),
    winnerId: uuid('winner_id').references(() => tontineMembers.id),
    status: varchar('status', { length: 20 }).notNull().default('planifiee'),
    levyCashOperationId: uuid('levy_cash_operation_id'),
    leviedAt: timestamp('levied_at', { withTimezone: true, mode: 'date' }),
    leviedBy: uuid('levied_by'),
    levyNote: text('levy_note'),
  },
  table => [unique('uq_tontine_sessions_no').on(table.tontineId, table.sessionNo)]
);

export const tontineContributions = pgTable(
  'tontine_contributions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => tontineSessions.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id')
      .notNull()
      .references(() => tontineMembers.id),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    cashOperationId: uuid('cash_operation_id'),
    penalty: numeric('penalty', { precision: 19, scale: 2 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('payee'),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    late: boolean('late').notNull().default(false),
    defaultReason: text('default_reason'),
    createdBy: uuid('created_by'),
  },
  table => [index('idx_tontine_contributions_session').on(table.sessionId)]
);

// --- Groupes solidaires (E2, migration 0001) ---------------------------------
export const solidaryGroups = pgTable('solidary_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  status: varchar('status', { length: 20 }).notNull().default('actif'),
  rules: jsonb('rules').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const groupMembers = pgTable(
  'group_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => solidaryGroups.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id),
    role: varchar('role', { length: 40 }),
    joinedAt: date('joined_at', { mode: 'date' }).notNull().defaultNow(),
    leftAt: date('left_at', { mode: 'date' }),
    leftReason: text('left_reason'),
    status: varchar('status', { length: 20 }).notNull().default('actif'),
  },
  table => [unique('uq_group_members').on(table.groupId, table.clientId)]
);

export const groupCycles = pgTable(
  'group_cycles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => solidaryGroups.id, { onDelete: 'cascade' }),
    cycleNo: smallint('cycle_no').notNull(),
    startAt: date('start_at', { mode: 'date' }),
    endAt: date('end_at', { mode: 'date' }),
    amountTotal: numeric('amount_total', { precision: 19, scale: 2 }),
    status: varchar('status', { length: 20 }).notNull().default('actif'),
  },
  table => [unique('uq_group_cycles_no').on(table.groupId, table.cycleNo)]
);

// --- Domaine 13 — Délégations par montant (P5, migration 0021) --------------
export const roleDelegations = pgTable(
  'role_delegations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id),
    action: varchar('action', { length: 40 }).notNull(),
    maxAmount: numeric('max_amount', { precision: 19, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [unique('uq_role_delegations_role_action').on(table.roleId, table.action)]
);

// --- Versionnage des produits (D9, migration 0095) ---------------------------
export const productVersions = pgTable(
  'product_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    reason: text('reason'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  table => [unique('uq_product_versions').on(table.productId, table.version)]
);

// --- Règles métier persistées (D7, migration 0096) ---------------------------
export const businessRules = pgTable('business_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: varchar('key', { length: 80 }).notNull(),
  scopeType: varchar('scope_type', { length: 10 }).notNull().default('global'),
  scopeId: uuid('scope_id'),
  value: jsonb('value').notNull(),
  validFrom: date('valid_from', { mode: 'string' }),
  validTo: date('valid_to', { mode: 'string' }),
  status: varchar('status', { length: 10 }).notNull().default('brouillon'),
  version: integer('version').notNull().default(1),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
});

export const businessRuleHistory = pgTable('business_rule_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  ruleId: uuid('rule_id')
    .notNull()
    .references(() => businessRules.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  action: varchar('action', { length: 20 }).notNull(),
  value: jsonb('value').notNull(),
  status: varchar('status', { length: 10 }).notNull(),
  validFrom: date('valid_from', { mode: 'string' }),
  validTo: date('valid_to', { mode: 'string' }),
  reason: text('reason'),
  changedBy: uuid('changed_by').references(() => users.id),
  changedAt: timestamp('changed_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});
