const STARLINE_ID = "https://id.starline.ru/apiV3";
const STARLINE_API = "https://developer.starline.ru";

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
    "access-control-allow-methods":"GET,OPTIONS",
    "vary":"Origin"
  }});
}
async function slResponse(response) {
  const body=await response.json();
  if(!response.ok || Number(body.state)!==1) throw new Error("StarLine authorization failed");
  return body.desc;
}
async function getStatus(env) {
  const codeUrl=new URL(STARLINE_ID+"/application/getCode/");
  codeUrl.search=new URLSearchParams({appId:env.STARLINE_APP_ID,secret:await digest("MD5",env.STARLINE_APP_SECRET)});
  const code=await slResponse(await fetch(codeUrl));
  const tokenUrl=new URL(STARLINE_ID+"/application/getToken/");
  tokenUrl.search=new URLSearchParams({appId:env.STARLINE_APP_ID,secret:await digest("MD5",env.STARLINE_APP_SECRET+code.code)});
  const app=await slResponse(await fetch(tokenUrl));
  const loginUrl=new URL(STARLINE_ID+"/user/login/");
  loginUrl.searchParams.set("token",app.token);
  const form=new URLSearchParams({login:env.STARLINE_LOGIN,pass:await digest("SHA-1",env.STARLINE_PASSWORD)});
  const user=await slResponse(await fetch(loginUrl,{method:"POST",body:form}));
  const auth=await fetch(STARLINE_API+"/json/v2/auth.slid",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({slid_token:user.user_token})});
  if(!auth.ok) throw new Error("StarLine API authorization failed");
  const authData=await auth.json();
  const userId=authData.user_id;
  const cookie=(auth.headers.get("set-cookie")||"").match(/slnet=([^;]+)/)?.[1];
  if(!userId||!cookie) throw new Error("StarLine API token missing");
  const r=await fetch(`${STARLINE_API}/json/v2/user/${encodeURIComponent(userId)}/user_info`,{headers:{cookie:`slnet=${cookie}`}});
  if(!r.ok) throw new Error("StarLine status request failed");
  return await r.json();
}
export default {
  async fetch(request,env) {
    const origin=request.headers.get("origin")||"";
    const allowed=env.ALLOWED_ORIGIN||"";
    if(origin!==allowed) return new Response("Forbidden",{status:403});
    if(request.method==="OPTIONS") return json({},204,allowed);
    if(request.method==="GET"&&new URL(request.url).pathname==="/health") return json({ok:true},200,allowed);
    if(request.method!=="GET"||new URL(request.url).pathname!=="/api/status") return json({error:"Not found"},404,allowed);
    if(!env.APP_ACCESS_KEY||request.headers.get("authorization")!==`Bearer ${env.APP_ACCESS_KEY}`) return json({error:"Unauthorized"},401,allowed);
    try { return json(await getStatus(env),200,allowed); }
    catch { return json({error:"StarLine connection failed; check Worker secrets and API access"},502,allowed); }
  }
};
