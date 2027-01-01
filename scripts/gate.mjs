import {setTimeout as delay} from "node:timers/promises";
import {pathToFileURL} from "node:url";

// Asks GitHub once. An outage or its request limit can pass, so those come back as a
// problem to wait out; a refusal that waiting can't change stops the build at once.
async function askGitHub(url,request){
  let response;
  try{
    response=await request(url,{headers:{Accept:"application/vnd.github+json"},signal:AbortSignal.timeout(12000)});
    if(response.ok){
      const data=await response.json();
      return Array.isArray(data?.workflow_runs)?{runs:data.workflow_runs}:{problem:"an unreadable answer"};
    }
  }catch(error){return {problem:error?.name==="TimeoutError"?"no answer in time":"no usable answer"};}
  const status=response.status;
  if(status>=400&&status<500&&![403,408,429].includes(status))throw Error("Cannot verify Longview CI: GitHub answered "+status);
  const limited=response.headers?.get("x-ratelimit-remaining")==="0";
  return {problem:"error "+status+(limited?" (request limit reached)":"")};
}

// Only an actual push of this commit is eligible. Unavailable status fails closed.
export async function checkProduction(env,request=fetch,sleep=delay){
  if(env.VERCEL_ENV!=="production")return;
  const sha=env.VERCEL_GIT_COMMIT_SHA;
  if(!/^[0-9a-f]{40}$/i.test(sha??""))throw Error("Missing production commit");
  const repo="Poqq123/PortfolioLongevity";
  const url="https://api.github.com/repos/"+repo+"/actions/workflows/ci.yml/runs?event=push&head_sha="+sha;
  let problem;
  for(let i=0;i<24;i++){
    const answer=await askGitHub(url,request);
    problem=answer.problem;
    if(problem)console.warn("GitHub gave "+problem+" about Longview CI. Asking again.");
    const run=(answer.runs??[]).filter(r=>r.head_sha===sha&&r.event==="push"&&r.head_repository?.full_name?.toLowerCase()===repo.toLowerCase()).sort((a,b)=>b.id-a.id)[0];
    if(run?.status==="completed"){
      if(run.conclusion==="success")return;
      throw Error("Longview CI did not pass");
    }
    await sleep(20000);
  }
  if(problem)throw Error("Cannot verify Longview CI: GitHub gave "+problem);
  throw Error("Longview CI is pending. Retry after it passes.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await checkProduction(process.env);
