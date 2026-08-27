# @research-agent/db

Shared Database package for **Research Intelligence Agent MVP**, utilizing [Drizzle ORM](https://orm.drizzle.team/) and [PostgreSQL](https://www.postgresql.org/).

---

## 📊 Database Schema (8 Core Tables)

1. **`users`**: User profiles, roles, and preferences.
2. **`data_sources`**: Ingestion source feeds (RSS, arXiv, Web crawlers, APIs, Manual).
3. **`documents`**: Ingested articles with `content_hash` deduplication, `dify_document_id`, and `dify_dataset_id` tracking.
4. **`document_chunks`**: Document text chunks (audit log & local text caching).
5. **`retrieval_queries`**: Historical semantic search queries and latency tracking from Dify Knowledge Base.
6. **`signals`**: Extracted market/technology intelligence signals and severity levels.
7. **`reports`**: Synthesized intelligence reports and associated topics.
8. **`alerts`**: User notification items and trigger dispatches.

### Enums
- `source_type`: `rss`, `arxiv`, `web`, `api`, `manual`
- `document_status`: `pending`, `processing`, `completed`, `failed`
- `report_status`: `draft`, `generating`, `published`, `archived`
- `alert_status`: `active`, `triggered`, `resolved`, `muted`
- `signal_severity`: `low`, `medium`, `high`, `critical`

### Indexes
- `documents_content_hash_idx` on `documents(content_hash)`
- `documents_source_published_idx` on `documents(source_id, published_at)`
- `documents_dify_doc_id_idx` on `documents(dify_document_id)`
- `document_chunks_doc_chunk_idx` on `document_chunks(document_id, chunk_index)`

---

## 🛠️ Commands & Workflow

### 1. Generate Migrations
Whenever schema in `src/schema/index.ts` is updated:
```bash
pnpm db:generate
# or
pnpm --filter @research-agent/db db:generate
```

### 2. Apply Migrations
To execute pending migrations against the target database:
```bash
pnpm db:migrate
```

### 3. Inspect Database Structure
To inspect tables (equivalent to `\dt` in psql):
```bash
pnpm db:inspect
```
