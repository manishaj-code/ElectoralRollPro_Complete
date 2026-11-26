import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
export const INPUT_DIR = path.join(DATA_DIR, 'Input');
export const PROCESSING_DIR = path.join(DATA_DIR, 'Processing');
export const OUTPUT_DIR = path.join(DATA_DIR, 'Output');
export const COMPLETED_DIR = path.join(DATA_DIR, 'Completed');
export const FAILED_DIR = path.join(DATA_DIR, 'Failed');
export const TEMP_DIR = path.join(DATA_DIR, 'Temp');

for (const dir of [DATA_DIR, INPUT_DIR, PROCESSING_DIR, OUTPUT_DIR, COMPLETED_DIR, FAILED_DIR, TEMP_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const db = new Database(path.join(DATA_DIR, 'electoral_roll.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS pdf_documents (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 filename TEXT NOT NULL,
 sha256 TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'QUEUED',
 input_path TEXT,
 output_path TEXT,
 records_count INTEGER DEFAULT 0,
 page_count INTEGER DEFAULT 0,
 error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS processing_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 pdf_id INTEGER,
 level TEXT NOT NULL,
 message TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
