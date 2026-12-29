/* Requires playwright. Run against a local copy, never against a real car. */
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
let serverOffline=false;
const server=http.createServer((req,res)=>{
 if(serverOffline){req.socket.destroy();return}
 const url=new URL(req.url,'http://localhost');
 const pathname=url.pathname.replace(/^\/starline-jetour\/?/,'/');
 const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache'});fs.createReadStream(file).pipe(res);
});
async function liveChecks(browserType,deviceName){
 const browser=await browserType.launch({headless:true});
 try {
  const context=await browser.newContext({...devices[deviceName],serviceWorkers:'allow'});
  const origin='http://127.0.0.1:'+server.address().port;
  let armed=false, engineRunning=false, warmupStarted=0, commandCount=0, failCommand=false, climateWrites=0,statusCalls=0,failBootStatus=true,cabinTemperature=-2,engineTemperature=-7;let options=[{id:'eng_seat_heater',enabled:false},{id:'eng_steering_wheel_heater',enabled:false},{id:'eng_climate_cfg',enabled:true,modifier:{min:15,max:29,step:1,value:22}}];
  await context.addInitScript(()=>localStorage.setItem('jetour-connect-api-key-v1','mock-test-only'));
  await context.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin===origin)return r.continue();
    if(url.hostname==='api.open-meteo.com')return r.fulfill({json:{current:{temperature_2m:-16.5,weather_code:0}},headers:{'Access-Control-Allow-Origin':origin}});
    if(url.hostname!=='jetour1.arusck.workers.dev')return r.abort();
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});
    if(url.pathname==='/api/events'){
      const descriptions=['Не удалось поставить на охрану','Двигатель не запустился','Тревога: сильный удар','Слабый удар','Открыта дверь','Двигатель запущен','Поставлен под охрану','Событие StarLine №123'];
      return r.fulfill({json:{events:descriptions.map((description,i)=>({description,timestamp:1700000000-i*60}))},headers:{'Access-Control-Allow-Origin':origin}});
    }
    if(url.pathname==='/api/comfort'){
      if(r.request().method()==='POST'){climateWrites++;const changes=r.request().postDataJSON().changes;assert.equal(changes.filter(x=>x.id==='eng_seat_heater').length,1);options=options.map(o=>({...o,...(changes.find(x=>x.id===o.id)?{enabled:changes.find(x=>x.id===o.id).enabled}:{})}));}
      return r.fulfill({json:{options,confirmed:true},headers:{'Access-Control-Allow-Origin':origin}});
    }
    if(url.pathname==='/api/warmup/start'){engineRunning=true;warmupStarted=Date.now()-8000;return r.fulfill({json:{accepted:true,session:{status:'requested',plannedMinutes:15}},headers:{'Access-Control-Allow-Origin':origin}})}
    if(url.pathname==='/api/warmups'){const now=Date.now();return r.fulfill({json:{sessions:engineRunning?[...(warmupStarted?[{status:'running',requestedAt:new Date(warmupStarted).toISOString(),startedAt:new Date(warmupStarted).toISOString(),plannedMinutes:15}]:[]),{status:'requested',requestedAt:new Date(now-3*60*60*1000).toISOString(),plannedMinutes:15}]:[]},headers:{'Access-Control-Allow-Origin':origin}})}
    if(url.pathname==='/api/command'){
      const data=r.request().postDataJSON();assert.equal(data.action,armed?'disarm':'arm');commandCount++;
      if(failCommand)return r.fulfill({status:502,json:{error:'StarLine command failed',stage:'command_send',providerCode:504},headers:{'Access-Control-Allow-Origin':origin}});
      return r.fulfill({json:{accepted:true},headers:{'Access-Control-Allow-Origin':origin}});
    }
    if(url.pathname==='/api/status'){statusCalls++;if(failBootStatus){failBootStatus=false;return r.fulfill({status:503,json:{error:'temporary offline'},headers:{'Access-Control-Allow-Origin':origin}})}return r.fulfill({json:{online:true,armed,engineRunning,remoteStart:engineRunning&&!warmupStarted,cabinTemperature,engineTemperature,alarm:false,doors:[false,false,false,false],hood:false,trunk:false,mileage:43210,obdTimestamp:Math.floor(Date.now()/1000)},headers:{'Access-Control-Allow-Origin':origin}})}
    return r.fulfill({json:{events:[],readings:[],sessions:[]},headers:{'Access-Control-Allow-Origin':origin}});
  });
  const page=await context.newPage();page.on('dialog',d=>d.accept());
  await page.goto(origin+'/starline-jetour/');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await page.waitForFunction(()=>!!navigator.serviceWorker.controller);failBootStatus=true;const bootCalls=statusCalls;await page.goto(origin+'/starline-jetour/');
  const stage=page.locator('.static-vehicle');
  await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.demo==='false');
  await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.fresh==='true');
  assert.ok(statusCalls>=bootCalls+2,'automatic connection recovery without settings');
  // Simulate an iPhone resuming with stale visualViewport metrics and an old saved vehicle state.
  await page.evaluate(()=>{const actual=innerHeight;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>actual-80});window.dispatchEvent(new Event('pageshow'));});
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(()=>Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-height'))-innerHeight)<=2));
  await page.evaluate(()=>{delete visualViewport.height});
  await page.locator('.home-event.critical').waitFor();
  for(const [width,height] of [[320,568],[375,667],[390,844],[430,932]]){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(100);
    assert.ok(await page.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      scrollTo(0,100);
      const appHeight=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-height'));return Math.abs(appHeight-innerHeight)<=2&&scrollY===0&&rect('.lg-comfort-card').bottom<=rect('#mobile-nav').top&&rect('.lg-actions').bottom<=rect('.lg-stats').top+1&&rect('.lg-stats').bottom<=rect('.lg-comfort-card').top+1&&rect('.vehicle-render').height>100;
    }), 'fixed dashboard '+width);
  }
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('.lg-header').isVisible(),false);
  assert.ok(await page.locator('.vehicle-render').evaluate(el=>getComputedStyle(el).backgroundImage.includes('front-quarter-studio-off.webp')));
  assert.ok(await page.locator('.vehicle-render').evaluate(el=>{
    const css=getComputedStyle(el);
    return (css.maskImage||css.webkitMaskImage).split('linear-gradient').length===3 && css.borderRadius==='0px';
  }),'studio blends softly along side edges');
  await page.evaluate(async()=>{const img=new Image();img.src='./assets/vehicle/front-quarter-studio-off.webp';await img.decode()});
  assert.ok(await page.locator('.home-weather-value').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  assert.ok(await page.locator('#mobile-nav').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight-10));
  assert.ok((await page.locator('.home-event-description').innerText()).includes('Не удалось поставить на охрану'));
  await page.waitForFunction(()=>document.querySelector('.home-weather-value strong')?.textContent==='-16.5°');
  assert.equal(await page.locator('.home-weather-value').getAttribute('href'),'https://www.gismeteo.ru/weather-barnaul-4720/now/');
  assert.equal(await page.locator('.home-weather-source').innerText(),'Open-Meteo');
  assert.equal(await page.locator('#title').isVisible(),false);
  await page.locator('#mobile-nav [data-page="Команды"]').click();
  await page.locator('.cm-row[data-command="Запуск"]').waitFor();
  assert.equal(await page.locator('.cm-row[data-command]').count(),3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.locator('#mobile-nav [data-page="Обзор"]').click();
  await page.locator('.jetour-drive-card [data-command="Охрана"]').click();
  await page.waitForFunction(()=>document.querySelector('.vehicle-command-status')?.textContent.includes('Команда принята'));
  assert.equal(await stage.getAttribute('data-armed'),'false');
  assert.equal(commandCount,1);
  armed=true;
  await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.armed==='true',{},{timeout:20000});
  await page.waitForFunction(()=>document.querySelector('.home-event-description')?.textContent.includes('Автомобиль поставлен на охрану'));
  await page.locator('.jetour-drive-card [data-command="Снять"]').tap();
  await page.waitForFunction(()=>document.querySelector('.vehicle-command-status')?.textContent.includes('Команда принята'));
  assert.equal(await stage.getAttribute('data-armed'),'true');
  armed=false;
  await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.armed==='false',{},{timeout:20000});
  assert.equal(commandCount,2);
  failCommand=true;
  await page.locator('.jetour-drive-card [data-command="Охрана"]').click();
  await page.waitForFunction(()=>document.querySelector('.vehicle-command-status')?.textContent.includes('код 504'));
  assert.equal(await stage.getAttribute('data-armed'),'false');
  armed=true;
  await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.armed==='true',{},{timeout:20000});
  assert.equal(commandCount,3,'no resend after ambiguous command failure');
  failCommand=false;
  // External start with only an old pending session: no invented countdown.
  engineRunning=true;
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#engine-countdown-label')?.textContent.includes('время запуска неизвестно'));
  assert.equal(await page.locator('#engine-countdown').innerText(),'—:—');
  engineRunning=false;
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.engine==='false'&&document.querySelector('.static-vehicle')?.dataset.fresh==='true');
  await page.locator('.jetour-drive-card [data-command="Запуск"]').click();
  await page.locator('.engine-timer-card').waitFor({timeout:20000});
  await page.waitForFunction(()=>/^14:[3-5][0-9]$/.test(document.querySelector('#engine-countdown')?.textContent||''),{},{timeout:20000});
  const beforeReload=Number((await page.locator('#engine-countdown').innerText()).split(':').reduce((a,v)=>a*60+Number(v),0));
  await page.reload();await page.waitForFunction(()=>/^\d{2}:\d{2}$/.test(document.querySelector('#engine-countdown')?.textContent||''));
  cabinTemperature=4;engineTemperature=19;
  await page.waitForFunction(()=>{const t=document.querySelector('.lg-stats')?.textContent||'';return t.includes('4 °C')&&t.includes('19 °C')},{},{timeout:35000});
  const afterReload=(await page.locator('#engine-countdown').innerText()).split(':').reduce((a,v)=>a*60+Number(v),0);assert.ok(afterReload>0&&afterReload<=beforeReload,'countdown survives reload');
  assert.equal(await page.locator('.engine-timer-card').evaluate(e=>{const r=e.getBoundingClientRect(),stats=document.querySelector('.lg-stats').getBoundingClientRect();return r.top<stats.top}),true);
  await page.locator('.lg-action[data-open="Телеметрия"]').click();
  await page.locator('.state-mileage').waitFor();
  assert.ok((await page.locator('.state-mileage').innerText()).includes('43 210 км'));
  assert.equal(await page.locator('.state-weather').count(),0);
  await page.locator('#mobile-nav [data-page="Обзор"]').click();
  await page.locator('.jetour-comfort-link').click();
  await page.waitForFunction(()=>document.querySelector('[data-comfort-action="toggle-seats"]')?.disabled===false);
  assert.equal(await page.locator('[data-comfort-action="toggle-glass"]').isDisabled(),true);
  await page.locator('[data-comfort-action="toggle-seats"]').click();
  assert.equal(await page.locator('.jc-cabin').evaluate(e=>e.classList.contains('seat-heat')),true);
  assert.equal(await page.locator('.jc-cabin .jc-heat').count(),2);
  assert.equal(climateWrites,0);
  assert.ok(await page.locator('.jc-controls').evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.jc-cabin').getBoundingClientRect().bottom));
  assert.equal(await page.locator('.jc-controls [data-comfort-action="toggle-steering"]').isEnabled(),true);
  await page.locator('[data-comfort-action="apply"]').click();
  await page.waitForFunction(()=>document.querySelector('.jc-climate-status')?.textContent.includes('подтверждены StarLine'));
  assert.equal(climateWrites,1);
  assert.equal(await page.locator('[data-comfort-action="apply"]').isDisabled(),true);
  assert.ok((await page.locator('[data-comfort-action="toggle-seats"] small').innerText()).includes('Оба передних'));
  assert.ok((await page.locator('.jc-temp-status').innerText()).includes('подтверждена StarLine'));
  await page.locator('#mobile-nav [data-page="Обзор"]').click();
  assert.ok((await page.locator('.lg-comfort-copy small').innerText()).includes('оба передних сиденья'));
  assert.ok((await page.locator('.lg-comfort-copy small').innerText()).includes('климат 22°'));
  await page.locator('.jetour-comfort-link').click();
  await page.locator('[data-comfort-action="theme-ios"]').click();
  assert.equal(await page.locator('.jc-glass').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.locator('.jc-cabin img').evaluate(i=>i.decode());
  await page.screenshot({path:path.join(root,'test-results',browserType.name()+'-climate-ios-mock.png')});
  await page.locator('#mobile-nav [data-page="События"]').click();
  await page.locator('.events-entry').first().waitFor();
  assert.deepEqual(await page.locator('.events-entry').evaluateAll(nodes=>nodes.map(e=>e.dataset.eventKind)),['critical','critical','alarm','warning','access','engine','security','info']);
  assert.equal(await page.locator('.events-summary .has-alarms strong').innerText(),'3');
  assert.equal(await page.locator('.events-summary .has-warnings strong').innerText(),'1');
  assert.equal(await page.locator('.events-entry-marker svg').count(),8);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.screenshot({path:path.join(root,'test-results',browserType.name()+'-events-ios.png')});
  await page.locator('#refresh-events').click();
  await page.locator('.events-entry').first().waitFor();
  console.log('PASS '+browserType.name()+': authenticated mock arm/disarm, climate and categorized event history; no real commands');
 }finally{await browser.close()}
}
async function check(browserType,deviceName){
 const browser=await browserType.launch({headless:true});
 try {
  const context=await browser.newContext({...devices[deviceName],serviceWorkers:'allow'});
  // WebKit with an active service worker does not reliably route a cross-origin
  // mocked fetch. Stub only the weather transport before page scripts run.
  await context.addInitScript(()=>{
    const realFetch=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      if(new URL(typeof input==='string'?input:input.url,location.href).hostname==='api.open-meteo.com'){
        if(sessionStorage.getItem('mock-weather-unavailable')==='1')return Promise.reject(new TypeError('weather unavailable'));
        return Promise.resolve(new Response(JSON.stringify({current:{temperature_2m:-16.5,weather_code:0}}),{status:200,headers:{'Content-Type':'application/json'}}));
      }
      return realFetch(input,init);
    };
  });
  const origin='http://127.0.0.1:'+server.address().port;
  await context.route('**/*',r=>{const url=new URL(r.request().url());if(url.origin===origin)return r.continue();if(url.hostname==='api.open-meteo.com')return r.fulfill({json:{current:{temperature_2m:-16.5,weather_code:0}},headers:{'Access-Control-Allow-Origin':origin}});return r.abort()});
  const page=await context.newPage(),errors=[];
  page.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text().slice(0,200))});
  page.on('pageerror',e=>errors.push(String(e)));
  const url=origin+'/starline-jetour/?source=homescreen';
  await page.goto(url);await page.locator('.static-vehicle').waitFor();
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  // A new worker may trigger a reload; start from a controlled document.
  await page.goto(url);await page.locator('.static-vehicle').waitFor();
  const stage=page.locator('.static-vehicle'),img=page.locator('.vehicle-render img');
  const attr=name=>stage.getAttribute('data-'+name);
  assert.equal(await attr('demo'),'true');
  await page.waitForFunction(()=>document.querySelector('.home-weather-value strong')?.textContent==='-16.5°');
  assert.ok((await page.locator('.home-event-description').innerText()).includes('Подключите StarLine'));
  assert.equal(await page.locator('#title').isVisible(),false);
  assert.equal(await page.locator('.top-live').isVisible(),true);
  assert.equal(await page.locator('.top').evaluate(e=>Math.round(e.getBoundingClientRect().height)),68);
  assert.equal(await page.locator('.home-weather-value').getAttribute('href'),'https://www.gismeteo.ru/weather-barnaul-4720/now/');
  async function checkDashboard(){
    
    const result=await page.evaluate(()=>{
      const rect=e=>e.getBoundingClientRect();
      const row=s=>[...document.querySelectorAll(s)].map(rect);
      const center=e=>{const r=rect(e);return r.left+r.width/2};
      const icons=[...document.querySelectorAll('.lg-action span svg,.lg-metric span svg')];
      const commands=row('.lg-action').map(r=>({top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height}));
      const visual=rect(document.querySelector('.vehicle-visual')), perimeter=rect(document.querySelector('.vehicle-perimeter'));
      const hittable=[...document.querySelectorAll('.lg-action')].every(e=>{const r=rect(e);return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))});
      return {commands,visual:{top:visual.top,bottom:visual.bottom},perimeter:{left:perimeter.left,right:perimeter.right},hittable,metrics:row('.lg-metric').map(r=>r.top),
        centerError:Math.abs(center(document.querySelector('.vehicle-render'))-center(document.querySelector('.jetour-drive-card'))),
        iconCount:icons.length,mono:icons.every(e=>getComputedStyle(e).stroke===getComputedStyle(e).color),
        badge:getComputedStyle(document.querySelector('.top .badge'),'::after').content,
        noOverflow:document.documentElement.scrollWidth<=innerWidth+1};
    });
    assert.equal(result.commands.length,4);
    const [lock,sensors,start,signal]=result.commands;
    assert.ok(start.bottom<=lock.top&&Math.abs(lock.top-sensors.top)<1&&Math.abs(signal.top-lock.top)<1);
    assert.ok(lock.right<=sensors.left&&sensors.right<=signal.left);
    assert.ok(result.commands.every(r=>r.top>=result.visual.top && r.bottom<=result.visual.bottom && r.width>=44 && r.height>=44),'commands inside vehicle area with usable touch targets');
    assert.ok(result.hittable,'all four command buttons receive pointer input');
    assert.equal(result.metrics.length,4);assert.ok(result.metrics.every(y=>Math.abs(y-result.metrics[0])<1));
    assert.ok(result.centerError<2,'top vehicle must be centered');
    assert.equal(result.iconCount,8);assert.ok(result.mono);
    assert.ok(['none','normal','""'].includes(result.badge),'decorative header fan removed');
    assert.ok(result.noOverflow);
    fs.mkdirSync(path.join(root,'test-results'),{recursive:true});
    const theme=await page.locator('body').getAttribute('data-jetour-theme');
    await page.screenshot({path:path.join(root,'test-results',browserType.name()+'-top-'+theme+'.png')});
  }
  assert.equal(await page.locator('body').getAttribute('data-jetour-theme'),'ice');
  await checkDashboard();
  assert.equal(await page.locator('[data-static-view]').count(),0);
  await page.locator('[data-preview]').selectOption('running',{force:true});
  assert.equal(await attr('engine'),'true');assert.ok((await img.getAttribute('src')).endsWith('front-quarter.png'));
  assert.ok(await page.locator('.vehicle-puff').count()>0);await page.locator('.vehicle-smoke').waitFor({state:'visible'});
  assert.equal(await page.locator('.sweep').count(),2);await page.waitForTimeout(1900);assert.equal(await page.locator('.sweep').count(),0);assert.ok(Number(await page.locator('.vehicle-lamp').first().evaluate(e=>getComputedStyle(e).opacity))>.5);
  for(const [mode,key,val] of [['armed','armed','true'],['weak','alarm','weak'],['strong','alarm','strong'],['off','engine','false']]){
    await page.locator('[data-preview]').selectOption(mode,{force:true});assert.equal(await attr(key),val);assert.equal(await attr('view'),'front-quarter');
  }
  
  assert.equal(await attr('view'),'front-quarter');
  await page.locator('[data-preview]').selectOption('running',{force:true});
  await page.locator('[data-preview]').selectOption('off',{force:true});
  assert.equal(await page.locator('.vehicle-smoke').isVisible(),false);
  assert.equal(await page.locator('.sweep').count(),0);
  assert.equal(await page.locator('.lens-shade').count(),0);
  assert.ok(await page.locator('.vehicle-lamp').evaluateAll(nodes=>nodes.every(el=>getComputedStyle(el).opacity==='0')));
  const demoLock=page.locator('.jetour-drive-card [data-command="Охрана"]');
  await demoLock.tap();
  try{await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.armed==='true',{},{timeout:5000})}catch(e){console.log('demo diagnostics',await page.evaluate(()=>({stage:{...document.querySelector('.static-vehicle').dataset},buttons:[...document.querySelectorAll('.jetour-drive-card button')].map(b=>({label:b.innerText,command:b.dataset.command,onclick:!!b.onclick})),width:innerWidth,viewport:document.documentElement.scrollWidth})),errors);fs.mkdirSync(path.join(root,'test-results'),{recursive:true});await page.screenshot({path:path.join(root,'test-results','demo-error.png')});throw e}
  await page.locator('.jetour-drive-card [data-command="Снять"]').click();
  await page.waitForFunction(()=>document.querySelector('.static-vehicle')?.dataset.armed==='false',{},{timeout:5000});
  await page.locator('[data-preview]').selectOption('zones',{force:true});assert.equal(await page.locator('.vehicle-zone').count(),3);
  await page.locator('[data-preview]').selectOption('off',{force:true});
  assert.equal(await page.locator('body').getAttribute('data-jetour-theme'),'ice');
  await page.locator('[data-comfort-action="temp-up"]').click();
  await page.locator('.jc-climate').waitFor();
  await page.locator('[data-comfort-action="toggle-temperature"]').click();
  await page.locator('.jc-temp [data-comfort-action="temp-up"]').click();
  assert.equal(await page.locator('.jc-temp-adjust strong').innerText(),'23°');
  await page.locator('[data-comfort-action="toggle-seats"]').click();
  assert.equal(await page.locator('.jc-cabin.seat-heat .jc-heat').count(),2);
  await page.locator('.jc-cabin img').evaluate(i=>i.decode());
  await page.locator('[data-comfort-action="theme-ios"]').click();
  assert.equal(await page.locator('.jc-glass').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  fs.mkdirSync(path.join(root,'test-results'),{recursive:true});
  await page.screenshot({path:path.join(root,'test-results',browserType.name()+'-climate-ios.png')});
  await page.locator('[data-comfort-action="apply"]').click();
  await page.locator('.jc-climate-header [data-back]').click();
  assert.ok((await page.locator('.lg-temp-mini').innerText()).includes('23'));
  
  await img.evaluate(i=>i.decode());
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  fs.mkdirSync(path.join(root,'test-results'),{recursive:true});await page.screenshot({path:path.join(root,'test-results',browserType.name()+'-mobile.png')});
  const entries=await page.evaluate(async()=>{const c=await caches.open('jetour-connect-shell-v65-status-recovery');return (await c.keys()).map(x=>x.url)});
  assert.equal(entries.filter(x=>x.includes('/assets/vehicle/')).length,10);
  // Chromium supports browser-context offline emulation. In headless WebKit the
  // same setting can abort a navigation before the active service worker runs.
  // Disconnect the local origin instead, so the SW must handle a real failed fetch.
  await page.evaluate(()=>sessionStorage.setItem('mock-weather-unavailable','1'));
  if(browserType.name()==='webkit')serverOffline=true;else await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});await stage.waitFor();
  await img.evaluate(i=>i.decode());assert.equal(await img.evaluate(i=>i.naturalWidth),768);
  assert.equal(await page.locator('.home-weather-value strong').innerText(),'—°');
  assert.deepEqual(errors,[]);
  console.log('PASS '+browserType.name()+': mobile layout, fixed studio view, five states, animation, offline PWA');
 }finally{serverOffline=false;await browser.close()}
}
server.listen(0,'127.0.0.1',async()=>{
 try {
   // WebKit covers iPhone UI/PWA. Chromium runs the isolated, mocked API regression only, using the iPhone profile.
   await check(webkit,'iPhone 13');await liveChecks(chromium,'iPhone 13');
 }
 catch(e){console.error(e);process.exitCode=1}
 finally{server.close()}
});

