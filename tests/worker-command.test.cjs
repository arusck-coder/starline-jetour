const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
(async()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'../worker/src/index.js'),'utf8');
 // Cloudflare supports MD5; emulate only its digest implementation in Node tests.
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{subtle:{digest:async(algo,bytes)=>Uint8Array.from(createHash(algo.replace('-','').toLowerCase()).update(bytes).digest()).buffer}}});
 const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default;
 const env={APP_ACCESS_KEY:'test',ALLOWED_ORIGIN:'https://test.example',STARLINE_APP_ID:'mock',STARLINE_APP_SECRET:'mock',STARLINE_LOGIN:'mock',STARLINE_PASSWORD:'mock'};
 let controls, sent, requests, armed=false, failSend=false;
 function reset(c){controls=c;sent=[];requests=[];failSend=false}
 function reply(obj,status=200,headers={}){return new Response(JSON.stringify(obj),{status,headers})}
 global.fetch=async(input,init={})=>{
   const url=new URL(input),p=url.pathname;requests.push(p);
   if(p.endsWith('/getCode/'))return reply({state:1,desc:{code:'mock-code'}});
   if(p.endsWith('/getToken/'))return reply({state:1,desc:{token:'mock-token'}});
   if(p.endsWith('/user/login/')){assert.equal(new Headers(init.headers).get('token'),'mock-token');return reply({state:1,desc:{user_token:'mock-user-token'}})}
   if(p.endsWith('/auth.slid'))return reply({user_id:'mock-user'},200,{'set-cookie':'slnet=mock-cookie; Path=/'});
   if(p.endsWith('/user_info'))return reply({code:200,devices:[{device_id:'mock-vehicle',status:1,car_state:{arm:armed?1:0,ign:0,r_start:0,alarm:0}}],shared_devices:[]});
   if(p.endsWith('/ctrls_library'))return reply({code:'200',controls});
   if(p.endsWith('/async')){const body=JSON.parse(init.body);sent.push(body);if(failSend)return reply({code:503,codestring:'mock failure'},503);return reply({code:200,...body,cmd_id:'mock-command'})}
   throw Error('Unexpected mocked route: '+p);
 };
 const command=async action=>worker.fetch(new Request('https://worker.example/api/command',{method:'POST',headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test','content-type':'application/json'},body:JSON.stringify({action})}),env);
 reset({arm_start:{},arm_stop:{},arm:{}});assert.equal((await command('arm')).status,200);assert.deepEqual(sent,[{type:'arm_start',value:1}]);
 reset({arm:{}});assert.equal((await command('arm')).status,200);assert.equal((await command('disarm')).status,200);assert.deepEqual(sent,[{type:'arm',value:1},{type:'arm',value:0}]);
 reset({poke:{}});let response=await command('arm');assert.equal(response.status,502);assert.equal((await response.json()).stage,'command_unsupported');assert.equal(sent.length,0);
 reset({arm:{}});failSend=true;response=await command('arm');assert.equal(response.status,502);assert.equal((await response.json()).stage,'command_send');assert.equal(sent.length,1);
 reset({arm:{}});armed=true;response=await worker.fetch(new Request('https://worker.example/api/status?confirm=1',{headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test'}}),env);assert.equal(response.status,200);assert.equal((await response.json()).armed,true);assert.equal(requests.length,5);assert.equal(sent.length,0);
 console.log('PASS: command login header, explicit and generic arm/disarm, unsupported commands blocked, no resend on error, lightweight confirmation; mocked network only');
})().catch(error=>{console.error(error);process.exitCode=1});
