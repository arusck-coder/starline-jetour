const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
(async()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'../worker/src/index.js'),'utf8');
 // Cloudflare supports MD5; emulate only its digest implementation in Node tests.
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{subtle:{digest:async(algo,bytes)=>Uint8Array.from(createHash(algo.replace('-','').toLowerCase()).update(bytes).digest()).buffer}}});
 const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default;
 const env={APP_ACCESS_KEY:'test',ALLOWED_ORIGIN:'https://test.example',STARLINE_APP_ID:'mock',STARLINE_APP_SECRET:'mock',STARLINE_LOGIN:'mock',STARLINE_PASSWORD:'mock'};
 let controls, sent, requests, armed=false, failSend=false, deviceSeq=0, rateLimited=false,loginFailures=0,loginFailureCode=502;
 let climate=[{id:'eng_seat_heater',enabled:false},{id:'eng_steering_wheel_heater',enabled:false},{id:'eng_climate_cfg',enabled:true,modifier:{min:15,max:29,step:1,value:22}}],climateWrites=[],ignoreWrite=false;
 function reset(c){controls=c;sent=[];requests=[];failSend=false;rateLimited=false;deviceSeq++}
 function reply(obj,status=200,headers={}){return new Response(JSON.stringify(obj),{status,headers})}
 global.fetch=async(input,init={})=>{
   const url=new URL(input),p=url.pathname;requests.push(p);
   if(p.endsWith('/getCode/'))return reply({state:1,desc:{code:'mock-code'}});
   if(p.endsWith('/getToken/'))return reply({state:1,desc:{token:'mock-token'}});
   if(p.endsWith('/user/login/')){assert.equal(new Headers(init.headers).get('token'),'mock-token');if(loginFailures>0){loginFailures--;return reply({state:0},loginFailureCode)}return reply({state:1,desc:{user_token:'mock-user-token'}})}
   if(p.endsWith('/auth.slid'))return reply({user_id:'mock-user'},200,{'set-cookie':'slnet=mock-cookie; Path=/'});
   if(p.endsWith('/user_info'))return reply({code:200,devices:[{device_id:'mock-vehicle-'+deviceSeq,status:1,car_state:{arm:armed?1:0,ign:0,r_start:0,alarm:0}}],shared_devices:[]});
   if(p.endsWith('/supported_comfort_options'))return reply({code:'200,',comfort_options:climate});
   if(p.endsWith('/put_comfort_options')){const body=JSON.parse(init.body);climateWrites.push(body.comfort_options);if(!ignoreWrite)climate=climate.map(o=>{const d=body.comfort_options.find(x=>x.id===o.id);return {...o,enabled:d.enabled,...(o.modifier?{modifier:{...o.modifier,value:d.modifier.value}}:{})}});return reply({code:'200,'})}
   if(p.endsWith('/ctrls_library'))return rateLimited?reply({code:429},429):reply({code:'200',controls});
   if(p.endsWith('/async')){const body=JSON.parse(init.body);sent.push(body);if(failSend)return reply({code:503,codestring:'mock failure'},503);return reply({code:200,...body,cmd_id:'mock-command'})}
   throw Error('Unexpected mocked route: '+p);
 };
 const command=async action=>worker.fetch(new Request('https://worker.example/api/command',{method:'POST',headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test','content-type':'application/json'},body:JSON.stringify({action})}),env);
 reset({arm_start:{},arm_stop:{},arm:{}});assert.equal((await command('arm')).status,200);assert.deepEqual(sent,[{type:'arm_start',value:1}]);
 reset({arm:{}});assert.equal((await command('arm')).status,200);rateLimited=true;assert.equal((await command('disarm')).status,200);assert.equal(requests.filter(p=>p.endsWith('/ctrls_library')).length,1);assert.deepEqual(sent,[{type:'arm',value:1},{type:'arm',value:0}]);
 reset({ign_start:{}});rateLimited=true;let limited=await command('start');assert.equal(limited.status,200);assert.deepEqual(sent,[{type:'ign_start',value:1}]);assert.equal(requests.filter(p=>p.endsWith('/ctrls_library')).length,0);
 reset({ign_start:{}});loginFailures=2;loginFailureCode=503;let failedLogin=await command('start');assert.equal(failedLogin.status,502);assert.equal((await failedLogin.json()).providerCode,503);assert.equal(sent.length,0);assert.equal(requests.filter(p=>p.endsWith('/user/login/')).length,2);
 reset({ign_start:{}});loginFailures=1;loginFailureCode=429;failedLogin=await command('start');assert.equal((await failedLogin.json()).providerCode,429);assert.equal(sent.length,0);assert.equal(requests.filter(p=>p.endsWith('/user/login/')).length,1);
 reset({ign_stop:{}});rateLimited=true;assert.equal((await command('stop')).status,200);assert.deepEqual(sent,[{type:'ign_stop',value:1}]);assert.equal(requests.filter(p=>p.endsWith('/ctrls_library')).length,0);
 reset({poke:{}});let response=await command('arm');assert.equal(response.status,502);assert.equal((await response.json()).stage,'command_unsupported');assert.equal(sent.length,0);
 reset({arm:{}});failSend=true;response=await command('arm');assert.equal(response.status,502);assert.equal((await response.json()).stage,'command_send');assert.equal(sent.length,1);
 reset({arm:{}});armed=true;response=await worker.fetch(new Request('https://worker.example/api/status?confirm=1',{headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test'}}),env);assert.equal(response.status,200);assert.equal((await response.json()).armed,true);assert.equal(requests.length,5);assert.equal(sent.length,0);
 const comfort=(changes)=>worker.fetch(new Request('https://worker.example/api/comfort',{method:changes?'POST':'GET',headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test','content-type':'application/json'},...(changes?{body:JSON.stringify({changes})}:{})}),env);
 response=await comfort();assert.equal(response.status,200);assert.equal((await response.json()).options.length,3);assert.equal(climateWrites.length,0);
 response=await comfort([{id:'eng_seat_heater',enabled:true},{id:'eng_climate_cfg',enabled:true,value:24}]);assert.equal(response.status,200);let result=await response.json();assert.equal(result.confirmed,true);assert.equal(climateWrites.length,1);assert.equal(climateWrites[0].filter(x=>x.id==='eng_seat_heater').length,1);assert.equal(climateWrites[0].find(x=>x.id==='eng_climate_cfg').modifier.value,24);assert.equal(climateWrites[0].find(x=>x.id==='eng_steering_wheel_heater').enabled,false);
 response=await comfort([{id:'eng_seat_cooler',enabled:true}]);assert.equal((await response.json()).stage,'comfort_unsupported');assert.equal(climateWrites.length,1);
 response=await comfort([{id:'eng_climate_cfg',enabled:true,value:50}]);assert.equal((await response.json()).stage,'comfort_range');assert.equal(climateWrites.length,1);
 ignoreWrite=true;response=await comfort([{id:'eng_seat_heater',enabled:false}]);result=await response.json();assert.equal(result.accepted,true);assert.equal(result.confirmed,false);assert.equal(climateWrites.length,2);
 response=await comfort([{id:'ign_start',enabled:true}]);assert.equal(response.status,400);assert.equal(climateWrites.length,2);
 console.log('PASS: climate discovery, one seats option, temperature range, preserving other options, no unsupported command, readback mismatch');
 console.log('PASS: command login header, explicit and generic arm/disarm, unsupported commands blocked, no resend on error, lightweight confirmation; mocked network only');
})().catch(error=>{console.error(error);process.exitCode=1});
