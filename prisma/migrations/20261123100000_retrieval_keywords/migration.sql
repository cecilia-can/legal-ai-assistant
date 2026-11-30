-- Add indexed keyword recall without changing existing documents, chunks, or vectors.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "DocumentChunk_text_trgm_idx"
  ON "DocumentChunk" USING GIN ("text" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "DocumentChunk_sectionPath_trgm_idx"
  ON "DocumentChunk" USING GIN ("sectionPath" gin_trgm_ops);
