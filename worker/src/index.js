const STARLINE_ID = "https://id.starline.ru/apiV3";
const STARLINE_API = "https://developer.starline.ru";

async function fetchWithTimeout(input, init={}, timeoutMs=4000) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try {
    const response=await fetch(input,{...init,signal:controller.signal});
    // Keep the timeout active while reading the body too. fetch() can resolve
    // when headers arrive even if the response body stalls (notably on mobile networks).
    const body=await response.arrayBuffer();
    return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
  } finally {
    clearTimeout(timer);
  }
}

async function digest(algorithm, value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest(algorithm, bytes);
  return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function json(data, status, origin) {
  return new Response(status === 204 ? null : JSON.stringify(data), {status, headers: {
    "content-type":"application/json; charset=utf-8",
    "cache-control":"no-store",
    "access-control-allow-origin":origin,
    "access-control-allow-headers":"authorization,content-type",
    "access-control-allow-methods":"GET,POST,OPTIONS",
    "vary":"Origin"
  }});
}
async function slResponse(response, stage) {
  let body;
  try { body=await response.json(); }
  catch(error) {
    throw Object.assign(new Error(stage),{stage,providerCode:response.status,providerMessage:String(error?.message||"Invalid JSON").slice(0,120)});
  }
  if(!response.ok || Number(body?.state)!==1) {
    const providerMessage=String(body?.message||body?.error||body?.desc||body?.codestring||"StarLine rejected request").replace(/[\\u0000-\\u001f\\u007f]/g," ").trim().slice(0,120);
    throw Object.assign(new Error(stage),{stage,providerCode:response.status===429||Number(body?.code)===429?429:!response.ok?response.status:body?.code??body?.state??response.status,providerMessage});
  }
  return body.desc;
}
async function readEventDescription(eventId,env=null) {
  if(env?.DB)try{const known=await env.DB.prepare("SELECT description,group_id FROM starline_events WHERE event_id=? AND description NOT LIKE 'Событие StarLine №%' ORDER BY event_timestamp DESC LIMIT 1").bind(eventId).first();if(known?.description)return {description:known.description,groupId:known.group_id??null}}catch{}
  try {
    const response=await fetchWithTimeout(`${STARLINE_API}/json/v3/library/events/${encodeURIComponent(eventId)}`);
    if(!response.ok)return null;
    const payload=await response.json();
    if(Number(payload?.code)!==200)return null;
    const item=Array.isArray(payload?.eventDescriptions)?payload.eventDescriptions.find(entry=>Number(entry.code)===Number(eventId)):null;
    if(!item||typeof item.desc!=="string"||!item.desc.trim())return null;
    return {description:item.desc.trim(),groupId:Number.isFinite(Number(item.group_id))?Number(item.group_id):null};
  } catch(error) {
    console.warn("StarLine event description unavailable",eventId,error?.message||"unknown error");
    return null;
  }
}
async function readStarlineEvents(deviceId,cookie,lookbackHours=2,{strict=false,env=null}={}) {
  const fail=(stage,providerCode=null,providerMessage="")=>{
    const error=Object.assign(new Error(stage),{stage});
    if(providerCode!==null)error.providerCode=providerCode;
    if(providerMessage)error.providerMessage=String(providerMessage).replace(/[\\u0000-\\u001f\\u007f]/g," ").trim().slice(0,120);
    if(strict)throw error;
    return [];
  };
  if(!deviceId||!cookie)return fail("events_session");
  const now=Math.floor(Date.now()/1000),start=now-lookbackHours*3600;
  try {
    const response=await fetchWithTimeout(`${STARLINE_API}/json/v2/device/${encodeURIComponent(deviceId)}/events`,{
      method:"POST",
      headers:{cookie:`slnet=${cookie}`,"content-type":"application/json","user-agent":"JetourConnect/1.0"},
      body:JSON.stringify({period_start:start,period_end:now})
    });
    let payload;
    try{payload=await response.json()}catch(error){return fail("events_response",response.status,error?.message||"Invalid JSON")}
    if(!response.ok||Number(payload?.code)!==200||!Array.isArray(payload?.events))return fail("events_provider",payload?.code??response.status,payload?.codestring||payload?.message||"Invalid events response");
    const rawEvents=payload.events.map(event=>{
      const timestamp=Number(event.timestamp??event.ts),eventId=Number(event.type??event.event_id??event.eventId),rawGroup=Number(event.groupId??event.group_id);
      if(!Number.isFinite(timestamp)||!Number.isFinite(eventId))return null;
      const fallback=event.description??event.desc??event.name;
      return {eventKey:`${deviceId}:${timestamp}:${eventId}`,timestamp,eventId,groupId:Number.isFinite(rawGroup)?rawGroup:null,description:typeof fallback==="string"&&fallback.trim()?fallback.trim():null};
    }).filter(Boolean);
    const ids=[...new Set(rawEvents.filter(event=>!event.description).map(event=>event.eventId))],resolved=new Map();
    for(let i=0;i<Math.min(ids.length,10);i+=10){
      const batch=await Promise.all(ids.slice(i,i+10).map(async id=>[id,await readEventDescription(id,env)]));
      for(const [id,meta] of batch)if(meta)resolved.set(id,meta);
    }
    return rawEvents.map(event=>{const meta=resolved.get(event.eventId);return {...event,groupId:event.groupId??meta?.groupId??null,description:event.description??meta?.description??`Событие StarLine №${event.eventId}`}})
  }catch(error){
    console.error("StarLine events fetch failed",error?.message||"unknown error");
    if(strict)throw Object.assign(new Error(error?.stage||"events_fetch"),{stage:error?.stage||"events_fetch",providerCode:error?.providerCode,providerMessage:error?.providerMessage||String(error?.message||"Request failed").slice(0,120)});
    return [];
  }
}
async function storeStarlineEvents(env,events) {
  if(!env.DB||!Array.isArray(events)||!events.length)return 0;
  let inserted=0;
  for(const event of events) { const result=await env.DB.prepare("INSERT INTO starline_events (event_key,event_timestamp,event_id,group_id,description,recorded_at) VALUES (?,?,?,?,?,?) ON CONFLICT(event_key) DO UPDATE SET group_id=COALESCE(excluded.group_id,starline_events.group_id),description=CASE WHEN excluded.description NOT LIKE 'Событие StarLine №%' THEN excluded.description ELSE starline_events.description END,recorded_at=excluded.recorded_at").bind(event.eventKey,event.timestamp,event.eventId,event.groupId,event.description,new Date().toISOString()).run(); inserted+=Number(result.meta?.changes||0); }
  await env.DB.prepare("DELETE FROM starline_events WHERE event_timestamp < ?").bind(Math.floor(Date.now()/1000)-90*86400).run();
  return inserted;
}
async function readStoredEvents(env,days=30) {
  if(!env.DB)throw new Error("D1 database binding DB is not configured");
  const since=Math.floor(Date.now()/1000)-Math.max(1,Math.min(90,Number(days)||30))*86400;
  const result=await env.DB.prepare("SELECT event_key AS eventKey,event_timestamp AS timestamp,event_id AS eventId,group_id AS groupId,description FROM starline_events WHERE event_timestamp >= ? ORDER BY event_timestamp DESC LIMIT 1000").bind(since).all();
  return result.results||[];
}
async function readDeviceTrack(deviceId,cookie,begin,end) {
  if(!deviceId) throw Object.assign(new Error("device_id_missing"),{stage:"track_device_id"});
  const response=await fetchWithTimeout(`${STARLINE_API}/json/v1/device/${encodeURIComponent(deviceId)}/ways`,{
    method:"POST",
    headers:{cookie:`slnet=${cookie}`,"content-type":"application/json","user-agent":"JetourConnect/1.0"},
    body:JSON.stringify({begin,end,split_way:false,filtering:true})
  },12000);
  let payload;
  try { payload=await response.json(); } catch { throw Object.assign(new Error("track_invalid_response"),{stage:"track_response"}); }
  const codeText=String(payload?.code??"").replace(/[^0-9]/g,"");
  if(!response.ok||Number(codeText)!==200||!Array.isArray(payload?.way)) {
    throw Object.assign(new Error("track_unavailable"),{stage:"track_provider",providerCode:payload?.code??response.status,providerMessage:String(payload?.codestring||"Track unavailable").slice(0,120)});
  }
  return {way:payload.way,mileage:Number(payload.mileage)||0,movingTime:Number(payload.moving_time??payload.travel_time)||0,waitingTime:Number(payload.waiting_time)||0};
}
// Read-only capability cache, scoped to the actual StarLine device. Never retry a write.
const CONTROL_TTL=24*60*60*1000;
const controlCache=new Map();
async function readControlLibrary(env,deviceId,cookie) {
  const key=String(env.STARLINE_APP_ID)+":"+String(deviceId);
  let cached=controlCache.get(key);
  if(cached&&Date.now()-cached.at<CONTROL_TTL)return cached.controls;
  if(env.DB)try{
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS starline_control_cache (device_key TEXT PRIMARY KEY, payload TEXT NOT NULL, fetched_at INTEGER NOT NULL)").run();
    const row=await env.DB.prepare("SELECT payload,fetched_at FROM starline_control_cache WHERE device_key=?").bind(key).first();
    if(row&&Date.now()-Number(row.fetched_at)<CONTROL_TTL){
      const controls=JSON.parse(row.payload);
      if(controls&&typeof controls==="object"&&!Array.isArray(controls)){controlCache.set(key,{at:Number(row.fetched_at),controls});return controls}
    }
  }catch{}
  const response=await fetchWithTimeout(`${STARLINE_API}/json/device/${encodeURIComponent(deviceId)}/ctrls_library`,{headers:{cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"}});
  let payload;try{payload=await response.json()}catch{}
  if(!response.ok||Number(String(payload?.code??"").replace(/[^0-9]/g,""))!==200||!payload?.controls||typeof payload.controls!=="object"||Array.isArray(payload.controls)){
    throw Object.assign(new Error("command_capabilities"),{stage:"command_capabilities",providerCode:payload?.code??response.status,providerMessage:String(payload?.codestring||"Unable to read supported controls").slice(0,120)});
  }
  const at=Date.now(),controls=payload.controls;
  controlCache.set(key,{at,controls});
  if(env.DB)try{await env.DB.prepare("INSERT INTO starline_control_cache(device_key,payload,fetched_at) VALUES (?,?,?) ON CONFLICT(device_key) DO UPDATE SET payload=excluded.payload,fetched_at=excluded.fetched_at").bind(key,JSON.stringify(controls),at).run()}catch{}
  return controls;
}
async function readControlCapabilities(env,deviceId,cookie) {
  if(!deviceId||!cookie)return [];
  try {
    const controls=await readControlLibrary(env,deviceId,cookie);
    return Object.entries(controls).map(([key,value])=>({
      key,name:typeof value?.title==="string"?value.title:(typeof value?.name==="string"?value.name:null),
      description:typeof value?.desc==="string"?value.desc:(typeof value?.description==="string"?value.description:null),
      type:typeof value?.type==="string"?value.type:null
    }));
  }catch(error){console.warn("StarLine control library unavailable",error?.message||"unknown error");return []}
}
async function readSupportedComfortOptions(deviceId,cookie) {
  if(!deviceId||!cookie)return null;
  try {
    const response=await fetchWithTimeout(`${STARLINE_API}/json/v1/device/${encodeURIComponent(deviceId)}/supported_comfort_options`,{
      headers:{cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"}
    });
    const payload=await response.json();
    const code=String(payload?.code??"").replace(/[^0-9]/g,"");
    if(!response.ok||Number(code)!==200)return null;
    return payload;
  } catch(error) {
    console.warn("StarLine comfort options unavailable",error?.message||"unknown error");
    return null;
  }
}
// Authentication has no vehicle side effects. Retry only one transient login failure
// with fresh app tokens; never retry a vehicle command or a rate-limit/credential rejection.
async function authenticateStarlineOnce(env) {
  let stage="app_code";
  try {
    const codeUrl=new URL(STARLINE_ID+"/application/getCode/");
    codeUrl.search=new URLSearchParams({appId:env.STARLINE_APP_ID,secret:await digest("MD5",env.STARLINE_APP_SECRET)});
    const code=await slResponse(await fetchWithTimeout(codeUrl),stage);
    stage="app_token";
    const tokenUrl=new URL(STARLINE_ID+"/application/getToken/");
    tokenUrl.search=new URLSearchParams({appId:env.STARLINE_APP_ID,secret:await digest("MD5",env.STARLINE_APP_SECRET+code.code)});
    const app=await slResponse(await fetchWithTimeout(tokenUrl),stage);
    stage="user_login";
    const loginUrl=new URL(STARLINE_ID+"/user/login/");
    loginUrl.searchParams.set("token",app.token);
    const form=new URLSearchParams({login:env.STARLINE_LOGIN,pass:await digest("SHA-1",env.STARLINE_PASSWORD)});
    const user=await slResponse(await fetchWithTimeout(loginUrl,{method:"POST",headers:{token:app.token},body:form},10000),stage);
    stage="api_auth";
    const auth=await fetchWithTimeout(STARLINE_API+"/json/v2/auth.slid",{method:"POST",headers:{"content-type":"application/json","user-agent":"JetourConnect/1.0"},body:JSON.stringify({slid_token:user.user_token})});
    if(!auth.ok) throw Object.assign(new Error("api_auth"),{stage,providerCode:auth.status,providerMessage:"StarLine API authorization failed"});
    let authData;
    try { authData=await auth.json(); } catch { throw Object.assign(new Error("api_auth"),{stage}); }
    stage="api_session";
    const userId=authData.user_id;
    const cookie=(auth.headers.get("set-cookie")||"").match(/slnet=([^;]+)/)?.[1];
    if(!userId||!cookie) throw Object.assign(new Error("api_session"),{stage});
    return {userId,cookie};
  } catch(error) {
    if(error?.stage)throw error;
    const timeout=error?.name==="AbortError";
    throw Object.assign(new Error(stage),{stage,providerCode:timeout?504:502,providerMessage:timeout?"StarLine authentication timed out":"StarLine authentication connection failed"});
  }
}
async function authenticateStarline(env) {
  try{return await authenticateStarlineOnce(env)}
  catch(error){
    if(error?.stage!=="user_login"||![502,503,504].includes(Number(error.providerCode)))throw error;
    await new Promise(resolve=>setTimeout(resolve,300));
    return authenticateStarlineOnce(env);
  }
}

// Cache completed session values only (never in-flight cross-request promises).
// A short TTL reduces repeated login traffic from status, journal and cron reads.
let readAuthCache=null;
async function readAuth(env, fresh=false) {
  const identity=await digest("SHA-256",JSON.stringify([env.STARLINE_APP_ID,env.STARLINE_APP_SECRET,env.STARLINE_LOGIN,env.STARLINE_PASSWORD]));
  if(!fresh&&readAuthCache?.identity===identity&&Date.now()<readAuthCache.expiresAt)return {...readAuthCache.session,cached:true};
  const session=await authenticateStarline(env);
  readAuthCache={identity,session,expiresAt:Date.now()+90000};
  return {...session,cached:false};
}
async function getStatus(env, timezoneOffset=0, trackPeriod=null, fast=false, freshAuth=false) {
  let stage="app_code";
  try {
    const {userId,cookie,cached}=await readAuth(env,freshAuth);
    const getTrack=async deviceId=>trackPeriod?readDeviceTrack(deviceId,cookie,trackPeriod.begin,trackPeriod.end):null;
    stage="user_info_fetch";
    let r;
    try {
      r=await fetchWithTimeout(`${STARLINE_API}/json/v2/user/${encodeURIComponent(userId)}/user_info`,{headers:{cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"}});
    } catch(error) {
      throw Object.assign(new Error("user_info_fetch"),{stage,providerMessage:String(error?.message||"Request failed").slice(0,120)});
    }
    let info=null;
    if(r.ok) {
      stage="user_info_parse";
      try { info=await r.json(); }
      catch(error) { throw Object.assign(new Error("user_info_parse"),{stage,providerCode:r.status,providerMessage:String(error?.message||"Invalid JSON").slice(0,120)}); }
    }
    const infoCode=Number(String(info?.code??"").replace(/[^0-9]/g,""));
    if(cached&&([401,403].includes(r.status)||[401,403].includes(infoCode)||String(info?.codestring||"").toLowerCase()==="bad user id")){
      readAuthCache=null;
      return getStatus(env,timezoneOffset,trackPeriod,fast,true);
    }
    if(r.status===429||Number(String(info?.code??"").replace(/[^0-9]/g,""))===429)throw Object.assign(new Error("user_info_api"),{stage:"user_info_api",providerCode:429,providerMessage:"StarLine request limit reached"});
    // StarLine may reject the v2 user_info endpoint while its v1 deviceList
    // endpoint is still available. Keep the existing fallback path for HTTP
    // errors too, instead of failing before trying the compatible endpoint.
    stage="user_info_process";
    const boolValue=value=>{
      if(value===true||value===1||value==="1") return true;
      if(value===false||value===0||value==="0"||value===2||value==="2") return false;
      return null;
    };
    const numeric=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value))?Number(value):null;
    const normalizeObd=obd=>{
      const liters=numeric(obd?.fuel_litres);
      const percent=numeric(obd?.fuel_percent);
      const legacyValue=numeric(obd?.fuel?.val);
      const legacyType=String(obd?.fuel?.type||"").toLowerCase();
      return {
        fuelLiters:liters!==null&&liters>=0?liters:legacyType==="liters"&&legacyValue!==null&&legacyValue>=0?legacyValue:null,
        fuelPercent:percent!==null&&percent>=0&&percent<=100?percent:legacyType==="percents"&&legacyValue!==null&&legacyValue>=0&&legacyValue<=100?legacyValue:null,
        fuelTimestamp:numeric(obd?.ts)||numeric(obd?.fuel?.ts),
        mileage:numeric(obd?.mileage?.val??obd?.mileage),
        obdErrors:numeric(obd?.errors?.val??obd?.errors),
        obdTimestamp:numeric(obd?.ts)||numeric(obd?.fuel?.ts)||numeric(obd?.mileage?.ts)||numeric(obd?.errors?.ts)
      };
    };
    const readFuel=async(deviceId,cookie,obd)=>{
      const normalized=normalizeObd(obd);
      if(!deviceId||(normalized.fuelLiters!==null&&normalized.mileage!==null&&normalized.obdErrors!==null))return normalized;
      const encodedId=encodeURIComponent(deviceId);
      const headers={cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"};
      const paths=[`/json/device/${encodedId}/obd_params`,`/json/v1/device/${encodedId}/obd_params`];
      for(const path of paths){
        try{
          const response=await fetchWithTimeout(STARLINE_API+path,{headers});
          const payload=await response.json();
          if(!response.ok||Number(String(payload?.code??"").replace(",",""))!==200)continue;
          const cached=normalizeObd(payload.obd_params);
          if(cached.fuelLiters!==null||cached.fuelPercent!==null||cached.mileage!==null||cached.obdErrors!==null){
            return {
              fuelLiters:normalized.fuelLiters??cached.fuelLiters,
              fuelPercent:normalized.fuelPercent??cached.fuelPercent,
              fuelTimestamp:normalized.fuelTimestamp||cached.fuelTimestamp,
              mileage:normalized.mileage??cached.mileage,
              obdErrors:normalized.obdErrors??cached.obdErrors,
              obdTimestamp:normalized.obdTimestamp||cached.obdTimestamp
            };
          }
        }catch{}
      }
      return normalized;
    };
    const readDailyMileage=async(deviceId,cookie,offsetMinutes)=>{
      if(!deviceId)return {dailyMileage:null};
      try{
        const offset=Number.isFinite(Number(offsetMinutes))?Math.max(-840,Math.min(840,Number(offsetMinutes))):0;
        const nowMs=Date.now();
        const localNow=new Date(nowMs-offset*60*1000);
        const todayStart=Math.floor((Date.UTC(localNow.getUTCFullYear(),localNow.getUTCMonth(),localNow.getUTCDate())+offset*60*1000)/1000);
        const response=await fetchWithTimeout(`${STARLINE_API}/json/v1/device/${encodeURIComponent(deviceId)}/getObdData`,{
          method:"POST",
          headers:{cookie:`slnet=${cookie}`,"content-type":"application/json","user-agent":"JetourConnect/1.0"},
          body:JSON.stringify({begin:todayStart-86400,end:Math.floor(nowMs/1000),type:"mileage"})
        });
        const payload=await response.json();
        if(!response.ok||Number(String(payload?.code??"").replace(",",""))!==200||!Array.isArray(payload?.data))return {dailyMileage:null};
        const records=payload.data.map(item=>({begin:numeric(item?.begin_ts),end:numeric(item?.end_ts),value:numeric(item?.value)})).filter(item=>item.begin!==null&&item.end!==null&&item.value!==null).sort((a,b)=>a.begin-b.begin);
        let today=null,previous=null;
        for(const record of records){
          if(record.begin>=todayStart)today=record;
          else if(record.end<=todayStart)previous=record;
        }
        return {dailyMileage:today&&previous&&today.value>=previous.value?today.value-previous.value:null};
      }catch{return {dailyMileage:null};}
    };
    const fromUserInfo=async device=>{
      const state=device.car_state||{};
      const ignition=boolValue(state.ign), remoteStart=boolValue(state.r_start);
      const deviceId=device.device_id??device.id;
      if(fast) return {...Object.fromEntries(Object.entries({battery:numeric(device.battery),...normalizeObd(device.obd_params||device.obd||device)}).filter(([,v])=>v!==null)),online:Number(device.status)===1?true:Number(device.status)===2?false:null,armed:boolValue(state.arm),alarm:boolValue(state.alarm),doors:boolValue(state.door),hood:boolValue(state.hood),trunk:boolValue(state.trunk),engineRunning:ignition===true||remoteStart===true?true:ignition===false&&remoteStart===false?false:null,remoteStart,cabinTemperature:numeric(device.ctemp),engineTemperature:numeric(device.etemp),lastUpdate:numeric(device.ts_activity),_eventContext:{deviceId,cookie,userId}};
      const [obd,history,events,controlCapabilities]=await Promise.all([
        readFuel(deviceId,cookie,device.obd_params||device.obd||device).catch(()=>({fuelLiters:null,fuelPercent:null,fuelTimestamp:null,mileage:null,obdErrors:null,obdTimestamp:null})),
        readDailyMileage(deviceId,cookie,timezoneOffset).catch(()=>({dailyMileage:null})),
        readStarlineEvents(deviceId,cookie,2,{env}).catch(()=>[]),
        readControlCapabilities(env,deviceId,cookie)
      ]);
      return {
        deviceName:typeof device.alias==="string"?device.alias:null,
        online:Number(device.status)===1?true:Number(device.status)===2?false:null,
        armed:boolValue(state.arm),
        alarm:boolValue(state.alarm),
        // Forward only documented sensor values from the existing StarLine status response.
        doors:boolValue(state.door),
        hood:boolValue(state.hood),
        trunk:boolValue(state.trunk),
        engineRunning:ignition===true||remoteStart===true?true:ignition===false&&remoteStart===false?false:null,
        remoteStart,
        controlCapabilities,
        battery:numeric(device.battery),
        cabinTemperature:numeric(device.ctemp),
        engineTemperature:numeric(device.etemp),
        lastUpdate:numeric(device.ts_activity),
        ...obd,
        ...history,
        _events:events,
        _track:await getTrack(deviceId)
      };
    };
    if(Number(info?.code)!==200) {
      const rejected=String(info?.codestring||"").toLowerCase()==="bad user id";
      if(rejected) throw Object.assign(new Error("user_id_rejected"),{stage:"user_id_rejected"});
      stage="user_devices_fallback";
      const fallbackUrl=new URL(`${STARLINE_API}/json/v1/user/${encodeURIComponent(userId)}/deviceList`);
      fallbackUrl.search=new URLSearchParams({alias:"true",status:"true"});
      const fallbackResponse=await fetchWithTimeout(fallbackUrl,{headers:{cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"}});
      let fallbackInfo;
      try { fallbackInfo=await fallbackResponse.json(); } catch { throw Object.assign(new Error("user_devices_fallback"),{stage:"user_devices_fallback",providerCode:fallbackResponse.status,providerMessage:"Invalid response"}); }
      const fallbackDevices=fallbackInfo?.data?.devices;
      if(!fallbackResponse.ok||Number(fallbackInfo?.code)!==200||!Array.isArray(fallbackDevices)) {
        const providerMessage=String(fallbackInfo?.codestring||"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120);
        throw Object.assign(new Error("user_devices_fallback"),{stage:"user_devices_fallback",providerCode:fallbackInfo?.code??fallbackResponse.status,providerMessage});
      }
      const basicDevice=fallbackDevices[0];
      if(!basicDevice) throw Object.assign(new Error("no_devices"),{stage:"no_devices"});
      stage="device_data_fallback";
      const detailResponse=await fetchWithTimeout(`${STARLINE_API}/json/v3/device/${encodeURIComponent(basicDevice.device_id)}/data`,{headers:{cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"}});
      let detail=null, detailError={providerCode:detailResponse.status,providerMessage:"Invalid response"};
      try { detail=await detailResponse.json(); } catch {}
      let data=null, state=null, common=null;
      if(detailResponse.ok&&Number(detail?.code)===200&&detail.data) {
        data=detail.data; state=data.state||{}; common=data.common||{};
      } else {
        detailError={providerCode:detail?.code??detailResponse.status,providerMessage:String(detail?.codestring||detailError.providerMessage).replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)};
        const legacyResponse=await fetchWithTimeout(`${STARLINE_API}/json/v2/device/${encodeURIComponent(basicDevice.device_id)}`,{headers:{cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"}});
        let legacy=null;
        try { legacy=await legacyResponse.json(); } catch {}
        if(legacyResponse.ok&&Number(legacy?.code)===200&&legacy.device) {
          data=legacy.device;
          state=data.car_state||{};
          common={battery_type:"volt",battery:data.battery,ctemp:data.ctemp,etemp:data.etemp,ts:data.ts_activity};
        } else {
          const providerMessage=String(legacy?.codestring||detailError.providerMessage).replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120);
          throw Object.assign(new Error("device_data_fallback"),{stage:"device_data_fallback",providerCode:legacy?.code??legacyResponse.status,providerMessage});
        }
      }
      const ignition=boolValue(state.ign), remoteStart=boolValue(state.r_start);
      const deviceId=data.device_id??basicDevice.device_id;
      if(fast) return {...Object.fromEntries(Object.entries({battery:String(common.battery_type||"").toLowerCase()==="volt"?numeric(common.battery):null,...normalizeObd(data.obd||data.obd_params||data)}).filter(([,v])=>v!==null)),online:Number(data.status)===1?true:Number(data.status)===2?false:String(basicDevice.status||"").toLowerCase()==="online"?true:String(basicDevice.status||"").toLowerCase()==="offline"?false:null,armed:boolValue(state.arm),alarm:boolValue(state.alarm),doors:boolValue(state.door),hood:boolValue(state.hood),trunk:boolValue(state.trunk),engineRunning:ignition===true||remoteStart===true?true:ignition===false&&remoteStart===false?false:null,remoteStart,cabinTemperature:numeric(common.ctemp),engineTemperature:numeric(common.etemp),lastUpdate:numeric(common.ts)||numeric(data.activity_ts)||numeric(data.ts_activity),_eventContext:{deviceId,cookie,userId}};
      const obd=await readFuel(deviceId,cookie,data.obd||data.obd_params||data);
      const history=await readDailyMileage(deviceId,cookie,timezoneOffset);
      return {
        deviceName:typeof data.alias==="string"?data.alias:(typeof basicDevice.alias==="string"?basicDevice.alias:null),
        online:Number(data.status)===1?true:Number(data.status)===2?false:String(basicDevice.status||"").toLowerCase()==="online"?true:String(basicDevice.status||"").toLowerCase()==="offline"?false:null,
        armed:boolValue(state.arm),
        alarm:boolValue(state.alarm),
        // Forward only documented sensor values from the existing StarLine status response.
        doors:boolValue(state.door),
        hood:boolValue(state.hood),
        trunk:boolValue(state.trunk),
        engineRunning:ignition===true||remoteStart===true?true:ignition===false&&remoteStart===false?false:null,
        remoteStart,
        controlCapabilities:await readControlCapabilities(env,deviceId,cookie),
        supportedComfortOptions:await readSupportedComfortOptions(deviceId,cookie),
        battery:String(common.battery_type||"").toLowerCase()==="volt"?numeric(common.battery):null,
        cabinTemperature:numeric(common.ctemp),
        engineTemperature:numeric(common.etemp),
        lastUpdate:numeric(common.ts)||numeric(data.activity_ts)||numeric(data.ts_activity),
        ...obd,
        ...history,
        _events:await readStarlineEvents(deviceId,cookie,2,{env}),
        _track:await getTrack(deviceId)
      };
    }
    if(!Array.isArray(info.devices)||!Array.isArray(info.shared_devices)) {
      throw Object.assign(new Error("user_info_format"),{stage:"user_info_format"});
    }
    const candidates=[...info.devices,...info.shared_devices];
    const device=candidates.find(item=>item&&Object.keys(item.car_state||{}).length>0)||candidates[0];
    if(!device) throw Object.assign(new Error("no_devices"),{stage:"no_devices"});
    return fromUserInfo(device);
  } catch(error) {
    if(error?.stage) throw error;
    throw Object.assign(new Error(stage),{stage});
  }
}
async function ensureMileageTable(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS mileage_snapshots (hour_key TEXT PRIMARY KEY NOT NULL, odometer_km REAL NOT NULL, recorded_at TEXT NOT NULL)").run();
}
async function storeMileageSnapshot(env,status) {
  if(!env.DB)throw new Error("D1 database binding DB is not configured");
  const raw=status?.mileage;
  const mileage=raw!==null&&raw!==undefined&&raw!==""&&Number.isFinite(Number(raw))?Number(raw):null;
  if(mileage===null||mileage<0||mileage>2000000)return false;
  await ensureMileageTable(env);
  const now=new Date();
  const hourKey=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate(),now.getUTCHours())).toISOString();
  await env.DB.prepare("INSERT INTO mileage_snapshots (hour_key,odometer_km,recorded_at) VALUES (?,?,?) ON CONFLICT(hour_key) DO UPDATE SET odometer_km=MAX(mileage_snapshots.odometer_km,excluded.odometer_km),recorded_at=excluded.recorded_at")
    .bind(hourKey,Number(mileage.toFixed(1)),now.toISOString()).run();
  const cutoff=new Date(Date.now()-100*24*60*60*1000).toISOString();
  await env.DB.prepare("DELETE FROM mileage_snapshots WHERE hour_key < ?").bind(cutoff).run();
  return true;
}
async function readMileageHistory(env,days=30,offsetMinutes=0) {
  if(!env.DB)throw new Error("D1 database binding DB is not configured");
  await ensureMileageTable(env);
  const bounded=Math.max(1,Math.min(365,Number(days)||30));
  const offset=Math.max(-840,Math.min(840,Number(offsetMinutes)||0));
  const since=new Date(Date.now()-(bounded+1)*86400000).toISOString();
  const result=await env.DB.prepare("SELECT hour_key AS recordedAt,odometer_km AS odometerKm FROM mileage_snapshots WHERE hour_key>=? ORDER BY hour_key ASC").bind(since).all();
  const rows=result.results||[],byDay=new Map();
  for(const row of rows){
    const ts=Date.parse(row.recordedAt);if(!Number.isFinite(ts))continue;
    const day=new Date(ts-offset*60000).toISOString().slice(0,10);
    if(!byDay.has(day))byDay.set(day,[]);
    byDay.get(day).push({recordedAt:row.recordedAt,odometerKm:Number(row.odometerKm)});
  }
  const allRows=rows.map(row=>({ts:Date.parse(row.recordedAt),km:Number(row.odometerKm)}));
  const daysOut=[];
  for(const [date,items] of byDay){
    const first=items[0],last=items[items.length-1];
    let previous=null;
    for(const row of allRows){if(row.ts<Date.parse(first.recordedAt))previous=row.km;else break;}
    daysOut.push({date,startOdometerKm:previous??first.odometerKm,endOdometerKm:last.odometerKm,distanceKm:previous===null?null:Math.max(0,Number((last.odometerKm-previous).toFixed(1))),samples:items.length,firstRecordedAt:first.recordedAt,lastRecordedAt:last.recordedAt,baselineAvailable:previous!==null});
  }
  return {days:daysOut.slice(-bounded),latest:rows.length?Number(rows[rows.length-1].odometerKm):null,unit:"km",retentionDays:100};
}
async function storeTelemetryReading(env, status) {
  if(!env.DB) throw new Error("D1 database binding DB is not configured");
  const rawValue=value=>value===null||value===undefined||value===""?NaN:Number(value);
  const rawVoltage=rawValue(status?.battery),rawEngineTemperature=rawValue(status?.engineTemperature),rawCabinTemperature=rawValue(status?.cabinTemperature);
  const voltage=Number.isFinite(rawVoltage)&&rawVoltage>=5&&rawVoltage<=20?Number(rawVoltage.toFixed(2)):null;
  const engineTemperature=Number.isFinite(rawEngineTemperature)&&rawEngineTemperature>=-50&&rawEngineTemperature<=200?Number(rawEngineTemperature.toFixed(1)):null;
  const cabinTemperature=Number.isFinite(rawCabinTemperature)&&rawCabinTemperature>=-50&&rawCabinTemperature<=100?Number(rawCabinTemperature.toFixed(1)):null;
  if(voltage===null&&engineTemperature===null&&cabinTemperature===null) return false;
  const now=new Date();
  const hourKey=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate(),now.getUTCHours())).toISOString();
  await env.DB.prepare("INSERT INTO battery_readings (hour_key, voltage, cabin_temperature, engine_temperature, recorded_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(hour_key) DO UPDATE SET voltage=COALESCE(excluded.voltage, battery_readings.voltage), cabin_temperature=COALESCE(excluded.cabin_temperature, battery_readings.cabin_temperature), engine_temperature=COALESCE(excluded.engine_temperature, battery_readings.engine_temperature), recorded_at=excluded.recorded_at")
    .bind(hourKey,voltage,cabinTemperature,engineTemperature,now.toISOString()).run();
  const cutoff=new Date(Date.now()-30*24*60*60*1000).toISOString();
  await env.DB.prepare("DELETE FROM battery_readings WHERE hour_key < ?").bind(cutoff).run();
  return true;
}
async function readBatteryHistory(env, hours=24) {
  if(!env.DB) throw new Error("D1 database binding DB is not configured");
  const bounded=Math.max(1,Math.min(720,Number(hours)||24));
  const since=new Date(Date.now()-bounded*60*60*1000).toISOString();
  const result=await env.DB.prepare("SELECT hour_key AS hour, voltage, cabin_temperature AS cabinTemperature, engine_temperature AS engineTemperature, recorded_at AS recordedAt FROM battery_readings WHERE hour_key >= ? ORDER BY hour_key DESC LIMIT 720").bind(since).all();
  return (result.results||[]).reverse();
}

export function warmupNotificationWindow(startedAt, plannedMinutes, now=Date.now()) {
  const started=Date.parse(startedAt),minutes=Number(plannedMinutes);
  if(!Number.isFinite(started)||!Number.isFinite(minutes)||minutes<1)return {remainingSeconds:null,twoMinutes:false,finished:false};
  const remainingSeconds=Math.ceil((started+minutes*60*1000-now)/1000);
  return {remainingSeconds,twoMinutes:remainingSeconds>0&&remainingSeconds<=180,finished:remainingSeconds<=0};
}
async function ensureWarmupNotificationTable(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS warmup_notification_state (session_id TEXT PRIMARY KEY, start_sent INTEGER NOT NULL DEFAULT 0, two_minute_sent INTEGER NOT NULL DEFAULT 0, finished_sent INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
}
async function sendWarmupNotification(env,session,event,title,body) {
  await ensureServicePushTables(env);
  const subscribers=await env.DB.prepare("SELECT endpoint,subscription_json FROM service_push_reminders").all();
  let delivered=false;
  for(const row of subscribers.results||[]) {
    let subscription;try{subscription=JSON.parse(row.subscription_json)}catch{continue}
    try {
      const response=await sendServicePush(subscription,{title,body,tag:"jetour-warmup-"+event,url:"https://arusck-coder.github.io/starline-jetour/?source=warmup-notification"},env);
      if(response.status===404||response.status===410) {
        await env.DB.prepare("DELETE FROM service_push_reminders WHERE endpoint=?").bind(row.endpoint).run();
      } else if(response.ok) delivered=true;
    } catch {}
  }
  if(delivered) {
    const flags={start:"start_sent",two_minutes:"two_minute_sent",finished:"finished_sent"};
    await env.DB.prepare("UPDATE warmup_notification_state SET "+flags[event]+"=1,updated_at=CURRENT_TIMESTAMP WHERE session_id=?").bind(session.id).run();
  }
  return delivered;
}
async function acquireWarmupStartLock(env) {
  const owner=crypto.randomUUID(),now=Date.now();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS warmup_start_lock (id INTEGER PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL)").run();
  const result=await env.DB.prepare("INSERT INTO warmup_start_lock(id,owner,expires_at) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE warmup_start_lock.expires_at <= ?").bind(owner,now+120000,now).run();
  return Number(result.meta?.changes??result.changes??0)===1?owner:null;
}
async function releaseWarmupStartLock(env,owner) {
  try{await env.DB.prepare("DELETE FROM warmup_start_lock WHERE id=1 AND owner=?").bind(owner).run()}catch{}
}
async function createWarmupSession(env, duration) {
  const id=crypto.randomUUID(), now=new Date().toISOString();
  await ensureWarmupNotificationTable(env);
  await env.DB.prepare("INSERT INTO warmup_sessions (id,status,requested_at,planned_minutes) VALUES (?,?,?,?)").bind(id,"requested",now,duration).run();
  await env.DB.prepare("INSERT OR IGNORE INTO warmup_notification_state (session_id) VALUES (?)").bind(id).run();
  return {id,status:"requested",requestedAt:now,plannedMinutes:duration};
}
async function updateWarmupSessions(env, engineRunning, status) {
  if(!env.DB||status?.online!==true||typeof engineRunning!=="boolean")return;
  await ensureWarmupNotificationTable(env);
  // Mark legacy sessions as already announced so deployment cannot emit a false start notification.
  await env.DB.prepare("INSERT OR IGNORE INTO warmup_notification_state (session_id,start_sent,finished_sent) SELECT id,CASE WHEN status='running' OR status='finished' THEN 1 ELSE 0 END,CASE WHEN status='finished' THEN 1 ELSE 0 END FROM warmup_sessions WHERE status IN ('requested','running','finished')").run();
  const now=new Date().toISOString();
  const cutoff=new Date(Date.now()-120000).toISOString();
  // Accepted requests that were never confirmed must not attach to an unrelated later start.
  await env.DB.prepare("UPDATE warmup_sessions SET status='finished' WHERE status='requested' AND requested_at < ?").bind(cutoff).run();
  // A recent accepted start had a confirmed stopped-engine preflight. Some devices report ignition before or without the remote-start flag.
  if(engineRunning) {
    try{if(status.remoteStart===true)await env.DB.prepare("DELETE FROM warmup_start_lock WHERE id=1").run();else await env.DB.prepare("DELETE FROM warmup_start_lock WHERE id=1 AND EXISTS (SELECT 1 FROM warmup_sessions WHERE status IN ('requested','running'))").run()}catch{}
    await env.DB.prepare("UPDATE warmup_sessions SET status='running', started_at=COALESCE(started_at,requested_at), engine_temperature_start=COALESCE(engine_temperature_start,?), battery_voltage_start=COALESCE(battery_voltage_start,?) WHERE id=(SELECT id FROM warmup_sessions WHERE status='requested' AND requested_at >= ? AND NOT EXISTS (SELECT 1 FROM warmup_sessions WHERE status='running') ORDER BY requested_at DESC LIMIT 1)").bind(status?.engineTemperature??null,status?.battery??null,cutoff).run();
    await env.DB.prepare("UPDATE warmup_sessions SET status='finished' WHERE status='requested' AND EXISTS (SELECT 1 FROM warmup_sessions WHERE status='running')").run();
    const result=await env.DB.prepare("SELECT s.id,s.started_at AS startedAt,s.planned_minutes AS plannedMinutes,n.start_sent AS startSent,n.two_minute_sent AS twoMinuteSent FROM warmup_sessions s JOIN warmup_notification_state n ON n.session_id=s.id WHERE s.status='running' AND s.started_at IS NOT NULL").all();
    for(const session of result.results||[]) {
      if(!session.startSent) await sendWarmupNotification(env,session,"start","Прогрев начался","StarLine подтвердил запуск двигателя. Запланировано "+session.plannedMinutes+" минут прогрева.");
      if(!session.twoMinuteSent&&warmupNotificationWindow(session.startedAt,session.plannedMinutes).twoMinutes) {
        await sendWarmupNotification(env,session,"two_minutes","До конца прогрева около 2 минут","Проверьте автомобиль. Окончание прогрева скоро.");
      }
    }
  } else {
    await env.DB.prepare("UPDATE warmup_sessions SET status='finished', stopped_at=?, engine_temperature_end=?, battery_voltage_end=? WHERE status='running'").bind(now,status?.engineTemperature??null,status?.battery??null).run();
    const result=await env.DB.prepare("SELECT s.id FROM warmup_sessions s JOIN warmup_notification_state n ON n.session_id=s.id WHERE s.status='finished' AND s.started_at IS NOT NULL AND n.finished_sent=0").all();
    for(const session of result.results||[]) await sendWarmupNotification(env,session,"finished","Прогрев завершён",engineRunning?"StarLine подтвердил завершение режима автозапуска. Двигатель работает.":"StarLine подтвердил, что двигатель остановлен.");
  }
}
// The cron wakes every minute, but idle cars need only hourly telemetry. Keep
// minute-by-minute lightweight confirmation only for a recent requested/running session.
export async function scheduledPollMode(env,now=Date.now()) {
  if(new Date(now).getUTCMinutes()===0)return "full";
  if(!env.DB)return "skip";
  try{
    const rows=await readWarmupSessions(env);
    const active=rows.some(x=>{
      const requested=Date.parse(x.requestedAt||""),started=Date.parse(x.startedAt||"");
      return x.status==="requested"&&Number.isFinite(requested)&&now-requested>=0&&now-requested<120000
        || x.status==="running"&&Number.isFinite(started)&&now-started>=0&&now-started<(Math.min(60,Math.max(1,Number(x.plannedMinutes)||15))+5)*60000;
    });
    if(active)return "fast";
  }catch{}
  return "skip";
}
async function readWarmupSessions(env) {
  const result=await env.DB.prepare("SELECT id,status,requested_at AS requestedAt,started_at AS startedAt,stopped_at AS stoppedAt,planned_minutes AS plannedMinutes,engine_temperature_start AS engineTemperatureStart,engine_temperature_end AS engineTemperatureEnd,battery_voltage_start AS batteryVoltageStart,battery_voltage_end AS batteryVoltageEnd FROM warmup_sessions ORDER BY requested_at DESC LIMIT 100").all();
  return result.results||[];
}

// Public StarLine OpenAPI comfort-option IDs, not arbitrary CAN or flexible-logic commands.
const COMFORT_IDS=new Set(["eng_steering_wheel_heater","eng_window_mirror_heater","eng_seat_heater","eng_climate_cfg","eng_climate_cfg_auto","eng_seat_cooler"]);
function comfortError(stage,providerCode=null){return Object.assign(new Error(stage),{stage,providerCode})}
function normalizeComfort(payload){
  if(!Array.isArray(payload?.comfort_options))throw comfortError("comfort_format");
  const seen=new Set(), options=[];
  for(const item of payload.comfort_options){
    if(!COMFORT_IDS.has(item?.id))continue;
    if(seen.has(item.id)||typeof item.enabled!=="boolean")throw comfortError("comfort_format");
    seen.add(item.id);const option={id:item.id,enabled:item.enabled};
    if(item.id==="eng_climate_cfg"){
      const m=item.modifier;
      if(m&&[m.min,m.max,m.step,m.value].every(Number.isInteger)&&m.step>0&&m.min>=0&&m.max<=50&&m.min<=m.value&&m.value<=m.max&&(m.value-m.min)%m.step===0)option.modifier={min:m.min,max:m.max,step:m.step,value:m.value};
    }
    options.push(option);
  }
  return options;
}
async function comfortRequest(deviceId,headers,changes=null){
  const base=STARLINE_API+"/json/v1/device/"+encodeURIComponent(deviceId);
  async function read(){
    const response=await fetchWithTimeout(base+"/supported_comfort_options",{headers});
    let data;try{data=await response.json()}catch{throw comfortError("comfort_read",response.status)}
    if(!response.ok||Number(String(data?.code??"").replace(",",""))!==200)throw comfortError("comfort_read",data?.code??response.status);
    return normalizeComfort(data);
  }
  const options=await read();
  if(changes===null)return {options,confirmed:true};
  const byId=new Map(options.map(o=>[o.id,o]));
  for(const delta of changes){
    const option=byId.get(delta.id);
    if(!option)throw comfortError("comfort_unsupported");
    if(delta.id==="eng_climate_cfg"&&(!option.modifier||!Number.isInteger(delta.value)||delta.value<option.modifier.min||delta.value>option.modifier.max||(delta.value-option.modifier.min)%option.modifier.step!==0))throw comfortError("comfort_range");
  }
  // Send only documented supported options, maintaining unchanged settings as read from StarLine.
  const body=options.map(o=>{const delta=changes.find(d=>d.id===o.id);const entry={id:o.id,enabled:delta?.enabled??o.enabled};if(o.modifier)entry.modifier={value:delta?.value??o.modifier.value};return entry});
  let response,data,accepted=false;
  try{
    response=await fetchWithTimeout(base+"/put_comfort_options",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({comfort_options:body})});
    data=await response.json();
    accepted=response.ok&&Number(String(data?.code??"").replace(",",""))===200;
  }catch{}
  // Never resend an uncertain request. Confirm by independent readback.
  let actual;try{actual=await read()}catch{return {options:null,accepted,confirmed:false,stage:"comfort_verify",providerCode:data?.code??response?.status??null}}
  const confirmed=changes.every(d=>{const a=actual.find(o=>o.id===d.id);return a&&a.enabled===d.enabled&&(d.id!=="eng_climate_cfg"||a.modifier?.value===d.value)});
  return {options:actual,accepted,confirmed,stage:confirmed?null:"comfort_verify",providerCode:data?.code??response?.status??null};
}
function validComfortChanges(changes){
  return Array.isArray(changes)&&changes.length>0&&changes.length<=COMFORT_IDS.size&&new Set(changes.map(x=>x?.id)).size===changes.length&&changes.every(x=>x&&COMFORT_IDS.has(x.id)&&typeof x.enabled==="boolean"&&(x.id==="eng_climate_cfg"?Number.isInteger(x.value):x.value===undefined));
}

async function sendCommand(env, action, changes=null, session=null) {
  const commands={
    signal:{type:"poke",value:1,capability:"poke"},
    arm:{type:"arm_start",value:1,capability:"arm_start"},
    disarm:{type:"arm_stop",value:1,capability:"arm_stop"},
    start:{type:"ign_start",value:1,capability:"ign_start"},
    stop:{type:"ign_stop",value:1,capability:"ign_stop"}
  };
  let command=commands[action];
  if(!command&&action!=="comfort_read"&&action!=="comfort_write") throw Object.assign(new Error("unsupported_command"),{stage:"unsupported_command"});
  let stage="app_code";
  try {
    const {userId,cookie}=session||await authenticateStarline(env);
    const headers={cookie:`slnet=${cookie}`,"user-agent":"JetourConnect/1.0"};
    stage="command_device_list";
    const infoResponse=await fetchWithTimeout(`${STARLINE_API}/json/v2/user/${encodeURIComponent(userId)}/user_info`,{headers});
    let info=null;
    try { info=await infoResponse.json(); } catch {}
    if(infoResponse.status===429||Number(String(info?.code??"").replace(/[^0-9]/g,""))===429)throw Object.assign(new Error("command_device_list"),{stage:"command_device_list",providerCode:429,providerMessage:"StarLine request limit reached"});
    let deviceId=null, selectedDevice=null;
    if(infoResponse.ok&&Number(String(info?.code??"").replace(",",""))===200) {
      const candidates=[...(Array.isArray(info.devices)?info.devices:[]),...(Array.isArray(info.shared_devices)?info.shared_devices:[])];
      if(candidates.length!==1) throw Object.assign(new Error("multiple_devices"),{stage:"multiple_devices",providerMessage:"Command cancelled: select a single vehicle first"});
      const candidate=candidates[0];
      selectedDevice=candidate;
      deviceId=candidate?.device_id??candidate?.id??null;
    }
    if(!deviceId) {
      const listUrl=new URL(`${STARLINE_API}/json/v1/user/${encodeURIComponent(userId)}/deviceList`);
      listUrl.search=new URLSearchParams({alias:"true",status:"true"});
      const listResponse=await fetchWithTimeout(listUrl,{headers});
      let list=null;
      try { list=await listResponse.json(); } catch {}
      if(!listResponse.ok||Number(String(list?.code??"").replace(",",""))!==200||!Array.isArray(list?.data?.devices)) {
        const providerMessage=String(list?.codestring||"Unable to list devices").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120);
        throw Object.assign(new Error("command_device_list"),{stage,providerCode:list?.code??listResponse.status,providerMessage});
      }
      if(list.data.devices.length!==1) throw Object.assign(new Error("multiple_devices"),{stage:"multiple_devices",providerMessage:"Command cancelled: select a single vehicle first"});
      selectedDevice=list.data.devices[0];
      deviceId=selectedDevice?.device_id??null;
    }
    if(!deviceId) throw Object.assign(new Error("no_devices"),{stage:"no_devices"});
    if(session?.deviceId!=null&&String(session.deviceId)!==String(deviceId))throw Object.assign(new Error("device_changed"),{stage:"device_changed"});
    const reportedOnline=Number(selectedDevice?.status)===1
      || String(selectedDevice?.status||"").toLowerCase()==="online";
    if(action==="comfort_read")return await comfortRequest(deviceId,headers);
    if(!reportedOnline) throw Object.assign(new Error("device_offline"),{stage:"device_offline",providerMessage:"StarLine reports the vehicle offline"});
    if(action==="comfort_write"){stage="comfort_write";return await comfortRequest(deviceId,headers,changes)}
    // Engine commands are fixed, documented API operations. The button library is optional
    // and may be separately throttled; do not make explicit start/stop depend on it.
    if(!["start","stop"].includes(action)) {
    stage="command_capabilities";
    const library={controls:await readControlLibrary(env,deviceId,cookie)};
    if(!Object.prototype.hasOwnProperty.call(library.controls,command.capability)&&["arm","disarm"].includes(action)&&Object.prototype.hasOwnProperty.call(library.controls,"arm")) {
      command={type:"arm",value:action==="arm"?1:0,capability:"arm"};
    }
    if(!Object.prototype.hasOwnProperty.call(library.controls,command.capability)) {
      throw Object.assign(new Error("command_unsupported"),{stage:"command_unsupported",providerMessage:"This StarLine device does not advertise this command"});
    }
    }
    stage="command_send";
    const response=await fetchWithTimeout(`${STARLINE_API}/json/v2/device/${encodeURIComponent(deviceId)}/async`,{
      method:"POST",
      headers:{...headers,"content-type":"application/json"},
      body:JSON.stringify({type:command.type,value:command.value})
    });
    let result=null;
    try { result=await response.json(); } catch {}
    if(!response.ok||Number(String(result?.code??"").replace(",",""))!==200) {
      const providerMessage=String(result?.codestring||"Invalid command response").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120);
      throw Object.assign(new Error("command_send"),{stage,providerCode:result?.code??response.status,providerMessage});
    }
    if(result?.type!==command.type||Number(result?.value)!==command.value) {
      throw Object.assign(new Error("command_mismatch"),{stage:"command_mismatch",providerMessage:"StarLine returned a different active command; verify status before retrying"});
    }
    return {accepted:true,action,commandId:typeof result.cmd_id==="string"?result.cmd_id:null};
  } catch(error) {
    if(error?.stage) throw error;
    throw Object.assign(new Error(stage),{stage});
  }
}

const SERVICE_VAPID_PUBLIC_KEY='BEbr1DWyjKN7L4D_t8AdSaXZSlxXsWsnnJlyIGHFWPPdz3BKMjFQFJJbT8weha76ULkkbzdJfXxM_iXdor_QR6E';
const serviceText=value=>new TextEncoder().encode(value);
const serviceConcat=(...parts)=>{const length=parts.reduce((sum,part)=>sum+part.length,0),out=new Uint8Array(length);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length;}return out;};
const serviceB64=(bytes)=>btoa(Array.from(bytes,x=>String.fromCharCode(x)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const serviceUnB64=value=>{let text=String(value||'').replace(/-/g,'+').replace(/_/g,'/');while(text.length%4)text+='=';return Uint8Array.from(atob(text),c=>c.charCodeAt(0));};
async function serviceHmac(keyBytes,message){const key=await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',key,message));}
async function serviceHkdfExpand(prk,info,length){let previous=new Uint8Array(0),out=new Uint8Array(0),counter=1;while(out.length<length){previous=await serviceHmac(prk,serviceConcat(previous,info,new Uint8Array([counter++])));out=serviceConcat(out,previous);}return out.slice(0,length);}
async function ensureServicePushTables(env){
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS service_push_reminders (endpoint TEXT PRIMARY KEY, subscription_json TEXT NOT NULL, start_date TEXT NOT NULL, start_mileage REAL NOT NULL DEFAULT 0, lead_days INTEGER NOT NULL DEFAULT 30, lead_km REAL NOT NULL DEFAULT 500, sent_milestones TEXT NOT NULL DEFAULT "[]", updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
}
function getServiceVapidKeys(env){
  if(!env.SERVICE_VAPID_PRIVATE_KEY)throw new Error('VAPID private key unavailable');
  return {privateJwk:JSON.parse(env.SERVICE_VAPID_PRIVATE_KEY),publicKey:SERVICE_VAPID_PUBLIC_KEY};
}
async function serviceVapidToken(endpoint,privateJwk,publicKey){
  const origin=new URL(endpoint).origin,header=serviceB64(serviceText(JSON.stringify({typ:'JWT',alg:'ES256'}))),payload=serviceB64(serviceText(JSON.stringify({aud:origin,exp:Math.floor(Date.now()/1000)+12*60*60,sub:'https://github.com/arusck-coder/starline-jetour'}))),input=header+'.'+payload;
  const key=await crypto.subtle.importKey('jwk',privateJwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const signature=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,serviceText(input)));
  return {token:input+'.'+serviceB64(signature),publicKey};
}
async function encryptServicePush(subscription,payload){
  const userPublic=serviceUnB64(subscription.keys.p256dh),auth=serviceUnB64(subscription.keys.auth);
  if(userPublic.length!==65||auth.length<16)throw new Error('Invalid push subscription keys');
  const recipient=await crypto.subtle.importKey('raw',userPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const sender=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const senderPublic=new Uint8Array(await crypto.subtle.exportKey('raw',sender.publicKey));
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:recipient},sender.privateKey,256));
  const authPrk=await serviceHmac(auth,shared);
  const ikm=await serviceHkdfExpand(authPrk,serviceConcat(serviceText('WebPush: info\0'),userPublic,senderPublic),32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const prk=await serviceHmac(salt,ikm);
  const cek=await serviceHkdfExpand(prk,serviceText('Content-Encoding: aes128gcm\0'),16);
  const nonce=await serviceHkdfExpand(prk,serviceText('Content-Encoding: nonce\0'),12);
  const aes=await crypto.subtle.importKey('raw',cek,{name:'AES-GCM'},false,['encrypt']);
  const plaintext=serviceConcat(serviceText(JSON.stringify(payload)),new Uint8Array([2]));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,tagLength:128},aes,plaintext));
  const header=new Uint8Array(21),view=new DataView(header.buffer);header.set(salt,0);view.setUint32(16,4096);header[20]=senderPublic.length;
  return serviceConcat(header,senderPublic,encrypted);
}
async function sendServicePush(subscription,payload,env){
  const keys=await getServiceVapidKeys(env),auth=await serviceVapidToken(subscription.endpoint,keys.privateJwk,keys.publicKey),body=await encryptServicePush(subscription,payload);
  return fetch(subscription.endpoint,{method:'POST',headers:{'Authorization':'vapid t='+auth.token+', k='+auth.publicKey,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream','TTL':'86400','Urgency':'normal'},body});
}
async function sendServiceReminders(env,status){
  await ensureServicePushTables(env);
  const rows=await env.DB.prepare('SELECT endpoint,subscription_json,start_date,start_mileage,lead_days,lead_km,sent_milestones FROM service_push_reminders').all();
  const rawMileage=status?.mileage,currentMileage=Number(rawMileage),hasMileage=rawMileage!==null&&rawMileage!==undefined&&Number.isFinite(currentMileage)&&currentMileage>=0,now=Date.now();
  for(const row of rows.results||[]){
    let sent=[];try{sent=JSON.parse(row.sent_milestones||'[]')}catch{}
    const start=new Date(String(row.start_date||'2026-08-01')+'T00:00:00Z'),startMileage=Number(row.start_mileage)||0,leadDays=Math.max(1,Math.min(90,Number(row.lead_days)||30)),leadKm=Math.max(100,Math.min(5000,Number(row.lead_km)||500));
    if(!Number.isFinite(start.getTime()))continue;
    let subscription;try{subscription=JSON.parse(row.subscription_json)}catch{continue}
    for(let n=1;n<=15;n++){
      if(sent.includes(n))continue;
      const dueDate=new Date(start);dueDate.setUTCMonth(dueDate.getUTCMonth()+12*n);
      const daysLeft=Math.ceil((dueDate.getTime()-now)/86400000),kmLeft=hasMileage?startMileage+n*10000-currentMileage:Infinity;
      if(daysLeft>leadDays&&kmLeft>leadKm)continue;
      const reason=daysLeft<=leadDays?'Плановое ТО-'+n+' ориентировочно '+dueDate.toLocaleDateString('ru-RU',{timeZone:'UTC'})+'.':'До порога ТО-'+n+' осталось около '+Math.max(0,Math.round(kmLeft)).toLocaleString('ru-RU')+' км.';
      try{
        const response=await sendServicePush(subscription,{title:'Приближается техническое обслуживание',body:reason,tag:'jetour-service-'+n,url:'https://arusck-coder.github.io/starline-jetour/?source=service-reminder'},env);
        if(response.status===404||response.status===410){await env.DB.prepare('DELETE FROM service_push_reminders WHERE endpoint=?').bind(row.endpoint).run();break;}
        if(!response.ok)break;
        sent.push(n);await env.DB.prepare('UPDATE service_push_reminders SET sent_milestones=?,updated_at=CURRENT_TIMESTAMP WHERE endpoint=?').bind(JSON.stringify(sent),row.endpoint).run();break;
      }catch{break;}
    }
  }
}

export default {
  async fetch(request,env) {
    // PR previews must never reach StarLine, even if credentials are configured by mistake.
    if(env.JETOUR_PREVIEW_ONLY==="1") {
      const path=new URL(request.url).pathname;
      if(request.method==="GET"&&path==="/health")return json({ok:true,preview:true},200,"*");
      return json({error:"Preview only: vehicle access is disabled"},403,"");
    }
    const origin=request.headers.get("origin")||"";
    const allowed=env.ALLOWED_ORIGIN||"";
    const url=new URL(request.url), path=url.pathname;
    // Public, non-sensitive health probe; browser navigation has no Origin header.
    if(request.method==="GET"&&path==="/health") return json({ok:true},200,"*");
    if(origin!==allowed) return new Response("Forbidden",{status:403});
    if(request.method==="OPTIONS") return json({},204,allowed);
    if(request.method==="GET"&&path==="/api/notifications/vapid"){
      try { await ensureServicePushTables(env); const keys=await getServiceVapidKeys(env); return json({publicKey:keys.publicKey},200,allowed); }
      catch { return json({error:"Push configuration unavailable"},503,allowed); }
    }
    const statusRoute=request.method==="GET"&&path==="/api/status";
    const trackRoute=request.method==="GET"&&path==="/api/track";
    const commandRoute=request.method==="POST"&&path==="/api/command";
    const comfortRoute=["GET","POST"].includes(request.method)&&path==="/api/comfort";
    const batteryHistoryRoute=request.method==="GET"&&path==="/api/battery-history";
    const mileageHistoryRoute=request.method==="GET"&&path==="/api/mileage-history";
    const eventsRoute=request.method==="GET"&&path==="/api/events";
    const warmupsRoute=request.method==="GET"&&path==="/api/warmups";
    const warmupStartRoute=request.method==="POST"&&path==="/api/warmup/start";
    const serviceReminderRoute=request.method==="POST"&&path==="/api/service-reminders";
    if(!comfortRoute&&!statusRoute&&!trackRoute&&!commandRoute&&!batteryHistoryRoute&&!mileageHistoryRoute&&!eventsRoute&&!warmupsRoute&&!warmupStartRoute&&!serviceReminderRoute) return json({error:"Not found"},404,allowed);
    if(!env.APP_ACCESS_KEY||request.headers.get("authorization")!==`Bearer ${env.APP_ACCESS_KEY}`) return json({error:"Unauthorized"},401,allowed);
    if(serviceReminderRoute){
      let body;try{body=await request.json()}catch{return json({error:"Invalid request"},400,allowed)}
      const subscription=body?.subscription,startDate=String(body?.startDate||''),startMileage=Number(body?.startMileage??0);
      if(!subscription||typeof subscription.endpoint!=="string"||!subscription.endpoint.startsWith("https://")||!subscription.keys?.p256dh||!subscription.keys?.auth||!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||!Number.isFinite(startMileage)||startMileage<0)return json({error:"Invalid service reminder subscription"},400,allowed);
      try{
        await ensureServicePushTables(env);
        await env.DB.prepare('INSERT INTO service_push_reminders (endpoint,subscription_json,start_date,start_mileage,lead_days,lead_km) VALUES (?,?,?,?,30,500) ON CONFLICT(endpoint) DO UPDATE SET subscription_json=excluded.subscription_json,start_date=excluded.start_date,start_mileage=excluded.start_mileage,updated_at=CURRENT_TIMESTAMP').bind(subscription.endpoint,JSON.stringify(subscription),startDate,startMileage).run();
        return json({ok:true,backgroundPush:true},200,allowed);
      }catch{return json({error:"Could not save service reminder"},503,allowed);}
    }
    const required=["STARLINE_APP_ID","STARLINE_APP_SECRET","STARLINE_LOGIN","STARLINE_PASSWORD"];
    const missing=required.filter(name=>!env[name]);
    if(missing.length) return json({error:"Missing Worker secrets",missing},503,allowed);
    if(comfortRoute){
      let changes=null;
      if(request.method==="POST"){
        let body;try{body=await request.json()}catch{return json({error:"Invalid request"},400,allowed)}
        changes=body?.changes;
        if(!validComfortChanges(changes))return json({error:"Invalid comfort options",stage:"comfort_input"},400,allowed);
      }
      try{return json(await sendCommand(env,changes===null?"comfort_read":"comfort_write",changes),200,allowed)}
      catch(error){return json({error:"StarLine comfort failed",stage:error?.stage||"comfort_unknown",providerCode:error?.providerCode??null},502,allowed)}
    }
    if(batteryHistoryRoute) {
      try { return json({readings:await readBatteryHistory(env,url.searchParams.get("hours"))},200,allowed); }
      catch(error) { return json({error:"Battery history storage is not configured"},503,allowed); }
    }
    if(mileageHistoryRoute) {
      try { const offset=Number(url.searchParams.get("tzOffset")||0); return json(await readMileageHistory(env,url.searchParams.get("days"),offset),200,allowed); }
      catch(error) { console.error("Mileage history read failed",error?.message||"unknown error"); return json({error:"Mileage history storage is not configured"},503,allowed); }
    }
    if(trackRoute) {
      const date=String(url.searchParams.get("date")||"");
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return json({error:"date must be YYYY-MM-DD"},400,allowed);
      const offsetRaw=Number(url.searchParams.get("tzOffset")||0);
      const offset=Number.isFinite(offsetRaw)?Math.max(-840,Math.min(840,offsetRaw)):0;
      const [year,month,day]=date.split("-").map(Number);
      const begin=Math.floor((Date.UTC(year,month-1,day)+offset*60000)/1000);
      const end=begin+86400-1;
      if(!Number.isFinite(begin)||new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10)!==date)return json({error:"Invalid date"},400,allowed);
      try {
        const result=await getStatus(env,offset,{begin,end});
        const track=result._track;
        return json({date,way:track?.way||[],mileage:track?.mileage||0,movingTime:track?.movingTime||0,waitingTime:track?.waitingTime||0,refreshedAt:new Date().toISOString()},200,allowed);
      } catch(error) {
        const stage=typeof error?.stage==="string"?error.stage:"track";
        return json({error:"Unable to load StarLine track",stage,providerCode:error?.providerCode??null,providerMessage:error?.providerMessage||null},502,allowed);
      }
    }
    if(eventsRoute) {
      let refreshError=null;
      try {
        // Refresh the journal from StarLine without reading telemetry, tracks, or vehicle controls.
        const status=await getStatus(env,0,null,true);
        const context=status._eventContext;
        const fresh=await readStarlineEvents(context?.deviceId,context?.cookie,2,{strict:true,env});
        if(env.DB)await storeStarlineEvents(env,fresh);
      } catch(error) {
        refreshError={stage:error?.stage||"events_refresh"};
        if(error?.providerCode!==undefined)refreshError.providerCode=error.providerCode;
        if(error?.providerMessage)refreshError.providerMessage=error.providerMessage;
        console.error("StarLine event refresh failed",JSON.stringify(refreshError));
      }
      try {
        let events=await readStoredEvents(env,url.searchParams.get("days"));
        const unresolved=[...new Set(events.filter(event=>String(event.description||"").startsWith("Событие StarLine №")).map(event=>Number(event.eventId)).filter(Number.isFinite))].slice(0,10);
        for(let i=0;!refreshError&&i<unresolved.length;i+=10) {
          const batch=await Promise.all(unresolved.slice(i,i+10).map(async id=>[id,await readEventDescription(id,env)]));
          for(const [id,meta] of batch)if(meta)await env.DB.prepare("UPDATE starline_events SET description=?,group_id=COALESCE(group_id,?) WHERE event_id=? AND description LIKE 'Событие StarLine №%'").bind(meta.description,meta.groupId,id).run();
        }
        if(unresolved.length)events=await readStoredEvents(env,url.searchParams.get("days"));
        return json({events,refreshedAt:new Date().toISOString(),refreshError},200,allowed);
      } catch(error) {
        console.error("StarLine event history read failed",error?.message||"unknown error");
        return json({error:"Unable to read StarLine event history",stage:"events_storage"},503,allowed);
      }
    }
    if(statusRoute) {
      const timezoneOffset=Number(url.searchParams.get("tzOffset")||0);
      const fast=url.searchParams.get("confirm")==="1";
      try { const status=await getStatus(env,Number.isFinite(timezoneOffset)?timezoneOffset:0,null,fast); if(env.DB) { try { await updateWarmupSessions(env,status.engineRunning,status); } catch(error) { console.error("Warmup sync failed",error?.message||"unknown error"); } if(!fast)try { await Promise.allSettled([storeTelemetryReading(env,status),storeMileageSnapshot(env,status),storeStarlineEvents(env,status._events)]).then(results=>{for(const r of results)if(r.status==="rejected")console.error("History write failed",r.reason?.message||"unknown")}); } catch(error) { console.error("Telemetry/event history write failed",error?.message||"unknown error"); } } const {_events,_eventContext,...publicStatus}=status; return json(publicStatus,200,allowed); }
      catch(error) {
        const stage=typeof error?.stage==="string"?error.stage:"unknown";
        const diagnostic=(error?.providerCode!==undefined||stage==="user_info_api"||stage==="user_info_http"||stage.endsWith("_fallback"))?{providerCode:error?.providerCode??null,providerMessage:error?.providerMessage||null}:{};
        return json({error:"StarLine connection failed",stage,...diagnostic},502,allowed);
      }
    }
    if(warmupsRoute) {
      try { return json({sessions:await readWarmupSessions(env)},200,allowed); }
      catch(error) { console.error("Warmup history read failed",error?.message||"unknown error"); return json({error:"Warmup history storage is not configured"},503,allowed); }
    }
    if(warmupStartRoute) {
      let warmupBody;
      try { warmupBody=await request.json(); } catch { return json({error:"Invalid request"},400,allowed); }
      const duration=Number(warmupBody?.duration);
      if(!Number.isInteger(duration)||duration<5||duration>60) return json({error:"Duration must be an integer from 5 to 60 minutes"},400,allowed);
      let lock=null,holdLock=false;
      try {
        // Reserve one start per vehicle, including across simultaneous browser tabs.
        await readWarmupSessions(env);
        lock=await acquireWarmupStartLock(env);
        if(!lock)return json({error:"Warmup request already pending",stage:"engine_start_pending"},409,allowed);
        const status=await getStatus(env,0,null,true,true);
        if(status.online!==true) return json({error:"Vehicle is offline according to StarLine",stage:"device_offline"},409,allowed);
        if(status.engineRunning===true) return json({error:"Engine is already running",stage:"engine_already_running"},409,allowed);
        if(status.engineRunning!==false) return json({error:"StarLine cannot confirm the engine is stopped",stage:"engine_state_unknown"},409,allowed);
        const command=await sendCommand(env,"start",null,status._eventContext);holdLock=true;
        let session=null;try{session=await createWarmupSession(env,duration)}catch(error){console.error("Accepted warmup: history write failed",error?.message||"unknown")}
        return json({accepted:true,command,session,...(!session?{warning:"Warmup command accepted; history unavailable"}:{})},200,allowed);
      } catch(error) {
        const stage=typeof error?.stage==="string"?error.stage:"warmup_start";
        holdLock=stage==="command_send"||stage==="command_mismatch";
        return json({error:"Warmup start failed",stage,providerCode:error?.providerCode??null,providerMessage:error?.providerMessage||null},502,allowed);
      }finally{if(lock&&!holdLock)await releaseWarmupStartLock(env,lock)}
    }
    let body;
    try { body=await request.json(); } catch { return json({error:"Invalid request"},400,allowed); }
    if(!["signal","arm","disarm","start","stop"].includes(body?.action)) return json({error:"Unsupported command"},400,allowed);
    try { return json(await sendCommand(env,body.action),200,allowed); }
    catch(error) {
      const stage=typeof error?.stage==="string"?error.stage:"unknown";
      return json({error:"StarLine command failed",stage,providerCode:error?.providerCode??null,providerMessage:error?.providerMessage||null},502,allowed);
    }
  },
  async scheduled(controller,env,ctx) {
    if(env.JETOUR_PREVIEW_ONLY==="1")return;
    ctx.waitUntil((async()=>{
      const required=["STARLINE_APP_ID","STARLINE_APP_SECRET","STARLINE_LOGIN","STARLINE_PASSWORD"];
      const missing=required.filter(name=>!env[name]);
      if(missing.length) throw new Error("Missing required StarLine Worker secrets");
      const mode=await scheduledPollMode(env,controller?.scheduledTime??Date.now());
      if(mode==="skip")return;
      const status=await getStatus(env,0,null,mode==="fast");
      try{await updateWarmupSessions(env,status.engineRunning,status)}catch(error){console.error("Scheduled warmup sync failed",error?.message||"unknown")}
      if(mode==="full"){
        const writes=await Promise.allSettled([storeTelemetryReading(env,status),storeMileageSnapshot(env,status),storeStarlineEvents(env,status._events),sendServiceReminders(env,status)]);
        for(const result of writes)if(result.status==="rejected")console.error("Scheduled history/reminder failed",result.reason?.message||"unknown");
      }
    })());
  }
};

