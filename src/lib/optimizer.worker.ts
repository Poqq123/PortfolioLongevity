import {optimize} from "./optimizer";
import {findWays} from "./ways";

self.onmessage=({data})=>{
  if(data.kind==="ways"){
    self.postMessage({ways:findWays(data.plan,data.draws)});
    return;
  }
  try{
    const result=optimize(data.plan,data.limits,progress=>self.postMessage({progress}));
    self.postMessage({result});
  }catch{self.postMessage({error:true})}
};
