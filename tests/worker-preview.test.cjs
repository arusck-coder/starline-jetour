const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async()=>{
 const root=path.join(__dirname,'..');
 const source=fs.readFileSync(path.join(root,'worker/src/index.js'),'utf8');
 const config=fs.readFileSync(path.join(root,'wrangler.toml'),'utf8');
 const previewConfig=config.slice(config.indexOf('[previews.vars]'));
 assert.match(previewConfig,/JETOUR_PREVIEW_ONLY\s*=\s*"1"/);
 assert.doesNotMatch(previewConfig,/database_id|STARLINE_PASSWORD|APP_ACCESS_KEY|\[previews\.triggers\]/);
 const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default;
 const fail=(name)=>{throw Error('Preview touched '+String(name))};
 const previewEnv=new Proxy({JETOUR_PREVIEW_ONLY:'1'},{get(target,key){if(key==='JETOUR_PREVIEW_ONLY')return target[key];return fail(key)}});
 const oldFetch=global.fetch;
 global.fetch=()=>fail('external fetch');
 try {
  const request=(pathname,method='GET')=>new Request('https://preview.example'+pathname,{method,headers:{origin:'https://arusck-coder.github.io',authorization:'Bearer test-only'}});
  const health=await worker.fetch(request('/health'),previewEnv);
  assert.equal(health.status,200);assert.deepEqual(await health.json(),{ok:true,preview:true});
  for(const [method,route] of [['GET','/api/status'],['GET','/api/comfort'],['POST','/api/comfort'],['GET','/api/track'],['GET','/api/battery-history'],['GET','/api/mileage-history'],['GET','/api/events'],['GET','/api/warmups'],['POST','/api/command'],['POST','/api/warmup/start'],['OPTIONS','/api/status'],['GET','/unknown']]){
   const response=await worker.fetch(request(route,method),previewEnv);
   assert.equal(response.status,403,method+' '+route);
  }
  await worker.scheduled({},previewEnv,{waitUntil:()=>fail('scheduled work')});
  const prodEnv={ALLOWED_ORIGIN:'https://arusck-coder.github.io',APP_ACCESS_KEY:'different-test-key'};
  const prodHealth=await worker.fetch(request('/health'),prodEnv);
  assert.deepEqual(await prodHealth.json(),{ok:true});
  const prodUnauthorized=await worker.fetch(request('/api/status'),prodEnv);
  assert.equal(prodUnauthorized.status,401);
 } finally {global.fetch=oldFetch}
 console.log('PASS: isolated preview health, blocked vehicle/data routes and cron, unchanged production health/auth; no network or production resources accessed');
})().catch(error=>{console.error(error);process.exitCode=1});
