import {test} from "node:test";
import assert from "node:assert/strict";
import {checkProduction} from "./gate.mjs";
const sha="a".repeat(40);
const prod={VERCEL_ENV:"production",VERCEL_GIT_COMMIT_SHA:sha};
const result=(conclusion,head_sha=sha)=>async()=>({ok:true,json:async()=>({workflow_runs:[{
  id:1,event:"push",head_sha,head_repository:{full_name:"Poqq123/PortfolioLongevity"},status:"completed",conclusion
}]})});
test("failures, missing or unrelated checks cannot reach production",async()=>{
  await assert.rejects(checkProduction(prod,result("failure")));
  await assert.rejects(checkProduction(prod,result("success","b".repeat(40)),async()=>{}));
  await assert.rejects(checkProduction(prod,async()=>({ok:false})));
  await assert.rejects(checkProduction({VERCEL_ENV:"production"}));
  await checkProduction(prod,result("success"));
  await checkProduction({VERCEL_ENV:"preview"},result("failure"));
});
