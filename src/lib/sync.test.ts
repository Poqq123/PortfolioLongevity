import {expect,it} from "vitest";
import {deliver,queued,saveQueue,keyFor,type Store,type Pending,type Remote} from "./sync";
import {defaultSettings,type StorageLike} from "./storage";
import {restoreBackup} from "./backup";

const plan={id:"a",name:"Example",savedAt:1,settings:defaultSettings};
const job:Pending={id:"a",owner:"user-a",plan,revision:0};
function fixture(){
  const records=new Map<string,Remote>();
  const storage=new Map<string,string>();
  const local:StorageLike={setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)??null,removeItem:k=>storage.delete(k)};
  const store:Store={
    list:async()=>[...records.values()],
    write:async data=>{
      if((records.get(data.id)?.revision??0)!==data.revision)return false;
      records.set(data.id,{...data,revision:data.revision+1,timestamp:"now"});return true;
    }
  };
  return {local,store,records};
}
it("isolates pending actions, disconnects and retries lost acknowledgements",async()=>{
  const {store,local,records}=fixture();
  saveQueue(local,job.owner,[job]);
  expect(queued(local,"user-b")).toEqual([]);
  expect(()=>saveQueue(local,"user-b",[job])).toThrow();
  await expect(deliver(store,job,()=>false)).rejects.toThrow();
  expect(records.size).toBe(0);
  await expect(deliver({...store,write:async j=>{await store.write(j);throw Error("interrupted")}},job)).rejects.toThrow();
  expect(await deliver(store,queued(local,job.owner)[0])).toBe(true);
  expect(records.get("a")?.revision).toBe(1);
  saveQueue(local,job.owner,[]);
  expect(local.getItem(keyFor(job.owner))).toBeNull();
});
it("requires conflict resolution before replacing a cloud copy or deleting a changed version",async()=>{
  const {store,local,records}=fixture();
  await deliver(store,job);
  const edit={...job,revision:1,plan:{...plan,settings:{...defaultSettings,seed:5}}};
  const deletion={...job,revision:1,plan:null};
  saveQueue(local,job.owner,[deletion]);
  expect(await deliver(store,edit)).toBe(true);
  expect(await deliver(store,queued(local,job.owner)[0])).toBe(false);
  expect(await deliver(store,{...job,revision:1})).toBe(false);
  const copies=restoreBackup([plan],[edit.plan]);
  expect(copies.plans.length).toBe(2);
  expect(restoreBackup(copies.plans,[edit.plan]).added).toHaveLength(0);
  expect(await deliver(store,{...deletion,revision:2})).toBe(true);
  expect(records.get("a")?.plan).toBeNull();
  expect(await deliver(store,edit)).toBe(false);
});
