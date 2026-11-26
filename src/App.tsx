import { useEffect, useState } from 'react';
import { UploadCloud, FolderOpen, RefreshCw, FileSpreadsheet, FileText, CheckCircle2, Clock3, AlertTriangle, Download, Activity } from 'lucide-react';

type Doc = {id:number;filename:string;status:string;records_count:number;page_count:number;error?:string;created_at:string};
type Dash = {counts:{status:string;count:number}[];totals:{pdfs:number;records:number};recent:Doc[];folders:{input:string;output:string}};
const api = async (url:string, init?:RequestInit) => { const r=await fetch(url,init); if(!r.ok) throw new Error(await r.text()); return r.json(); };
export default function App(){
 const [dash,setDash]=useState<Dash|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[files,setFiles]=useState<FileList|null>(null);
 async function refresh(){try{setDash(await api('/api/dashboard'));}catch(e){setMsg(String(e));}}
 useEffect(()=>{refresh();const t=setInterval(refresh,5000);return()=>clearInterval(t)},[]);
 async function upload(){if(!files?.length)return;setBusy(true);setMsg('Uploading PDFs…');try{const fd=new FormData();Array.from(files).forEach(f=>fd.append('files',f));const r=await api('/api/upload-pdfs',{method:'POST',body:fd});setMsg(`${r.count} PDF(s) accepted into Input.`);setFiles(null);const el=document.getElementById('pdf-files') as HTMLInputElement|null;if(el)el.value='';await refresh();}catch(e){setMsg(String(e));}finally{setBusy(false)}}
 async function scan(){setBusy(true);try{const r=await api('/api/scan-folder',{method:'POST'});setMsg(`Folder scan: ${r.found} PDFs found, ${r.added} new jobs added.`);await refresh();}catch(e){setMsg(String(e));}finally{setBusy(false)}}
 const count=(s:string)=>dash?.counts.find(x=>x.status===s)?.count||0;
 return <main className="shell">
  <header><div className="brand"><div className="logo">ER</div><div><h1>ElectoralRoll <span>Pro</span></h1><p>Offline-first electoral roll PDF processing</p></div></div><button className="ghost" onClick={refresh}><RefreshCw size={16}/> Refresh</button></header>
  <section className="hero"><div><div className="eyebrow"><Activity size={14}/> PROCESSING WORKSPACE</div><h2>PDF to Excel, <em>automatically.</em></h2><p>Upload electoral roll PDFs or place them in the server's Input folder. The background worker detects and processes new files.</p></div><div className="heroIcon"><FileSpreadsheet size={62}/></div></section>
  <section className="stats">
   <Stat label="Total PDFs" value={dash?.totals.pdfs??'—'} icon={<FileText/>}/>
   <Stat label="Completed" value={count('COMPLETED')} icon={<CheckCircle2/>}/>
   <Stat label="Processing" value={count('PROCESSING')} icon={<Activity/>}/>
   <Stat label="Queued" value={count('QUEUED')} icon={<Clock3/>}/>
   <Stat label="Failed" value={count('FAILED')} icon={<AlertTriangle/>}/>
   <Stat label="Extracted records" value={dash?.totals.records??'—'} icon={<FileSpreadsheet/>}/>
  </section>
  <section className="grid">
   <div className="panel"><div className="panelTitle"><UploadCloud/><div><h3>Upload PDF files</h3><p>Choose one or multiple PDF files (up to 50 at a time).</p></div></div>
    <label className="drop"><input id="pdf-files" type="file" accept="application/pdf,.pdf" multiple onChange={e=>setFiles(e.target.files)}/><UploadCloud size={28}/><strong>{files?.length?`${files.length} file(s) selected`:'Choose PDF files'}</strong><span>PDF format · Max 100 MB per file</span></label>
    <button className="primary" disabled={!files?.length||busy} onClick={upload}>{busy?'Please wait':'Upload and queue PDFs'}</button>
   </div>
   <div className="panel"><div className="panelTitle"><FolderOpen/><div><h3>Input folder</h3><p>Manual server-folder uploads are detected automatically.</p></div></div>
    <div className="pathBox"><small>INPUT DIRECTORY</small><code>{dash?.folders.input||'data/Input'}</code></div>
    <button className="secondary" disabled={busy} onClick={scan}><RefreshCw size={16}/> Scan Input folder now</button>
    <div className="note">On Render, copy files into the persistent disk's Input directory using an authorized server-side method. Dashboard upload is the easiest option.</div>
   </div>
  </section>
  {msg&&<div className="message">{msg}</div>}
  <section className="panel tablePanel"><div className="tableHead"><div><h3>Recent PDF jobs</h3><p>Automatically refreshed every 5 seconds</p></div><span className="live"><i/> LIVE</span></div>
   <div className="tableWrap"><table><thead><tr><th>PDF file</th><th>Status</th><th>Pages</th><th>Voter records</th><th>Excel</th></tr></thead><tbody>
    {dash?.recent.length?dash.recent.map(d=><tr key={d.id}><td><FileText size={16}/><span>{d.filename}</span>{d.error&&<small className="err">{d.error}</small>}</td><td><Status value={d.status}/></td><td>{d.page_count||'—'}</td><td>{d.records_count||'—'}</td><td>{d.status==='COMPLETED'?<a href={`/api/download/${encodeURIComponent(d.filename.replace(/\\.pdf$/i,'.xlsx'))}`}><Download size={15}/> Download</a>:'—'}</td></tr>):<tr><td colSpan={5} className="empty">No PDFs registered yet. Upload a PDF to begin.</td></tr>}
   </tbody></table></div>
  </section>
  <footer>ElectoralRoll Pro · Local OCR processing · Verify extracted records against the original PDF before use.</footer>
 </main>
}
function Stat({label,value,icon}:{label:string;value:string|number;icon:React.ReactNode}){return <div className="stat"><div className="statIcon">{icon}</div><div><small>{label}</small><strong>{value}</strong></div></div>}
function Status({value}:{value:string}){const c=value==='COMPLETED'?'green':value==='FAILED'?'red':value==='PROCESSING'?'blue':'amber';return <span className={`status ${c}`}>{value}</span>}
