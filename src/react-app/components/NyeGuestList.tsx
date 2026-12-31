import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { RefreshCw, Search } from "lucide-react";
import { nyeAdmissionCopy } from "@/shared/holiday-events";
import NyeTableReservation from "@/react-app/components/NyeTableReservation";
import NyeRsvpControls, { NyeStaffRsvpExport } from "@/react-app/components/NyeRsvpControls";

export default function NyeGuestList({ authHeader }: { authHeader: string }) {
  const [state, setState] = useState<{ reservations: Array<{ id: string; name: string; created_at: string; revision:number; edited_at:string|null; party_size?:number }>; total: number; attendeeTotal?:number|null; canCorrectContact?:boolean; canExportRsvp?:boolean } | null>(null);
  const [error, setError] = useState(false);
  const [denied,setDenied]=useState(false);
  const [ownerHeader,setOwnerHeader]=useState<string|null>(null);
  const [exportHeader,setExportHeader]=useState<string|null>(null);
  const [activeTab,setActiveTab]=useState<"find"|"settings">("find");
  const tabId=useId();
  const owner=ownerHeader===authHeader;
  const visibleTab=owner?activeTab:"find";
  const [version, setVersion] = useState(0);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [editor,setEditor]=useState<{id:string;name:string;revision:number;mode:"edit"|"cancel"}|null>(null);
  const [correctedEmail,setCorrectedEmail]=useState("");
  const [attestation,setAttestation]=useState(false);
  const [busy,setBusy]=useState(false);
  const [editError,setEditError]=useState("");
  const [notice,setNotice]=useState("");
  const [openTableId,setOpenTableId]=useState<string|null>(null);
  function openEditor(row:NonNullable<typeof state>["reservations"][number],mode:"edit"|"cancel"){
    setOpenTableId(null);
    setEditor({id:row.id,name:row.name,revision:row.revision,mode});
    setCorrectedEmail("");setAttestation(false);setEditError("");setNotice("");
  }
  async function save(){
    if(!editor||busy||!attestation)return;
    setBusy(true);setEditError("");
    try{
      const body=editor.mode==="cancel"
        ? {action:"cancel",guestId:editor.id,expectedRevision:editor.revision,confirmed:true,tableReconciliationConfirmed:true}
        : {action:"edit",guestId:editor.id,expectedRevision:editor.revision,name:editor.name,...(correctedEmail.trim()?{correctedEmail:correctedEmail.trim(),contactCorrectionConfirmed:true}:{})};
      const response=await fetch("/api/admin?resource=nye_reservations",{method:"PUT",headers:{Authorization:authHeader,"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});
      const data=await response.json();
      if(!response.ok)throw Error(typeof data.error==="string"?data.error:"Could not save. Refresh and verify.");
      setNotice(editor.mode==="cancel"?"RSVP removed from the active guest list. No cancellation email sent.":"Correction saved. No automatic email sent.");
      search(query);
    }catch(e){setEditError(e instanceof Error?e.message:"Could not save. Refresh and verify.");}
    finally{setBusy(false);}
  }

  useEffect(() => {
    const abort = new AbortController();
    setState(null);
    setError(false);
    setDenied(false);
    fetch("/api/admin?resource=nye_reservations", {
      headers: { Authorization: authHeader, ...(query ? { "Content-Type": "application/json" } : {}) },
      method: query ? "POST" : "GET",
      ...(query ? { body: JSON.stringify({ query }) } : {}),
      signal: abort.signal, cache: "no-store",
    }).then((res) => {
      if(res.status===403){setOwnerHeader(null);setExportHeader(null);setDenied(true);throw new Error("Access denied");}
      if (!res.ok) throw new Error("Guest list unavailable");
      return res.json();
    }).then((data) => {
      if (abort.signal.aborted) return;
      if (!Array.isArray(data.reservations) || !Number.isInteger(data.total)) throw new Error("Guest list unavailable");
      setOwnerHeader(data.canCorrectContact===true?authHeader:null);
      setExportHeader(data.canExportRsvp===true?authHeader:null);
      setState(data);
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [authHeader, query, version]);

  function search(value: string) {
    setEditor(null); setOpenTableId(null); setEditError("");
    // Immediately hide previous results so they cannot be mistaken for the next guest.
    setState(null);
    setError(false);
    setQuery(value.trim());
    setVersion(v => v + 1);
  }

  return (
    <section aria-labelledby="nye-guest-list-heading" className="mb-8 rounded-lg border border-amber-300/40 bg-black/50 p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="nye-guest-list-heading" className="font-heading text-2xl text-amber-200">NYE Gate RSVP Lookup</h3>
          <p className="mt-1 text-sm text-gray-300">Dec 31 · {nyeAdmissionCopy}. Admit only the confirmed party size; groups arrive together.</p>
        </div>
        <Link to="/event-admin/nye/gate" className="inline-flex min-h-11 items-center rounded bg-amber-300 px-3 py-2 text-sm font-bold text-black">Open gate check-in</Link>
        <button type="button" onClick={() => search(query)} className="inline-flex min-h-11 items-center gap-2 rounded border border-white/30 px-3 py-2 text-sm text-white">
          <RefreshCw size={16} aria-hidden="true" /> Refresh
        </button>
      </div>
      {owner&&<div role="tablist" aria-label="NYE RSVP administration" className="mb-4 grid grid-cols-2 gap-1 rounded bg-white/5 p-1">
        {(["find","settings"] as const).map(tab=><button type="button" key={tab} id={tabId+"-"+tab} role="tab" aria-selected={visibleTab===tab} aria-controls={tabId+"-panel-"+tab} tabIndex={visibleTab===tab?0:-1}
          className={"min-h-12 rounded px-2 font-bold text-sm "+(visibleTab===tab?"bg-amber-300 text-black":"text-white")}
          onClick={()=>setActiveTab(tab)}
          onKeyDown={e=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(e.key)){e.preventDefault();const next=e.key==="Home"?"find":e.key==="End"?"settings":tab==="find"?"settings":"find";setActiveTab(next);document.getElementById(tabId+"-"+next)?.focus();}}}>
          {tab==="find"?"Find a Guest":"RSVP Settings"}
        </button>)}
      </div>}
      {owner&&<div role="tabpanel" id={tabId+"-panel-settings"} aria-labelledby={tabId+"-settings"} hidden={visibleTab!=="settings"} tabIndex={0}>
        <NyeRsvpControls key={authHeader} authHeader={authHeader} onChanged={()=>search(query)}/>
      </div>}
      <div role={owner?"tabpanel":undefined} id={owner?tabId+"-panel-find":undefined} aria-labelledby={owner?tabId+"-find":undefined} hidden={visibleTab!=="find"} tabIndex={owner?0:undefined}>
      {!owner&&exportHeader===authHeader&&<NyeStaffRsvpExport key={authHeader} authHeader={authHeader}/>}
      <form role="search" aria-label="Find a confirmed NYE RSVP" className="mb-4" onSubmit={(e) => { e.preventDefault(); if (input.trim().length >= 2) search(input); }}>
        <label htmlFor="nye-guest-search" className="mb-2 block text-sm font-bold text-white">Find a guest</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded border border-white/30 bg-black px-3 focus-within:border-amber-300">
            <Search size={18} className="shrink-0 text-amber-200" aria-hidden="true" />
            <input id="nye-guest-search" type="search" inputMode="search" enterKeyHint="search"
              autoComplete="off" spellCheck={false} maxLength={254} value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Name, email or confirmation code"
              className="min-h-11 w-full min-w-0 bg-transparent text-base text-white outline-none placeholder:text-gray-400" />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={input.trim().length < 2} className="min-h-11 flex-1 rounded bg-amber-300 px-4 py-2 font-bold text-black disabled:opacity-40 sm:flex-none">Search</button>
            <button type="button" onClick={() => { setInput(""); search(""); document.getElementById("nye-guest-search")?.focus(); }} className="min-h-11 rounded border border-white/30 px-4 py-2 text-white">Clear</button>
          </div>
        </div>
      </form>
      {notice&&<p role="status" className="mb-3 text-emerald-200">{notice}</p>}
      {input.trim() !== query ? <p role="status" className="text-sm text-gray-300">Enter a guest’s details and tap Search.</p>
        : denied ? <p role="alert" className="text-amber-200">Access denied. Sign in with the approved NYE staff account, or contact the event owner.</p>
        : error ? <p role="alert" className="text-amber-200">Could not verify the list. Check your connection and tap Refresh.</p>
        : !state ? <p role="status">Checking NYE reservations…</p>
        : <>
          <p aria-live="polite" className="mb-3 text-sm text-gray-300">{state.total} {query ? "matching" : "confirmed"} {state.total === 1 ? "reservation" : "reservations"}{!query&&Number.isInteger(state.attendeeTotal)&& <> · <strong className="text-amber-200">{state.attendeeTotal} people</strong></>}</p>
          {state.total > state.reservations.length && <p className="mb-3 text-sm text-amber-200">Showing {state.reservations.length} of {state.total}. Search by name, email or code to find any confirmed RSVP.</p>}
          {state.reservations.length === 0 ? <p className="py-4 text-white">{query ? "No matching confirmed RSVP. Check the spelling, email or confirmation code." : "No NYE reservations yet."}</p> : (
            <ul className="divide-y divide-white/15" aria-label="Confirmed reservations">
              {state.reservations.map(row => (
                <li key={row.id} className="grid gap-1 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
                  <span className="min-w-0 break-words font-bold text-white"><span className="mb-1 block text-xs font-semibold text-emerald-300">RSVP confirmed · {(row.party_size??1)===1?"1 person":`${row.party_size} people`}</span>{row.name}{row.edited_at&&<span className="block text-xs text-amber-200">Staff-entered or corrected · no automatic email</span>}</span>
                  <code className="break-all text-gray-200" title="Confirmation code">{row.id}</code>
                  <time dateTime={row.created_at} className="text-gray-400">{new Date(row.created_at).toLocaleString("en-JM", { timeZone: "America/Jamaica" })}</time>
                  <div className="flex flex-wrap gap-2 sm:col-span-3">
                    <button type="button" onClick={()=>{setEditor(null);setOpenTableId(openTableId===row.id?null:row.id);}} disabled={busy} className="min-h-10 rounded border border-amber-300/50 px-3 text-amber-200">Table reservation</button>
                    <button type="button" disabled={busy} onClick={()=>openEditor(row,"edit")} className="min-h-10 rounded border border-white/30 px-3 text-sm text-white">Edit RSVP</button>
                    <button type="button" disabled={busy} onClick={()=>openEditor(row,"cancel")} className="min-h-10 rounded border border-rose-400/50 px-3 text-sm text-rose-200">Remove RSVP</button>
                  </div>
                  {openTableId===row.id&&<div className="sm:col-span-3"><NyeTableReservation authHeader={authHeader} guestId={row.id} guestName={row.name}/></div>}
                  {editor?.id===row.id&&<div className="space-y-3 rounded border border-amber-200/30 bg-black p-3 sm:col-span-3">
                    <h4 className="font-bold text-white">{editor.mode==="edit"?"Correct RSVP":"Remove this RSVP?"}</h4>
                    {editor.mode==="edit"?<>
                      <label className="block text-white text-sm">Guest name<input className="mt-1 w-full rounded border border-white/30 bg-black p-2" value={editor.name} maxLength={100} disabled={busy} onChange={e=>setEditor({...editor,name:e.target.value})}/></label>
                      {state.canCorrectContact&&<label className="block text-white text-sm">Correct email (optional)<input type="email" className="mt-1 w-full rounded border border-white/30 bg-black p-2" value={correctedEmail} disabled={busy} onChange={e=>setCorrectedEmail(e.target.value)}/></label>}
                      <p className="text-sm text-gray-300">The original confirmation code remains. Correct typos only, not ticket transfers. Automatic emails are suspended for this edited record.</p>
                    </>:<p className="text-sm text-gray-300">This removes {row.name}’s entire RSVP from the active gate list and frees {row.party_size??1} {(row.party_size??1)===1?"place":"places"}. Their original record and code stay in the audit trail. No cancellation email will be sent. Reconcile any connected table with the venue and contact the guest separately.</p>}
                    <label className="flex items-start gap-2 text-white text-sm"><input type="checkbox" checked={attestation} onChange={e=>setAttestation(e.target.checked)} disabled={busy}/>{editor.mode==="edit"?"I verified these details and understand no automatic email will be sent.":"I confirm this removal and will reconcile any table and guest notification separately."}</label>
                    {editError&&<p role="alert" className="text-rose-200">{editError}</p>}
                    <div className="flex gap-2">
                      <button type="button" disabled={busy||!attestation} onClick={()=>void save()} className="min-h-10 rounded bg-amber-300 px-4 font-bold text-black disabled:opacity-50">{busy?"Saving…":editor.mode==="edit"?"Save correction":"Confirm removal"}</button>
                      <button type="button" disabled={busy} onClick={()=>setEditor(null)} className="min-h-10 rounded border border-white/30 px-3 text-white">Back</button>
                    </div>
                  </div>}
                </li>
              ))}
            </ul>
          )}
        </>}
      </div>
    </section>
  );
}

