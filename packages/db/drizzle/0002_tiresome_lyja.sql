ALTER TABLE "documents" ADD COLUMN "dify_document_id" varchar(255);--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "dify_dataset_id" varchar(255);--> statement-breakpoint
CREATE INDEX "documents_dify_doc_id_idx" ON "documents" USING btree ("dify_document_id");--> statement-breakpoint
ALTER TABLE "document_chunks" DROP COLUMN "embedding";--> statement-breakpoint
ALTER TABLE "retrieval_queries" DROP COLUMN "query_embedding";