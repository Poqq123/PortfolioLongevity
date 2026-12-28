import {useState,useEffect,useMemo,useRef} from "react";
import {createClient,type SupabaseClient} from "@supabase/supabase-js";
import {cloud,deliver,queued,saveQueue,type Pending,type Remote} from "../lib/sync";
import {loadSavedPlans,writeSavedPlans,type SavedPlan,type StorageLike} from "../lib/storage";
import {restoreBackup} from "../lib/backup";
import {currency} from "../lib/projection";

interface Props{
  storage:StorageLike;
  plans:SavedPlan[];
  change:(plans:SavedPlan[])=>void;
  url:string;
  apiKey:string;
  close:()=>void;
}
export default function Cloud(props:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [client]=useState(()=>createClient(props.url,props.apiKey,{auth:{persistSession:false,detectSessionInUrl:false,autoRefreshToken:false}}));
  const [owner,setOwner]=useState("");
  const [email,setEmail]=useState("");
  const [message,tell]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>{el.close()};
  },[]);
  async function disconnect(){
    setOwner("");
    try{await client.auth.signOut({scope:"local"})}finally{props.close()}
  }
  return <dialog ref={dialog} className="sync-dialog" aria-label="Optional cloud sync" onCancel={e=>{e.preventDefault();void disconnect()}}>
    <div className="tools">
      <h2>Sync saved plans</h2>
      {owner?<Connected {...props} owner={owner} client={client} email={email}/>:<form className="tools" onSubmit={async e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget);
        setBusy(true);
        try{
          if(!email){
            const address=String(data.get("email")).trim();
            const result=await client.auth.signInWithOtp({email:address});
            if(result.error)throw result.error;
            setEmail(address);tell("Check your inbox for the sign-in code.");
          }else{
            const result=await client.auth.verifyOtp({email,token:String(data.get("code")).trim(),type:"email"});
            if(!result.data.user)throw Error();
            setOwner(result.data.user.id);tell("");
          }
        }catch{tell("Sign-in failed. Check the code and your connection.")}
        finally{setBusy(false)}
      }}>
        <p>Signing in sends your email to Supabase. Only plans you explicitly upload leave this device. Closing this window signs you out.</p>
        {!email?<label>Email<input key="email" name="email" type="email" required/></label>:<label>Code for {email}<input key="code" name="code" inputMode="numeric" autoComplete="one-time-code" required/></label>}
        <button disabled={busy} className="btn btn-outline">{email?"Verify code":"Email a sign-in code"}</button>
        {email&&<button type="button" className="link-btn" onClick={()=>{setEmail("");tell("")}}>Start over</button>}
      </form>}
      <p role="status">{message}</p>
      <button type="button" className="link-btn" onClick={disconnect}>{owner?"Disconnect and sign out":"Close"}</button>
    </div>
  </dialog>
}

function Preview({plan}:{plan:SavedPlan|null}){
  if(!plan)return <span>Deleted</span>;
  return <details>
    <summary>{plan.name} · {currency(plan.settings.values.portfolio)} · {currency(plan.settings.values.spend)}/mo</summary>
    <pre>{JSON.stringify(plan,null,2)}</pre>
  </details>
}

function Connected({client,owner,storage,plans,change,email}:Props & {client:SupabaseClient;owner:string;email:string}){
  const store=useMemo(()=>cloud(client,owner),[client,owner]);
  const [rows,update]=useState<Remote[]>([]);
  const [jobs,pending]=useState<Pending[]>([]);
  const [conflicts,flag]=useState<string[]>([]);
  const [status,tell]=useState("Checking for changes…");
  const [busy,lock]=useState(false);
  const [selected,select]=useState("");
  const [deleting,confirm]=useState("");
  const live=useRef(false);
  const attempt=useRef(0);
  const active=plans.find(p=>p.id===selected);
  function preserve(...items:(SavedPlan|null|undefined)[]){
    const restored=restoreBackup(loadSavedPlans(storage),items.filter((p):p is SavedPlan=>!!p));
    if(!writeSavedPlans(storage,restored.plans)){tell("Storage unavailable. No cloud changes made.");return false}
    change(restored.plans);
    tell(restored.added.length?"A separate copy was saved locally.":"This version is already saved locally.");
    return true;
  }
  async function refresh(add?:Pending,discard?:string){
    const number=++attempt.current;
    const current=()=>live.current&&number===attempt.current;
    lock(true);
    try{
      let list=queued(storage,owner);
      if(add||discard){
        list=list.filter(item=>item.id!==(add?.id??discard));
        if(add)list.push(add);
        saveQueue(storage,owner,list);
      }
      pending(list);
      if(!navigator.onLine){tell("Offline. Queued actions resume on reconnect or next sign-in.");return}
      const conflicts:string[]=[];
      for(const job of list){
        if(!current())return;
        if(await deliver(store,job,current)){
          if(!current())return;
          // A newer pending edit in another tab must survive this acknowledgement.
          const saved=queued(storage,owner).filter(x=>JSON.stringify(x)!==JSON.stringify(job));
          saveQueue(storage,owner,saved);
          pending(saved);
        }else conflicts.push(job.id);
      }
      const latest=await store.list();
      if(current()){
        update(latest);flag(conflicts);
        tell(conflicts.length?"Choose which version to keep in the cloud. Both versions will be saved locally.":"Up to date with the server. Local edits stay here until you select Upload.");
      }
    }catch{if(current())tell("Sync unavailable. Local plans are unchanged. Check stored actions below before retrying.")}
    finally{if(current())lock(false)}
  }
  useEffect(()=>{
    live.current=true;
    const resume=()=>void refresh();
    const timer=window.setTimeout(resume,0);
    window.addEventListener("online",resume);
    return ()=>{live.current=false;window.clearTimeout(timer);window.removeEventListener("online",resume)};
    // One session owns the request lifecycle, independent of selected UI state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[owner,store,storage]);
  return <>
    <p>{email} · Queued snapshots are stored on this device until sent or cancelled. Sign out leaves local plans and pending actions intact.</p>
    <label>Choose a local plan<select value={selected} onChange={e=>select(e.target.value)}>
      <option value="">No plan selected</option>{plans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    {active&&<>
      <p>Review the name, identifier, date and all plan settings before sending. Account balances and income names are included.</p>
      <Preview plan={active}/>
      <button className="btn btn-outline" disabled={busy||jobs.some(j=>j.id===active.id)} onClick={()=>{

        // Existing differing records always need an explicit comparison.
        void refresh({owner,id:active.id,plan:active,revision:0});
      }}>Upload selected plan</button>
    </>}
    <p role="status">{status}</p>
    <button className="link-btn" disabled={busy} onClick={()=>void refresh()}>Refresh and retry</button>
    {jobs.map(job=>{
      const row=rows.find(r=>r.id===job.id);
      const conflict=conflicts.includes(job.id)&&row;
      return <div key={job.id} className="choice">
        <b>Pending {job.plan?"upload":"deletion"}</b><Preview plan={job.plan}/>
        {conflict&&row?<><b>Cloud version · revision {row.revision}</b><Preview plan={row.plan}/>
          <button className="btn btn-outline" disabled={busy} onClick={()=>{if(preserve(job.plan,row.plan))void refresh({...job,revision:row.revision})}}>{job.plan?"Use pending version":"Confirm cloud deletion"}</button>
          <button className="btn btn-outline" disabled={busy} onClick={()=>{if(preserve(job.plan,row.plan))void refresh(undefined,job.id)}}>Keep cloud version</button></>
          :<button className="link-btn" disabled={busy} onClick={()=>void refresh(undefined,job.id)}>Cancel pending action</button>}
      </div>
    })}
    <h3>Cloud copies</h3>
    {rows.map(r=>r.plan&&<div key={r.id} className="choice">
      <Preview plan={r.plan}/><p>Revision {r.revision} · {new Date(r.timestamp).toLocaleString()}</p>
      <button className="link-btn" onClick={()=>preserve(r.plan)}>Save a local copy</button>
      <button className="link-btn" disabled={busy||jobs.some(j=>j.id===r.id)} onClick={()=>{
        if(deleting!==r.id){confirm(r.id);return}
        confirm("");void refresh({id:r.id,revision:r.revision,owner,plan:null});
      }}>{deleting===r.id?"Confirm deletion from cloud only":"Delete cloud copy"}</button>
    </div>)}
  </>
}
