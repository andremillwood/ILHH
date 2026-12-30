import { useState } from "react";
import { Link } from "react-router";
import { useAuth, useAuthHeader } from "@/lib/AuthContext";
import NyeGuestList from "@/react-app/components/NyeGuestList";

export default function NyeEventAdmin() {
  const { user, loading, signInWithGoogle, signOut }=useAuth();
  const authHeader=useAuthHeader();
  const [error,setError]=useState("");
  async function signIn(){
    try{
      sessionStorage.setItem("ilhh:post-auth-event-admin","nye");
      await signInWithGoogle();
    }catch{setError("Sign-in could not be started. Try again.");}
  }
  return <main className="min-h-screen bg-black text-white p-4 sm:p-8">
    <div className="mx-auto max-w-5xl">
      <header className="flex flex-wrap justify-between items-center gap-3 pb-5">
        <div><p className="text-xs font-bold uppercase tracking-widest text-amber-200">I Luv Hip Hop</p><h1 className="text-3xl font-bold">NYE event administration</h1></div>
        {user&&<button className="min-h-11 border border-white/30 rounded px-3" onClick={()=>void signOut()}>Sign out</button>}
      </header>
      {loading?<p role="status">Checking sign-in…</p>:!user?
        <section className="rounded border border-amber-200/30 p-4">
          <p className="mb-2">Sign in with the Google account authorized for this event.</p>
          <button className="min-h-11 rounded bg-amber-300 px-4 py-2 text-black font-bold" onClick={()=>void signIn()}>Continue with Google</button>
          {error&&<p role="alert" className="mt-2 text-rose-200">{error}</p>}
        </section>:authHeader?
        <><Link to="/event-admin/nye/gate" className="mb-4 inline-flex min-h-12 items-center rounded-lg bg-amber-300 px-4 font-bold text-black">Open NYE Gate</Link><p className="mb-4 text-sm text-gray-300">Private event workspace · Guest access is checked by the server. Only authorized NYE staff can see guest records.</p><NyeGuestList authHeader={authHeader}/></>:
        <p role="alert">Session unavailable. Sign out and sign in again.</p>}
    </div>
  </main>;
}
