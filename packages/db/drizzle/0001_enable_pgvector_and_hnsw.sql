-- Enable pgvector extension if not already enabled
CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint

-- Create HNSW index on document_chunks.embedding for accelerated vector similarity search
CREATE INDEX IF NOT EXISTS document_chunks_embedding_hnsw_idx
ON document_chunks
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);
