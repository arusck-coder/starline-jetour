const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');

class Element {
  constructor(){this.dataset={};this.children=[];this.style={setProperty(k,v){this[k]=v}}}
  append(el){this.children.push(el)}
  replaceChildren(...children){this.children=children}
}
const stage=new Element(), nodes={};
for(const name of ['.vehicle-render','.lg-car-status','[data-static-view]','[data-preview]','.vehicle-demo-control','.vehicle-demo-caption','.vehicle-render img','.vehicle-effects','.vehicle-smoke','.vehicle-zones'])nodes[name]=new Element();
stage.querySelector=s=>nodes[s];
let currentStage=stage, observer, onChange;
const document={querySelector:s=>s==='.static-vehicle'?currentStage:s==='#content'?{}:null,createElement:()=>new Element(),addEventListener:(name,fn)=>{if(name==='change')onChange=fn}};
class MutationObserver{constructor(fn){observer=fn}observe(){}}
stage.dataset={demo:'true',zoneBits:'000000'};
vm.runInNewContext(read('assets/vehicle/scene.js'),{document,MutationObserver});
const choose=(selector,value)=>onChange({target:{value,matches:s=>s===selector}});
const img=nodes['.vehicle-render img'];
const preview=v=>choose('[data-preview]',v);
const view=v=>choose('[data-static-view]',v);
assert.equal(stage.dataset.engine,'false');
for(const v of ['front-quarter','rear-quarter','front','rear','side','top']){
 view(v);assert.equal(img.src,'./assets/vehicle/front-quarter.png');
 const data=fs.readFileSync(path.join(root,'assets/vehicle/'+v+'.png'));
 assert.equal(data.readUInt32BE(16),768);assert.equal(data.readUInt32BE(20),512);assert.equal(data[25],6,'PNG has RGBA');
}
view('auto');preview('running');
assert.equal(stage.dataset.engine,'true');assert.equal(img.src,'./assets/vehicle/front-quarter.png');
assert.equal(nodes['.vehicle-smoke'].children.length,8);
preview('armed');assert.equal(img.src,'./assets/vehicle/front-quarter.png');assert.equal(stage.dataset.armed,'true');assert.equal(stage.dataset.engine,'false');
preview('weak');assert.equal(stage.dataset.alarm,'weak');
preview('strong');assert.equal(stage.dataset.alarm,'strong');
preview('off');assert.equal(stage.dataset.alarm,'none');preview('zones');assert.equal(nodes['.vehicle-zones'].children.length,3);preview('off');
view('front');preview('running');assert.equal(img.src,'./assets/vehicle/front-quarter.png');
stage.dataset={demo:'false',liveEngine:'true',liveArmed:'true',liveAlarm:'false',fresh:'true',zoneBits:'000000'};
observer();assert.equal(stage.dataset.engine,'true');assert.equal(stage.dataset.armed,'true');assert.equal(nodes['.vehicle-demo-control'].hidden,true);
preview('strong');assert.equal(stage.dataset.alarm,'none','demo mode cannot override actual status');
stage.dataset.liveAlarm='true';stage.dataset.zoneBits='100001';observer();
assert.equal(img.src,'./assets/vehicle/front-quarter.png');assert.equal(stage.dataset.alarm,'strong');assert.equal(nodes['.vehicle-zones'].children.length,2);
const sw=read('sw.js');new vm.Script(sw);
for(const v of ['front-quarter','rear-quarter','front','rear','side','top','scene.css','scene.js','cabin.webp']){
 const filename=v.includes('.')?v:v+'.png';assert.ok(sw.includes('./assets/vehicle/'+filename));
}
const html=read('index.html');
for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(m[1].trim())new vm.Script(m[1]);
assert.ok(html.includes('scene.js'));assert.ok(html.includes('scene.css'));assert.ok(!html.includes('three.module.js'));
console.log('PASS: 6 RGBA PNGs, 5 demo effects, independent engine/arm state, real alarm, zone view, fixed view, PWA precache list, JS syntax');
