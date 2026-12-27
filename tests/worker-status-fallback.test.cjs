const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

(async()=>{
  const nodeCrypto=require('node:crypto');
  Object.defineProperty(global,'crypto',{configurable:true,value:{subtle:{digest:async(algorithm,value)=>nodeCrypto.createHash(String(algorithm).toLowerCase().replace('-','')).update(Buffer.from(value)).digest()}}});
  await global.crypto.subtle.digest('MD5',new TextEncoder().encode('test'));
  const source=fs.readFileSync(path.join(__dirname,'../worker/src/index.js'),'utf8');
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default;
  const originalFetch=global.fetch;
  const calls=[];
  global.fetch=async input=>{
    const url=new URL(input);
    calls.push(url.pathname);
    if(url.pathname.endsWith('/application/getCode/'))return Response.json({state:1,desc:'test-code'});
    if(url.pathname.endsWith('/application/getToken/'))return Response.json({state:1,desc:'test-app-token'});
    if(url.pathname.endsWith('/user/login/'))return Response.json({state:1,desc:{user_token:'test-user-token'}});
    if(url.pathname.endsWith('/json/v2/auth.slid'))return new Response(JSON.stringify({user_id:'test-user'}),{headers:{'set-cookie':'slnet=test-session; Path=/; HttpOnly'}});
    if(url.pathname.endsWith('/user/test-user/user_info'))return new Response('temporarily unavailable',{status:503});
    if(url.pathname.endsWith('/user/test-user/deviceList'))return Response.json({code:200,data:{devices:[{device_id:'test-device',alias:'Test Jetour',status:1} ]}});
    if(url.pathname.endsWith('/device/test-device/data'))return Response.json({code:200,data:{device_id:'test-device',alias:'Test Jetour',status:1,state:{arm:1,ign:0,r_start:0},common:{battery_type:'volt',battery:12.4,ctemp:21,etemp:23,ts:1700000000},obd:{fuel_litres:30,mileage:{val:12000},errors:{val:0},ts:1700000000}}});
    return Response.json({code:404,codestring:'not available'},{status:404});
  };
  try{
    const request=new Request('https://worker.example/api/status',{headers:{origin:'https://arusck-coder.github.io',authorization:'Bearer test-key'}});
    const response=await worker.fetch(request,{ALLOWED_ORIGIN:'https://arusck-coder.github.io',APP_ACCESS_KEY:'test-key',STARLINE_APP_ID:'id',STARLINE_APP_SECRET:'secret',STARLINE_LOGIN:'login',STARLINE_PASSWORD:'password'});
    const payload=await response.json();
    assert.equal(response.status,200,JSON.stringify({payload,calls}));
    assert.equal(payload.deviceName,'Test Jetour');
    assert.equal(payload.online,true);
    assert.ok(calls.some(url=>url.endsWith('/user/test-user/user_info')));
    assert.ok(calls.some(url=>url.endsWith('/user/test-user/deviceList')));
    const beforeFast=calls.length;
    const fastResponse=await worker.fetch(new Request('https://worker.example/api/status?confirm=1',{headers:{origin:'https://arusck-coder.github.io',authorization:'Bearer test-key'}}),{ALLOWED_ORIGIN:'https://arusck-coder.github.io',APP_ACCESS_KEY:'test-key',STARLINE_APP_ID:'id',STARLINE_APP_SECRET:'secret',STARLINE_LOGIN:'login',STARLINE_PASSWORD:'password'});
    const fast=await fastResponse.json();
    assert.equal(fastResponse.status,200);assert.equal(fast.cabinTemperature,21);assert.equal(fast.engineTemperature,23);
    assert.ok(!calls.slice(beforeFast).some(p=>/ctrls_library|getObdData|obd_params|events/.test(p)),'fast status skips extra telemetry endpoints');
    console.log('PASS: user_info HTTP 503 uses read-only deviceList fallback and returns vehicle status; no real StarLine calls or commands');
  }finally{global.fetch=originalFetch}
})().catch(error=>{console.error(error);process.exitCode=1});
