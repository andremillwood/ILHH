import { useState } from "react";

type Preview = {campaign:string;total:number;eligible:number;excluded:number;digest:string;subject:string;body:string;from:string;replyTo:string};
type Result = {accepted:number;eligible:number;remaining:number;stopped:string|null};

export default function NyeGuestEmail({authHeader}: {authHeader:string}) {
  const [open,setOpen]=useState(false);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [file,setFile]=useState<File|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<Result|null>(null);
  const [confirm,setConfirm]=useState(false);
  const endpoint="/api/admin?resource=nye_guest_email";
  async function review() {
    setBusy(true);setError("");setPreview(null);setConfirm(false);setFile(null);setResult(null);
    try {
      const res=await fetch(endpoint,{headers:{Authorization:authHeader},cache:"no-store"});
      const data=await res.json();
      if(!res.ok) throw new Error(data?.error||"Unable to verify guests.");
      setPreview(data);
    } catch(err) {setError(err instanceof Error?err.message:"Unable to verify guests.");}
    finally {setBusy(false)}
  }
  async function send() {
    if (!preview||!file||!confirm||busy||result?.remaining===0) return;
    setBusy(true);setError("");setResult(null);
    try {
      if (![2475364,2302326].includes(file.size)||file.type!=="image/png") throw new Error("Choose the original approved Gatsby PNG.");
      const flyer=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]||"");reader.onerror=reject;reader.readAsDataURL(file);
      });
      const response=await fetch(endpoint,{method:"POST",headers:{Authorization:authHeader,"Content-Type":"application/json"},
        body:JSON.stringify({campaign:preview.campaign,count:preview.eligible,digest:preview.digest,confirm:true,flyer}),cache:"no-store"});
      const data=await response.json();
      if(!response.ok) throw new Error(data?.error||"Send outcome could not be verified.");
      setResult(data);setConfirm(false);
    } catch(err){setError(err instanceof Error?err.message:"Send outcome could not be verified.")}
    finally{setBusy(false)}
  }
  return <section className="mb-6 rounded-lg border border-white/20 bg-black/40 p-4" aria-label="NYE guest email">
    <button type="button" className="min-h-11 font-heading text-amber-200" onClick={()=>{setOpen(!open);if(!open&&!preview) void review()}} aria-expanded={open}>Email confirmed NYE guests</button>
    {open&&<div className="space-y-3">
      <p className="text-sm text-gray-300">One-time event update for earlier guests only. New guests receive their own confirmation. Ends Dec 30, 6 p.m.</p>
      {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
      {preview&&<>
        <p className="text-white font-bold">{preview.eligible} eligible confirmed guests ({preview.excluded} excluded)</p>
        <p className="text-sm text-gray-300">From: {preview.from} · Replies: {preview.replyTo}</p>
        <p className="font-bold text-white">{preview.subject}</p>
        <p className="whitespace-pre-line text-sm text-gray-200">{preview.body}</p>
        <label className="block text-sm text-white">Exact approved Gatsby flyer<input type="file" accept="image/png" className="mt-2 block w-full min-w-0 text-sm" disabled={busy||result?.remaining===0} onChange={e=>{setFile(e.target.files?.[0]||null);setConfirm(false)}} /></label>
        <label className="flex items-center gap-2 text-sm text-white"><input type="checkbox" checked={confirm} disabled={busy||!file||result?.remaining===0} onChange={e=>setConfirm(e.target.checked)} /> Send this one approved event update individually to {preview.eligible} confirmed guests</label>
        <div className="flex flex-wrap gap-2"><button type="button" className="min-h-11 rounded bg-amber-300 px-4 py-2 font-bold text-black disabled:opacity-40" disabled={!confirm||!file||busy||preview.eligible===0||result?.remaining===0} onClick={()=>void send()}>{busy?"Working…":"Send approved email"}</button><button type="button" className="min-h-11 rounded border border-white/30 px-4 py-2 text-white" disabled={busy} onClick={()=>void review()}>Refresh count</button></div>
      </>}
      {!preview&&!busy&&<button type="button" className="min-h-11 text-amber-200" onClick={()=>void review()}>Try again</button>}
      {busy&&<p role="status">Working. Keep this page open.</p>}
      {result&&<p role="status" className="text-sm text-emerald-200">Provider accepted or previously accepted {result.accepted} of {result.eligible}. {result.remaining ? result.remaining+" not confirmed; stopped ("+result.stopped+"). Do not assume delivery." : "All confirmed by provider."}</p>}
    </div>}
  </section>
}
