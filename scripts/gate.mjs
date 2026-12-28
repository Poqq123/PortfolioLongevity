import {setTimeout as delay} from "node:timers/promises";
import {pathToFileURL} from "node:url";

// Only an actual push of this commit is eligible. Unavailable status fails closed.
export async function checkProduction(env,request=fetch,sleep=delay){
  if(env.VERCEL_ENV!=="production")return;
  const sha=env.VERCEL_GIT_COMMIT_SHA;
  if(!/^[0-9a-f]{40}$/i.test(sha??""))throw Error("Missing production commit");
  const repo="Poqq123/PortfolioLongevity";
  const url="https://api.github.com/repos/"+repo+"/actions/workflows/ci.yml/runs?event=push&head_sha="+sha;
  for(let i=0;i<24;i++){
    const response=await request(url,{headers:{Accept:"application/vnd.github+json"},signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error("Cannot verify Longview CI");
    const data=await response.json();
    const run=data.workflow_runs.filter(r=>r.head_sha===sha&&r.event==="push"&&r.head_repository?.full_name?.toLowerCase()===repo.toLowerCase()).sort((a,b)=>b.id-a.id)[0];
    if(run?.status==="completed"){
      if(run.conclusion==="success")return;
      throw Error("Longview CI did not pass");
    }
    await sleep(20000);
  }
  throw Error("Longview CI is pending. Retry after it passes.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await checkProduction(process.env);
