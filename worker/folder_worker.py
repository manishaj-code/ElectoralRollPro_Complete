from __future__ import annotations
import os, time, hashlib, shutil, logging, re, io, sqlite3, traceback
from pathlib import Path
from datetime import datetime, timezone
import fitz
import numpy as np
from PIL import Image
from paddleocr import PaddleOCR
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

DATA=Path(os.getenv("DATA_DIR","./data")).resolve()
IN=DATA/"Input"; PROC=DATA/"Processing"; OUT=DATA/"Output"; DONE=DATA/"Completed"; FAIL=DATA/"Failed"; TEMP=DATA/"Temp"
for p in (IN,PROC,OUT,DONE,FAIL,TEMP): p.mkdir(parents=True,exist_ok=True)
DB=DATA/"electoral_roll.db"
POLL=float(os.getenv("POLL_SECONDS","5")); STABLE=float(os.getenv("STABLE_SECONDS","3"))
BATCH=int(os.getenv("BATCH_SIZE","1")); DPI=int(os.getenv("RENDER_DPI","180")); MAXP=int(os.getenv("MAX_PAGES_PER_PDF","0"))
logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(message)s")
log=logging.getLogger("electoral-worker")
COLS=["AC_NO","PART_NO","SECTION_NO","SLNOINPART","C_HOUSE_NO","C_HOUSE_NO_V1","FM_NAME_EN","LASTNAME_EN","FM_NAME_V1","LASTNAME_V1","RLN_TYPE","RLN_FM_NM_EN","RLN_L_NM_EN","RLN_FM_NM_V1","RLN_L_NM_V1","EPIC_NO","GENDER","AGE","DOB","MOBILE_NO","AC_NAME_EN","AC_NAME_V1","PART_NAME_EN","Expr1023","SECTION_NAME_EN","SECTION_NAME_V1","PSBUILDING_NAME_EN","PSBUILDING_NAME_V1","VILLAGE_NAME_EN","VILLAGE_NAME_V1","TAHSIL_NAME_EN","TAHSIL_NAME_V1","DIST_NAME_EN","PART_NAME_V1","POSTOFF_PIN","POSTOFF_NAME_EN","POSTOFF_NAME_V1"]

def conn():
 c=sqlite3.connect(DB,timeout=60); c.row_factory=sqlite3.Row; c.execute("PRAGMA journal_mode=WAL"); return c
def sha(p):
 h=hashlib.sha256()
 with open(p,"rb") as f:
  for b in iter(lambda:f.read(1024*1024),b""): h.update(b)
 return h.hexdigest()
def stable(p):
 try:
  a=p.stat(); time.sleep(STABLE); b=p.stat()
  return a.st_size==b.st_size and a.st_mtime_ns==b.st_mtime_ns and b.st_size>0
 except OSError: return False
def addlog(c,j,l,m): c.execute("INSERT INTO processing_logs(pdf_id,level,message) VALUES(?,?,?)",(j,l,m))
def discover():
 for p in IN.glob("*.pdf"):
  if not stable(p): continue
  try:
   digest=sha(p)
   with conn() as c:
    row=c.execute("SELECT id FROM pdf_documents WHERE sha256=?",(digest,)).fetchone()
    if row: continue
    c.execute("INSERT INTO pdf_documents(filename,sha256,status,input_path) VALUES(?,?,?,?)",(p.name,digest,"QUEUED",str(p)))
    j=c.execute("SELECT last_insert_rowid()").fetchone()[0]; addlog(c,j,"INFO","Detected in Input folder")
  except Exception: log.exception("Discovery failed for %s",p)
def parse(lines):
 d={"serial":None,"epic":None,"name":None,"relative":None,"rtype":None,"house":None,"age":None,"gender":None,"raw":" | ".join(lines)}
 joined=" ".join(lines).upper()
 m=re.search(r"\b[A-Z]{2,3}\s*\d{6,8}\b",joined)
 if m:d["epic"]=re.sub(r"\s+","",m.group())
 for t in lines:
  t=re.sub(r"\s+"," ",t).strip()
  m=re.match(r"^\s*(\d{1,4})\s*$",t)
  if m and d["serial"] is None:d["serial"]=int(m.group(1))
  m=re.search(r"नाम\s*[:：]?\s*(.+)",t)
  if m and not re.search(r"पिता|पति|माता",t) and not d["name"]:d["name"]=m.group(1).strip()
  m=re.search(r"(पिता का नाम|पति का नाम|माता का नाम)\s*[:：]?\s*(.*)",t)
  if m and m.group(2):
   d["relative"]=m.group(2).strip(); d["rtype"]={"पिता का नाम":"F","पति का नाम":"H","माता का नाम":"M"}.get(m.group(1))
  m=re.search(r"मकान\s*संख्या\s*[:：]?\s*(.+)",t)
  if m:d["house"]=m.group(1).strip()
  m=re.search(r"आयु\s*[:：]?\s*(\d{1,3})",t)
  if m and 0<int(m.group(1))<=120:d["age"]=int(m.group(1))
  if "पुरुष" in t:d["gender"]="M"
  elif "महिला" in t:d["gender"]="F"
 return d
def render_cards(page,ocr,pi):
 pix=page.get_pixmap(matrix=fitz.Matrix(DPI/72,DPI/72),alpha=False)
 img=Image.frombytes("RGB",(pix.width,pix.height),pix.samples); sx=img.width/page.rect.width; sy=img.height/page.rect.height
 out=[]
 # initial grid tuned to sample roll: 3 columns, 10 rows. Review crop positions for each PDF edition.
 for row in range(10):
  for col in range(3):
   x0=(.018+col*.326)*page.rect.width; x1=(.326+col*.326)*page.rect.width
   y0=(.035+row*.0925)*page.rect.height; y1=min(.99,y0/page.rect.height+.091)*page.rect.height
   crop=img.crop((int(x0*sx),int(y0*sy),int(x1*sx),int(y1*sy)))
   res=ocr.ocr(np.asarray(crop),cls=False); lines=[]
   if res and res[0]:
    for item in res[0]:
     txt=re.sub(r"\s+"," ",item[1][0]).strip()
     if txt:lines.append(txt)
   d=parse(lines)
   if any(d[k] for k in ("serial","epic","name","relative","age")):
    d["page"]=pi; d["card"]=row*3+col+1; out.append(d)
 return out
def make_xlsx(pdf,records,pages):
 wb=Workbook(); ws=wb.active; ws.title="Voter_Data"; ws.append(COLS)
 rv=wb.create_sheet("Review"); rv.append(["PDF","Source_Page","Card_Position","Serial_OCR","EPIC_OCR","Name_Hindi_OCR","Relative_Hindi_OCR","House_OCR","Age_OCR","Gender_OCR","Raw_OCR_Text","Review_Reason"])
 for r in records:
  row={k:None for k in COLS}; row["SLNOINPART"]=r["serial"]; row["EPIC_NO"]=r["epic"]; row["FM_NAME_V1"]=r["name"]; row["RLN_TYPE"]=r["rtype"]; row["RLN_FM_NM_V1"]=r["relative"]; row["C_HOUSE_NO_V1"]=r["house"]; row["AGE"]=r["age"]; row["GENDER"]=r["gender"]
  ws.append([row[k] for k in COLS])
  missing=[label for key,label in [("serial","Serial"),("epic","EPIC"),("name","Name"),("age","Age"),("house","House"),("gender","Gender")] if not r[key]]
  rv.append([pdf,r["page"],r["card"],r["serial"],r["epic"],r["name"],r["relative"],r["house"],r["age"],r["gender"],r["raw"],", ".join(missing)])
 sm=wb.create_sheet("Page_Summary"); sm.append(["PDF","Page","Detected_Cards","Cards_With_EPIC","Cards_Needing_Review"])
 for p,n in pages: sm.append([pdf,p,n,0,0])
 meta=wb.create_sheet("Metadata"); meta.append(["Property","Value"]); meta.append(["Source PDF",pdf]); meta.append(["OCR","PaddleOCR Hindi CPU"]); meta.append(["Detected records",len(records)]); meta.append(["Warning","OCR requires manual verification against source PDF"])
 for sh in wb.worksheets:
  sh.freeze_panes="A2"; sh.auto_filter.ref=sh.dimensions
  for c in sh[1]: c.font=Font(bold=True,color="FFFFFF"); c.fill=PatternFill("solid",fgColor="17365D"); c.alignment=Alignment(wrap_text=True)
  for col in sh.columns:
   letter=get_column_letter(col[0].column); sh.column_dimensions[letter].width=min(40,max(12,max((len(str(x.value or "")) for x in list(col)[:100]),default=12)+2))
 b=io.BytesIO(); wb.save(b); return b.getvalue()
def process(ocr):
 with conn() as c: job=c.execute("SELECT * FROM pdf_documents WHERE status IN ('QUEUED','RETRY') ORDER BY id LIMIT 1").fetchone()
 if not job:return False
 src=Path(job["input_path"]); work=PROC/src.name
 with conn() as c: c.execute("UPDATE pdf_documents SET status='PROCESSING',updated_at=CURRENT_TIMESTAMP WHERE id=?",(job["id"],))
 try:
  if src.exists():shutil.move(str(src),str(work))
  elif not work.exists():raise FileNotFoundError(str(src))
  doc=fitz.open(work); total=len(doc) if not MAXP else min(len(doc),MAXP); records=[]; pages=[]
  for i in range(total):
   found=render_cards(doc[i],ocr,i+1)
   if found:records.extend(found); pages.append((i+1,len(found)))
   log.info("%s page %s/%s: %s cards",work.name,i+1,total,len(found))
  doc.close()
  xlsx=make_xlsx(job["filename"],records,pages); out=OUT/(Path(job["filename"]).stem+".xlsx"); tmp=TEMP/(out.name+".tmp")
  tmp.write_bytes(xlsx); check=load_workbook(tmp,read_only=True); assert check["Voter_Data"].max_column==37; check.close(); tmp.replace(out)
  done=DONE/work.name; shutil.move(str(work),str(done))
  with conn() as c:
   c.execute("UPDATE pdf_documents SET status='COMPLETED',input_path=?,output_path=?,records_count=?,page_count=?,error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?",(str(done),str(out),len(records),total,job["id"]))
   addlog(c,job["id"],"INFO",f"Completed; {len(records)} candidate records")
  log.info("Completed %s => %s (%s records)",done,out,len(records))
 except Exception as e:
  log.exception("Failed %s",job["filename"])
  try:
   if work.exists():shutil.move(str(work),str(FAIL/work.name))
  except Exception:pass
  with conn() as c:
   c.execute("UPDATE pdf_documents SET status='FAILED',error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",(str(e)[:3000],job["id"]))
   addlog(c,job["id"],"ERROR",traceback.format_exc()[-3000:])
 return True
def main():
 with conn() as c:
  c.executescript("""CREATE TABLE IF NOT EXISTS pdf_documents(id INTEGER PRIMARY KEY AUTOINCREMENT,filename TEXT NOT NULL,sha256 TEXT NOT NULL UNIQUE,status TEXT NOT NULL DEFAULT 'QUEUED',input_path TEXT,output_path TEXT,records_count INTEGER DEFAULT 0,page_count INTEGER DEFAULT 0,error TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS processing_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,pdf_id INTEGER,level TEXT,message TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);""")
 log.info("Watching %s",IN)
 log.info("Loading Hindi OCR model")
 ocr=PaddleOCR(use_angle_cls=False,lang="hi",show_log=False,use_gpu=False)
 while True:
  discover()
  for _ in range(BATCH):
   if not process(ocr):
    break
  time.sleep(POLL)
if __name__=="__main__":main()
