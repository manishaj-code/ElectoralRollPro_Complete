import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { db, DATA_DIR, INPUT_DIR, OUTPUT_DIR, COMPLETED_DIR, FAILED_DIR } from './db.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = path.resolve('.');
const TEMP_UPLOAD = path.join(DATA_DIR, 'Temp');
fs.mkdirSync(TEMP_UPLOAD, { recursive: true });
app.use(cors());
app.use(express.json());

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, TEMP_UPLOAD),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomUUID()}-${path.basename(file.originalname).replace(/[^\w.() -]/g, '_')}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024, files: 50 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype === 'application/pdf' || path.extname(file.originalname).toLowerCase() === '.pdf')
});

function hashFile(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function log(pdfId: number | null, level: string, message: string) {
  db.prepare('INSERT INTO processing_logs(pdf_id,level,message) VALUES(?,?,?)').run(pdfId, level, message);
}
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'ElectoralRoll Pro' }));
app.get('/api/dashboard', (_req, res) => {
  const counts = db.prepare(`SELECT status,COUNT(*) as count FROM pdf_documents GROUP BY status`).all();
  const totals = db.prepare(`SELECT COUNT(*) as pdfs,COALESCE(SUM(records_count),0) as records FROM pdf_documents`).get();
  const recent = db.prepare(`SELECT id,filename,status,records_count,page_count,error,created_at,updated_at FROM pdf_documents ORDER BY id DESC LIMIT 100`).all();
  res.json({ counts, totals, recent, folders: { input: INPUT_DIR, output: OUTPUT_DIR } });
});
app.post('/api/upload-pdfs', upload.array('files', 50), (req, res) => {
  const files = (req.files || []) as Express.Multer.File[];
  const accepted: string[] = [];
  for (const file of files) {
    const digest = hashFile(file.path);
    const existing = db.prepare('SELECT id FROM pdf_documents WHERE sha256=?').get(digest) as {id:number}|undefined;
    if (existing) { fs.unlinkSync(file.path); continue; }
    const target = path.join(INPUT_DIR, file.originalname.replace(/[\\/]/g, '_'));
    const uniqueTarget = fs.existsSync(target) ? path.join(INPUT_DIR, `${Date.now()}-${path.basename(target)}`) : target;
    fs.renameSync(file.path, uniqueTarget);
    const info = db.prepare(`INSERT INTO pdf_documents(filename,sha256,status,input_path) VALUES(?,?,?,?)`)
      .run(path.basename(uniqueTarget), digest, 'QUEUED', uniqueTarget);
    log(Number(info.lastInsertRowid), 'INFO', 'Uploaded and queued');
    accepted.push(path.basename(uniqueTarget));
  }
  res.status(202).json({ accepted, count: accepted.length, message: 'PDFs saved to Input; background worker will process them.' });
});
app.post('/api/scan-folder', (_req, res) => {
  const files = fs.readdirSync(INPUT_DIR).filter(f => f.toLowerCase().endsWith('.pdf'));
  let added = 0;
  for (const filename of files) {
    const full = path.join(INPUT_DIR, filename);
    try {
      const digest = hashFile(full);
      const exists = db.prepare('SELECT id FROM pdf_documents WHERE sha256=?').get(digest);
      if (!exists) {
        const info = db.prepare(`INSERT INTO pdf_documents(filename,sha256,status,input_path) VALUES(?,?,?,?)`)
          .run(filename, digest, 'QUEUED', full);
        log(Number(info.lastInsertRowid), 'INFO', 'Discovered by folder scan');
        added++;
      }
    } catch (e) { log(null, 'ERROR', `Cannot scan ${filename}: ${String(e)}`); }
  }
  res.json({ found: files.length, added });
});
app.get('/api/files/:type', (req, res) => {
  const dirs: Record<string,string> = { input: INPUT_DIR, output: OUTPUT_DIR, completed: COMPLETED_DIR, failed: FAILED_DIR };
  const dir = dirs[req.params.type];
  if (!dir) return res.status(400).json({ error: 'Unknown folder' });
  const files = fs.readdirSync(dir).map(name => {
    const p = path.join(dir, name); const st = fs.statSync(p);
    return { name, size: st.size, modified: st.mtime };
  });
  res.json(files);
});
app.get('/api/download/:filename', (req, res) => {
  const name = path.basename(req.params.filename);
  const file = path.join(OUTPUT_DIR, name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'File not found' });
  res.download(file);
});
app.get('/api/logs', (_req, res) => {
  res.json(db.prepare('SELECT * FROM processing_logs ORDER BY id DESC LIMIT 100').all());
});

// Start Python watcher as a child process. On Render, disk + API + worker share this instance.
const python = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');
const workerPath = path.join(ROOT, 'worker', 'folder_worker.py');
const worker = spawn(python, [workerPath], { env: process.env, stdio: 'inherit' });
worker.on('error', err => console.error('Could not start Python worker:', err));
worker.on('exit', code => console.error(`Python worker exited (${code}); API remains available.`));

const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}
app.listen(PORT, '0.0.0.0', () => console.log(`ElectoralRoll Pro listening on 0.0.0.0:${PORT}`));

function shutdown() {
  worker.kill('SIGTERM');
  db.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
