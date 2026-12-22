const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
(async()=>{
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{subtle:{digest:async(algo,bytes)=>Uint8Array.from(createHash(algo.replace('-','').toLowerCase()).update(bytes).digest()).buffer}}});
 const source=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
 const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default;
 const env={APP_ACCESS_KEY:'test',ALLOWED_ORIGIN:'https://test.example',STARLINE_APP_ID:'mock',STARLINE_APP_SECRET:'mock',STARLINE_LOGIN:'mock',STARLINE_PASSWORD:'mock'};
 let eventMode='ok',calls=[],stored=[{eventKey:'cached',timestamp:1700000000,eventId:21,groupId:null,description:'Автомобиль поставлен под охрану'}];
 env.DB={prepare(sql){return {bind(...values){return {async all(){assert.match(sql,/SELECT event_key/);return {results:stored}},async run(){if(sql.startsWith('INSERT INTO starline_events'))stored=[{eventKey:values[0],timestamp:values[1],eventId:values[2],groupId:values[3],description:values[4]}];return {meta:{changes:1}}}}}}}};
 const originalFetch=global.fetch;
 global.fetch=async(input,init={})=>{
   const url=new URL(input),p=url.pathname;calls.push(p);
   if(p.endsWith('/application/getCode/'))return Response.json({state:1,desc:{code:'mock-code'}});
   if(p.endsWith('/application/getToken/'))return Response.json({state:1,desc:{token:'mock-token'}});
   if(p.endsWith('/user/login/'))return Response.json({state:1,desc:{user_token:'mock-user-token'}});
   if(p.endsWith('/auth.slid'))return new Response(JSON.stringify({user_id:'mock-user'}),{headers:{'set-cookie':'slnet=mock-cookie; Path=/'}})
   if(p.endsWith('/user_info'))return Response.json({code:200,devices:[{device_id:'mock-vehicle',status:1,car_state:{arm:1,ign:0,r_start:0}}],shared_devices:[]});
   if(p.endsWith('/mock-vehicle/events')){
     assert.equal(init.method,'POST');
     assert.match(new Headers(init.headers).get('cookie'),/slnet=mock-cookie/);
     if(eventMode==='fail')return Response.json({code:503,codestring:'events unavailable'},{status:503});
     return Response.json({code:200,events:[{timestamp:1800000000,type:23,description:'Двигатель запущен'}]});
   }
   throw Error('Unexpected mocked route: '+p);
 };
 try{
   const request=()=>new Request('https://worker.example/api/events?days=30',{headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test'}});
   let response=await worker.fetch(request(),env),data=await response.json();
   assert.equal(response.status,200,JSON.stringify(data));
   assert.equal(data.refreshError,null);
   assert.equal(data.events[0].description,'Двигатель запущен');
   assert.ok(calls.some(p=>p.endsWith('/mock-vehicle/events')));
   assert.ok(!calls.some(p=>/obd|ways|supported_comfort|ctrls_library|async/.test(p)),'event refresh must not perform telemetry, track, or control requests');
   const statusResponse=await worker.fetch(new Request('https://worker.example/api/status?confirm=1',{headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test'}}),env);
   const publicStatus=await statusResponse.json();
   assert.equal(statusResponse.status,200);
   assert.equal(Object.hasOwn(publicStatus,'_eventContext'),false,'session cookie context must never be returned to the browser');
   eventMode='fail';calls=[];stored=[{eventKey:'cached',timestamp:1700000000,eventId:21,groupId:null,description:'Автомобиль поставлен под охрану'}];
   response=await worker.fetch(request(),env);data=await response.json();
   assert.equal(response.status,200);
   assert.equal(data.refreshError.stage,'events_provider');
   assert.equal(data.refreshError.providerCode,503);
   assert.equal(data.events[0].eventKey,'cached');
   assert.ok(!calls.some(p=>/obd|ways|supported_comfort|ctrls_library|async/.test(p)));
   console.log('PASS: isolated StarLine event refresh, provider diagnostics, cached history on failure, no vehicle control or telemetry calls');
 }finally{global.fetch=originalFetch}
})().catch(error=>{console.error(error);process.exitCode=1});
