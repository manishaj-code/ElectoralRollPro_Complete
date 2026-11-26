# ElectoralRoll Pro — complete starter project

A self-hosted, folder-based electoral-roll PDF processing application:
- React + TypeScript dashboard
- Express API
- SQLite job/document database
- Upload PDFs from dashboard or copy PDFs into `data/Input`
- Python PaddleOCR Hindi worker watches Input, extracts a first-pass set of voter fields and writes Excel
- Original PDFs move to Completed/Failed; workbooks appear in Output
- Docker deployment for Render with one persistent disk

## Local run (Windows)
1. Install Node.js 22 and Python 3.11.
2. `npm install`
3. `python -m venv .venv`
4. Git Bash: `source .venv/Scripts/activate`
5. `pip install -r requirements.txt`
6. Copy `.env.example` to `.env` if you want to override defaults.
7. `npm run dev` starts API + dashboard. In a second terminal run:
   `python worker/folder_worker.py`
8. Upload PDFs in the dashboard or copy them into `data/Input/`.
9. Excel appears in `data/Output/`.

The Node server also starts the Python worker automatically when `AUTO_START_WORKER=true` (default). For local use, the worker uses `PYTHON_BIN` from environment or `python`.

## Render / GitHub
1. Create a private GitHub repo and upload all files in this project root.
2. In Render choose New > Web Service > connect repo. Runtime is Docker.
3. `render.yaml` defines a 20 GB persistent disk mounted at `/var/data`.
4. Keep one service instance only. SQLite and local disk are single-instance.
5. Deploy. First PaddleOCR model initialization may take time and download model weights.

## Important
This is a first-pass OCR implementation for a 3-column Hindi roll layout, not a certified electoral-roll parser. The supplied PDF layout must be benchmarked and crop coordinates tuned. The workbook preserves the exact 37 requested column names/order; fields not extracted are blank rather than guessed. Inspect `Review` and `Page_Summary` sheets and verify against source PDF before relying on data. Do not use this with real voter data until authentication, authorization, encryption, retention policy and backups are implemented. This starter has no user login yet; do not expose it publicly with sensitive voter records.
# ElectoralRollPro_Complete
# ElectoralRollPro_Complete
