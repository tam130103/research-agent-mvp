import {
  pgTable,
  text,
  timestamp,
  uuid,
  jsonb,
  varchar,
  boolean,
  integer,
  real,
  pgEnum,
  index,
} from 'drizzle-orm/pg-core';

/**
 * ==============================================================================
 * 1. ENUMS
 * ==============================================================================
 */

// Source types for ingested feeds & data
export const sourceTypeEnum = pgEnum('source_type', [
  'rss',
  'arxiv',
  'web',
  'api',
  'manual',
]);

// Lifecycle status of an ingested document
export const documentStatusEnum = pgEnum('document_status', [
  'pending',
  'processing',
  'completed',
  'failed',
]);

// Lifecycle status of generated research reports
export const reportStatusEnum = pgEnum('report_status', [
  'draft',
  'generating',
  'published',
  'archived',
]);

// Notification / trigger status of alerts
export const alertStatusEnum = pgEnum('alert_status', [
  'active',
  'triggered',
  'resolved',
  'muted',
]);

// Severity level of extracted market/tech signals
export const signalSeverityEnum = pgEnum('signal_severity', [
  'low',
  'medium',
  'high',
  'critical',
]);

/**
 * ==============================================================================
 * 2. TABLES (8 Core Tables)
 * ==============================================================================
 */

/**
 * 1. Users table
 * Stores user profiles, roles, and preferences.
 */
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  name: varchar('name', { length: 255 }),
  avatarUrl: text('avatar_url'),
  role: varchar('role', { length: 50 }).notNull().default('user'),
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 2. Data Sources table
 * Stores subscribed or tracked information feeds (RSS, arXiv, Web crawlers, APIs).
 */
export const dataSources = pgTable('data_sources', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
  type: sourceTypeEnum('type').notNull().default('web'),
  url: text('url'),
  config: jsonb('config').default({}),
  isActive: boolean('is_active').default(true).notNull(),
  lastFetchedAt: timestamp('last_fetched_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 3. Documents table
 * Raw ingested documents with deduplication hash, source linkage, and Dify Knowledge Base mapping IDs.
 */
export const documents = pgTable(
  'documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sourceId: uuid('source_id').references(() => dataSources.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    url: text('url'),
    content: text('content').notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
    status: documentStatusEnum('status').notNull().default('pending'),
    // Dify Knowledge Base tracking IDs
    difyDocumentId: varchar('dify_document_id', { length: 255 }),
    difyDatasetId: varchar('dify_dataset_id', { length: 255 }),
    metadata: jsonb('metadata').default({}),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // Index on content_hash for fast deduplication lookup
    index('documents_content_hash_idx').on(table.contentHash),
    // Composite index on source_id + published_at for chronological source querying
    index('documents_source_published_idx').on(table.sourceId, table.publishedAt),
    // Index on dify_document_id for fast lookup
    index('documents_dify_doc_id_idx').on(table.difyDocumentId),
  ]
);

/**
 * 4. Document Chunks table (Optional local audit/retrieval cache)
 */
export const documentChunks = pgTable(
  'document_chunks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    content: text('content').notNull(),
    tokenCount: integer('token_count'),
    metadata: jsonb('metadata').default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('document_chunks_doc_chunk_idx').on(table.documentId, table.chunkIndex),
  ]
);

/**
 * 5. Retrieval Queries table
 * Logs user search/retrieval queries, latency, and retrieved result counts from Dify Knowledge Base.
 */
export const retrievalQueries = pgTable('retrieval_queries', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  queryText: text('query_text').notNull(),
  filters: jsonb('filters').default({}),
  resultsCount: integer('results_count').default(0),
  latencyMs: integer('latency_ms'),
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 6. Signals table
 * Extracted market, technology, and strategic signals identified by AI research agents.
 */
export const signals = pgTable('signals', {
  id: uuid('id').defaultRandom().primaryKey(),
  sourceId: uuid('source_id').references(() => dataSources.id, { onDelete: 'set null' }),
  documentId: uuid('document_id').references(() => documents.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  severity: signalSeverityEnum('severity').notNull().default('medium'),
  score: real('score').default(0),
  metadata: jsonb('metadata').default({}),
  detectedAt: timestamp('detected_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 7. Reports table
 * Comprehensive synthesized intelligence reports compiled by the agent workflows.
 */
export const reports = pgTable('reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  summary: text('summary'),
  content: text('content').notNull(),
  status: reportStatusEnum('status').notNull().default('draft'),
  topics: jsonb('topics').default([]),
  metadata: jsonb('metadata').default({}),
  generatedAt: timestamp('generated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 8. Alerts table
 * Notification items and triggers dispatched to users across multiple communication channels.
 */
export const alerts = pgTable('alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  signalId: uuid('signal_id').references(() => signals.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  message: text('message').notNull(),
  status: alertStatusEnum('status').notNull().default('active'),
  channel: varchar('channel', { length: 50 }).notNull().default('in_app'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * ==============================================================================
 * 3. TYPE EXPORTS (Inferred Types for TypeScript)
 * ==============================================================================
 */

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type DataSource = typeof dataSources.$inferSelect;
export type NewDataSource = typeof dataSources.$inferInsert;

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;

export type DocumentChunk = typeof documentChunks.$inferSelect;
export type NewDocumentChunk = typeof documentChunks.$inferInsert;

export type RetrievalQuery = typeof retrievalQueries.$inferSelect;
export type NewRetrievalQuery = typeof retrievalQueries.$inferInsert;

export type Signal = typeof signals.$inferSelect;
export type NewSignal = typeof signals.$inferInsert;

export type Report = typeof reports.$inferSelect;
export type NewReport = typeof reports.$inferInsert;

export type Alert = typeof alerts.$inferSelect;
export type NewAlert = typeof alerts.$inferInsert;
