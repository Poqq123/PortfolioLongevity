import {readPlans,SETTINGS_VERSION,samePlan,type SavedPlan,type StorageLike} from "./storage";
import type {SupabaseClient} from "@supabase/supabase-js";

export interface Remote{
  id:string;
  owner:string;
  revision:number;
  timestamp:string;
  plan:SavedPlan|null;
}
export type Pending=Omit<Remote,"timestamp">;
export interface Store{
  list:()=>Promise<Remote[]>;
  write:(job:Pending)=>Promise<boolean>;
}

function decode(raw:unknown,id:string){
  if(raw===null)return null;
  const result=readPlans([raw]);
  if(result.unreadable||result.plans[0]?.id!==id)throw Error("Unreadable plan");
  return result.plans[0];
}
export function cloud(client:SupabaseClient,owner:string):Store{
  const table=()=>client.from("longview_plans");
  return {
    async list(){
      const {data,error}=await table().select("owner_id,plan_id,revision,updated_at,payload").eq("owner_id",owner);
      if(error)throw error;
      return data.map(row=>{
        if(row.owner_id!==owner||(row.payload!==null&&row.payload?.version!==SETTINGS_VERSION))throw Error("Incompatible cloud record");
        return {id:row.plan_id,owner,revision:row.revision,timestamp:row.updated_at,plan:row.payload===null?null:decode(row.payload.plan,row.plan_id)};
      });
    },
    async write(job){
      if(job.owner!==owner)throw Error("Session changed");
      const payload=job.plan?{version:SETTINGS_VERSION,plan:job.plan}:null;
      const request=job.revision===0?table().insert({plan_id:job.id,payload}):
        table().update({payload}).eq("owner_id",owner).eq("plan_id",job.id).eq("revision",job.revision);
      const {data,error}=await request.select("revision");
      if(error?.code==="23505")return false;
      if(error)throw error;
      return data.length===1;
    }
  };
}
export const keyFor=(owner:string)=>"longview:queue:2:"+owner;
export function queued(storage:StorageLike,owner:string):Pending[]{
  const raw=JSON.parse(storage.getItem(keyFor(owner))??"[]");
  if(!Array.isArray(raw))throw Error("Invalid queue");
  return raw.map(job=>{
    if(job.owner!==owner||!Number.isSafeInteger(job.revision)||job.revision<0)throw Error("Queue mismatch");
    return {...job,plan:decode(job.plan,job.id)};
  });
}
export function saveQueue(storage:StorageLike,owner:string,list:Pending[]){
  if(list.some(j=>j.owner!==owner))throw Error("Session changed");
  if(list.length)storage.setItem(keyFor(owner),JSON.stringify(list));
  else storage.removeItem(keyFor(owner));
}
export function equivalent(left:SavedPlan|null,right:SavedPlan|null){
  return !left||!right?left===right:left.name===right.name&&samePlan(left.settings,right.settings);
}
/** Compare the exact revision first seen by this device. On a lost response,
 * recognize our own completed write before deciding that it is a conflict. */
export async function deliver(store:Store,job:Pending,active:()=>boolean=()=>true){
  const current=(await store.list()).find(row=>row.id===job.id&&row.owner===job.owner);
  if(!active())throw Error("Disconnected");
  if(current&&equivalent(current.plan,job.plan))return true;
  if((current?.revision??0)!==job.revision)return false;
  return store.write(job);
}
