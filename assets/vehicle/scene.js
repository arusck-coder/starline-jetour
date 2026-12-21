/* Presentation only. Never sends commands or changes real StarLine state. */
(() => {
  const options = {
    'front-quarter':'Спереди ¾', 'rear-quarter':'Сзади ¾', front:'Спереди', rear:'Сзади', side:'Сбоку', top:'Сверху'
  };
  const labels = {off:'Охрана снята · двигатель выключен',running:'Двигатель работает',armed:'Под охраной · двигатель выключен',weak:'Предупреждение · слабый удар',strong:'Тревога · сильный удар',zones:'Открыты двери, капот и багажник'};
  // All PNGs use the same 768 × 512 coordinate system.
  const shapes = {
    'front-quarter': {front:[[[65,252],[99,259],[89,264],[63,260]],[[308,266],[417,250],[406,263],[328,272]],[[60,288],[65,288],[65,339],[60,339]],[[372,305],[379,305],[379,352],[372,352]]]},
    'rear-quarter': {rear:[[[349,183],[403,181],[506,184],[490,205],[391,210],[378,215]],[[400,181],[716,176],[721,184],[404,189]],[[653,185],[716,183],[719,203],[670,204]]]},
    front: {front:[[[148,201],[252,229],[222,248],[154,242]],[[534,231],[639,202],[644,242],[571,250]],[[143,286],[149,286],[149,378],[144,380]],[[639,287],[645,287],[645,379],[639,378]]]},
    rear: {rear:[[[146,157],[613,157],[614,166],[145,167]],[[148,166],[273,166],[255,186],[147,188]],[[482,166],[611,166],[612,188],[503,186]]]},
    side:{front:[[[48,254],[112,246],[100,260],[48,264]],[[70,290],[75,288],[75,341],[70,342]]],rear:[[[685,213],[739,210],[741,218],[721,227],[715,234],[708,230],[719,218],[684,218]]]},
    top:{front:[[[300,415],[306,433],[324,450],[312,442]],[[468,415],[460,435],[443,450],[456,441]]],rear:[[[309,57],[342,44],[382,40],[382,43],[342,47]],[[385,40],[426,44],[456,57],[426,47],[385,43]]]}
  };
  const exhausts={'front-quarter':[[699,363],[703,368]],'rear-quarter':[[423,379],[454,379],[687,368],[710,366]],rear:[[180,383],[218,383],[539,383],[576,383]],side:[[741,334]]};
  const zoneBoxes=[[448,251,24,72],[296,251,24,72],[448,174,24,72],[296,174,24,72],[314,358,140,75],[315,48,138,52]];
  let selectedView='auto',preview='off',lastFrame=null,lastView=null,lastBits=null;
  function setShape(node,points){
    node.style.setProperty('--shape','polygon('+points.map(([x,y])=>`${x/768*100}% ${y/512*100}%`).join(',')+')');
  }
  let priorEngine=null,priorDemo=null;
  function render(){
    const stage=document.querySelector('.static-vehicle');if(!stage){
      const view=document.querySelector('[data-static-view]'),effect=document.querySelector('[data-preview]');
      if(view)view.value=selectedView;if(effect)effect.value=preview;
      return;
    }
    const demo=stage.dataset.demo==='true';
    const engine=demo?preview==='running':stage.dataset.liveEngine==='true';
    const armed=demo?['armed','weak','strong'].includes(preview):stage.dataset.liveArmed==='true';
    const alarm=demo?(preview==='weak'||preview==='strong'?preview:'none'):(stage.dataset.liveAlarm==='true'?'strong':'none');
    const bits=demo&&preview==='zones'?'100011':stage.dataset.zoneBits||'000000';
    // Auto is a discrete image selection, never a camera or rotation.
    const view=selectedView==='auto'?(bits.includes('1')&&(!demo||preview==='zones')||alarm!=='none'?'top':demo&&armed?'top':'front-quarter'):selectedView;
    stage.dataset.view=view;
    stage.dataset.engine=String(engine);stage.dataset.armed=String(armed);stage.dataset.alarm=alarm;
    const status=stage.querySelector('.lg-car-status');
    if(demo)status.textContent='Демо · '+labels[preview];
    else if(alarm==='strong')status.textContent=(stage.dataset.fresh==='true'?'Тревога StarLine':'Последние данные · тревога StarLine')+(engine?' · двигатель работает':'');
    stage.querySelector('[data-static-view]').value=selectedView;
    stage.querySelector('[data-preview]').value=preview;
    stage.querySelector('.vehicle-demo-control').hidden=!demo;
    stage.querySelector('.vehicle-demo-caption').hidden=!demo;
    const panel=stage.closest?.('.jetour-drive-card');
    if(panel){
      panel.dataset.view=view;
      if(demo){const zoneStatus=panel.parentElement?.querySelector('.jetour-zone-status');if(zoneStatus){zoneStatus.textContent=preview==='zones'?'Демо · открыты дверь, капот и багажник':'Демо · зоны закрыты';zoneStatus.classList.toggle('has-open-zone',preview==='zones')}}
      const lock=panel.querySelector('[data-command="Охрана"],[data-command="Снять"]'),start=panel.querySelector('[data-command="Запуск"],[data-command="Заглушить"]');
      if(demo&&lock){lock.dataset.command=armed?'Снять':'Охрана';lock.querySelector('b').textContent=armed?'Открыть':'Закрыть';lock.classList.toggle('is-active',armed)}
      if(demo){for(const button of panel.querySelectorAll('[data-command]')){button.onclick=e=>{e.preventDefault();e.stopPropagation();runDemoCommand(button.dataset.command)}}}
      if(start){start.classList.toggle('is-active',engine);if(demo){start.dataset.command=engine?'Заглушить':'Запуск';start.querySelector('b').textContent=engine?'Заглушить':'Запуск'}}
    }
    const frame=stage.querySelector('.vehicle-render');
    const img=stage.querySelector('.vehicle-render img');
    const changed=frame!==lastFrame||view!==lastView;
    if(changed){
      img.src='./assets/vehicle/'+view+'.png';img.alt='Чёрный Jetour X70 Plus · '+options[view];
      const effects=stage.querySelector('.vehicle-effects');effects.replaceChildren();
      for(const [kind,polygons] of Object.entries(shapes[view]||{}))for(const points of polygons){
        const lamp=document.createElement('span');lamp.className='vehicle-lamp';lamp.dataset.kind=kind;setShape(lamp,points);effects.append(lamp);
      }
      const smoke=stage.querySelector('.vehicle-smoke');smoke.replaceChildren();
      for(const [x,y] of exhausts[view]||[])for(let i=0;i<4;i++){
        const puff=document.createElement('span');puff.className='vehicle-puff';
        puff.style.setProperty('--x',x/768*100+'%');puff.style.setProperty('--y',y/512*100+'%');
        puff.style.setProperty('--delay',(-i*.59-x/768)+'s');puff.style.setProperty('--dx',(view==='rear-quarter'?26:8)+'px');smoke.append(puff);
      }
      lastFrame=frame;lastView=view;
    }
    const fresh=demo||stage.dataset.fresh==='true';
    if(panel&&demo)panel.querySelector('.drive-readout small').textContent=labels[preview];
    if(frame.querySelectorAll && (!engine||alarm!=='none'||changed)){
      frame.querySelectorAll('.sweep').forEach(el=>el.remove());
      frame.querySelectorAll('.vehicle-lamp').forEach(el=>el.getAnimations().filter(a=>a.id==='ignition').forEach(a=>a.cancel()));
    }
    if(fresh&&engine&&priorEngine===false&&priorDemo===demo&&alarm==='none'&&frame.querySelectorAll&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const lamps=[...frame.querySelectorAll('.vehicle-lamp')];
      lamps.forEach((lamp,i)=>{
        lamp.animate([{opacity:0},{opacity:0,offset:.66},{opacity:.94}],{duration:1650,id:'ignition'});
        if(i>1)return;
        const line=lamp.cloneNode(false);
        line.className='sweep';
        lamp.parentNode.append(line);
        const edge=i===0?'inset(0 0 0 100%)':'inset(0 100% 0 0)';
        line.animate([{clipPath:edge,opacity:1},{clipPath:'inset(0 0 0 0)',opacity:1,offset:.68},{clipPath:'inset(0 0 0 0)',opacity:0}],{duration:540,iterations:2}).onfinish=()=>line.remove();
      });
    }
    if(fresh){priorEngine=engine;priorDemo=demo}
    const visibleBits=view==='top'?bits:'000000';
    if(!changed&&visibleBits===lastBits)return;
    lastBits=visibleBits;
    const zones=stage.querySelector('.vehicle-zones');zones.replaceChildren();
    if(view==='top')zoneBoxes.forEach(([x,y,w,h],i)=>{
      if(bits[i]!=='1')return; const mark=document.createElement('span');mark.className='vehicle-zone';
      Object.assign(mark.style,{left:x/768*100+'%',top:y/512*100+'%',width:w/768*100+'%',height:h/512*100+'%'});zones.append(mark);
    });
  }
  try{document.body.dataset.jetourTheme=localStorage.getItem('jetour-theme')|| 'ice'}catch{}
  function runDemoCommand(command){
    const stage=document.querySelector('.static-vehicle');
    if(stage?.dataset.demo!=='true')return;
    if(['Запуск','Заглушить'].includes(command))preview=preview==='running'?'off':'running';
    else if(command==='Охрана')preview='armed';
    else if(command==='Снять')preview='off';
    else if(command==='Сигнал')preview='strong';
    else return;
    selectedView='auto';render();
  }
  document.addEventListener('click',e=>{
    const theme=e.target.closest?.('button[data-jetour-theme]');
    if(theme){const next=document.body.dataset.jetourTheme==='mint'?'ice':'mint';document.body.dataset.jetourTheme=next;try{localStorage.setItem('jetour-theme',next)}catch{};return}
  });
  document.addEventListener('change',e=>{
    if(e.target.matches('[data-static-view]')){selectedView=e.target.value;render()}
    if(e.target.matches('[data-preview]')){preview=e.target.value;render()}
  });
  const content=document.querySelector('#content');
  if(content)new MutationObserver(render).observe(content,{childList:true});
  render();
})();
