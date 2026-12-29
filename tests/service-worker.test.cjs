const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
(async()=>{
 const handlers={},deleted=[],cached=new Map();let installed=[],claimed=false,skipped=false,network='ok';
 const cache={addAll:async requests=>{installed=requests;for(const r of requests)cached.set(r.url,{ok:true,status:200,clone(){return this}})},put:async(k,v)=>cached.set(typeof k==='string'?k:k.url,v),match:async k=>cached.get(typeof k==='string'?k:k.url)};
 function Request(url,options){this.url=url;this.options=options}
 const response={ok:true,status:200,clone(){return this}},bad={ok:false,status:503,clone(){return this}};
 const sandbox={Request,URL,Response:{error:()=>({error:true})},fetch:async()=>{if(network==='offline')throw Error('offline');return network==='bad'?bad:response},caches:{open:async()=>cache,keys:async()=>['jetour-connect-shell-v39-static','unrelated-pwa','jetour-connect-shell-v40-static','jetour-connect-shell-v41-cockpit','jetour-connect-shell-v42-command','jetour-connect-shell-v43-climate','jetour-connect-shell-v44-dashboard','jetour-connect-shell-v45-surround','jetour-connect-shell-v46-events','jetour-connect-shell-v47-header','jetour-connect-shell-v48-engine-timer','jetour-connect-shell-v49-commands','jetour-connect-shell-v50-graphite','jetour-connect-shell-v51-studio','jetour-connect-shell-v52-cabin','jetour-connect-shell-v53-studio-edge','jetour-connect-shell-v54-service-reminders','jetour-connect-shell-v55-timer-climate-confirmation','jetour-connect-shell-v56-events-refresh-diagnostics','jetour-connect-shell-v57-studio-floor-off-state'],delete:async key=>deleted.push(key)},self:{location:{origin:'https://test.example'},addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:async()=>{skipped=true},clients:{claim:async()=>{claimed=true}}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8'),sandbox);
 async function lifecycle(name){let promise;handlers[name]({waitUntil:p=>promise=p});await promise}
 async function request(url,mode='same-origin',method='GET'){let promise;handlers.fetch({request:{url,mode,method},respondWith:p=>promise=p});return promise}
 await lifecycle('install');assert.equal(installed.length,16);assert.ok(installed.every(r=>r.options.cache==='reload'));assert.ok(skipped);
 await lifecycle('activate');assert.deepEqual(deleted,['jetour-connect-shell-v39-static','jetour-connect-shell-v40-static','jetour-connect-shell-v41-cockpit','jetour-connect-shell-v42-command','jetour-connect-shell-v43-climate','jetour-connect-shell-v44-dashboard','jetour-connect-shell-v45-surround','jetour-connect-shell-v46-events','jetour-connect-shell-v47-header','jetour-connect-shell-v48-engine-timer','jetour-connect-shell-v49-commands','jetour-connect-shell-v50-graphite','jetour-connect-shell-v51-studio','jetour-connect-shell-v52-cabin','jetour-connect-shell-v53-studio-edge','jetour-connect-shell-v54-service-reminders','jetour-connect-shell-v55-timer-climate-confirmation','jetour-connect-shell-v56-events-refresh-diagnostics','jetour-connect-shell-v57-studio-floor-off-state']);assert.ok(claimed);assert.ok(handlers.push);assert.ok(handlers.notificationclick);
 assert.equal(await request('https://test.example/starline-jetour/','navigate'),response);
 network='offline';assert.equal(await request('https://test.example/starline-jetour/?source=homescreen','navigate'),response);
 network='bad';assert.equal(await request('https://test.example/starline-jetour/','navigate'),response);
 assert.equal(await request('https://worker.example/api/status'),undefined);
 assert.equal(await request('https://test.example/path','same-origin','POST'),undefined);
 console.log('PASS: service worker install, scope-safe eviction, push and click listeners, offline/503 navigation fallback, no caching of remote requests or POST');
})().catch(error=>{console.error(error);process.exitCode=1});


// The production polling function is executed against a fake clock: no network or vehicle calls.
{
 const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const start=html.indexOf('  function refreshStatusIfNeeded('),end=html.indexOf('  function resumeVehicle()',start);
 assert.ok(start>=0&&end>start);
 let now=1000000;const calls=[];
 const ctx={Date:{now:()=>now},document:{visibilityState:'visible'},navigator:{onLine:true},apiKey:'mock',statusRequest:null,statusKeyRejected:false,starlineBackoffUntil:0,statusRetryAt:0,lastResumeAt:0,lastStatusAt:now-120000,lastFullStatusAt:now-120000,apiConnected:true,liveVehicle:{engineRunning:false},engineCommandState:'idle',armCommandState:'idle',STATUS_REFRESH_MS:1800000,IDLE_STATUS_MS:120000,RUNNING_STATUS_MS:30000,checkApi:(...args)=>calls.push(args)};
 vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);
 ctx.refreshStatusIfNeeded();assert.deepEqual(calls.pop(),[true,true]);
 ctx.liveVehicle.engineRunning=true;ctx.lastStatusAt=now-30000;ctx.refreshStatusIfNeeded();assert.deepEqual(calls.pop(),[true,true]);
 ctx.statusRetryAt=now+1000;ctx.refreshStatusIfNeeded();assert.equal(calls.length,0);
 ctx.statusRetryAt=0;ctx.apiConnected=false;ctx.refreshStatusIfNeeded();assert.deepEqual(calls.pop(),[true,true]);
 ctx.starlineBackoffUntil=now+1000;ctx.refreshStatusIfNeeded(true);assert.equal(calls.length,0);
 console.log('PASS idle 2 min, running 30 sec, automatic recovery and rate-limit backoff');
}
