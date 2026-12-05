CREATE TABLE IF NOT EXISTS results (
  token TEXT PRIMARY KEY NOT NULL,
  participant TEXT NOT NULL,
  friend TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_results_created_at ON results (created_at);