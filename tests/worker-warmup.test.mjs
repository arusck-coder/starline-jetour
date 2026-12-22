import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../worker/src/index.js',import.meta.url),'utf8');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID,subtle:{digest:async(algo,bytes)=>Uint8Array.from(createHash(algo.replace('-','').toLowerCase()).update(bytes).digest()).buffer}}});
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE warmup_sessions (id TEXT PRIMARY KEY NOT NULL,status TEXT NOT NULL CHECK(status IN ('requested','running','finished')),requested_at TEXT NOT NULL,started_at TEXT,stopped_at TEXT,planned_minutes INTEGER NOT NULL,engine_temperature_start REAL,engine_temperature_end REAL,battery_voltage_start REAL,battery_voltage_end REAL)`);
let failInsert=false,providerState=0,sendCount=0,remote=0,routes=[],deviceId='mock-vehicle',rateLimited=false;
const env={APP_ACCESS_KEY:'test',ALLOWED_ORIGIN:'https://test.example',STARLINE_APP_ID:'mock',STARLINE_APP_SECRET:'mock',STARLINE_LOGIN:'mock',STARLINE_PASSWORD:'mock',
 DB:{prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async run(){if(failInsert&&sql.startsWith('INSERT INTO warmup_sessions'))throw Error('D1 failure');return stmt.run(...args)},async all(){return {results:stmt.all(...args)}},async first(){return stmt.get(...args)}}},async run(){return stmt.run()},async all(){return {results:stmt.all()}}}}}};
function reply(obj,status=200,headers={}){return new Response(JSON.stringify(obj),{status,headers})}
globalThis.fetch=async (input,init={})=>{
 const u=new URL(input),p=u.pathname;routes.push(p);
 if(p.endsWith('/getCode/'))return reply({state:1,desc:{code:'mock-code'}});
 if(p.endsWith('/getToken/'))return reply({state:1,desc:{token:'mock-token'}});
 if(p.endsWith('/user/login/'))return reply({state:1,desc:{user_token:'mock-user-token'}});
 if(p.endsWith('/auth.slid'))return reply({user_id:'mock-user'},200,{'set-cookie':'slnet=mock-cookie; Path=/'});
 if(p.endsWith('/user_info'))return reply({code:200,devices:[{device_id:deviceId,status:1,car_state:{arm:0,ign:providerState,r_start:remote,alarm:0}}],shared_devices:[]});
 if(p.endsWith('/ctrls_library'))return rateLimited?reply({code:429},429):reply({code:'200',controls:{ign_start:{},ign_stop:{}}});
 if(p.endsWith('/async')){sendCount++;const body=JSON.parse(init.body);return reply({code:200,...body,cmd_id:'mock-command'})}
 throw Error('Unexpected mocked route: '+p);
};
const request=(path,body)=>worker.fetch(new Request('https://worker.example'+path,{method:body?'POST':'GET',headers:{origin:env.ALLOWED_ORIGIN,authorization:'Bearer test','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),env);
const start=()=>request('/api/warmup/start',{duration:15});
const status=()=>request('/api/status?confirm=1');
const all=()=>db.prepare('SELECT * FROM warmup_sessions ORDER BY requested_at DESC').all();
const pair=await Promise.all([start(),start()]);assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);let r=pair.find(x=>x.status===200);assert.equal(sendCount,1);const id=(await r.json()).session.id;assert.equal(all()[0].status,'requested');
const pending=await start();assert.equal(pending.status,409);assert.equal((await pending.json()).stage,'engine_start_pending');assert.equal(sendCount,1);
assert.equal((await status()).status,200);assert.equal(all()[0].status,'requested');
providerState=1;remote=1;assert.equal((await status()).status,200);assert.equal(all()[0].status,'running');console.log('PASS warmup accepted => pending => confirmed running');
r=await start();assert.equal(r.status,409);assert.equal(sendCount,1);console.log('PASS blocked while already running');
providerState=0;remote=0;await status();assert.equal(all()[0].status,'finished');console.log('PASS stopped => completed');
db.prepare('INSERT INTO warmup_sessions(id,status,requested_at,planned_minutes) VALUES (?,?,?,?)').run('old','requested',new Date(Date.now()-180000).toISOString(),15);
providerState=1;remote=1;await status();assert.equal(db.prepare('SELECT status,started_at FROM warmup_sessions WHERE id=?').get('old').status,'finished');console.log('PASS expired pending cannot be attached to outside start');
providerState=0;remote=0;await status();
deviceId='mock-uncached-vehicle';rateLimited=true;
let pre=sendCount;r=await start();assert.equal(r.status,502);assert.equal((await r.json()).providerCode,429);assert.equal(sendCount,pre);
console.log('PASS warmup endpoint 429 without cache sends no command');
deviceId='mock-vehicle';rateLimited=true;
failInsert=true;pre=sendCount;r=await start();
const uncertain=await r.json();assert.equal(r.status,200);assert.equal(uncertain.accepted,true);assert.ok(uncertain.warning,'accepted command reports failed D1 journal write');assert.equal(sendCount,pre+1);
console.log('PASS cached capabilities survive provider limit; accepted start survives D1 write failure without retry');
