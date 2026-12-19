/* Presentation only. Never sends commands or changes real StarLine state. */
(() => {
  const options = {
    'front-quarter':'Спереди ¾', 'rear-quarter':'Сзади ¾', front:'Спереди', rear:'Сзади', side:'Сбоку', top:'Сверху'
  };
  const labels = {off:'Двигатель выключен',running:'Двигатель работает',armed:'Под охраной',weak:'Предупреждение · слабый удар',strong:'Тревога · сильный удар'};
  // All PNGs use the same 768 × 512 coordinate system.
  const shapes = {
    'front-quarter': {front:[[[75,238],[117,248],[99,260],[72,254]],[[325,253],[433,225],[449,236],[430,260],[352,269]],[[57,294],[63,292],[63,368],[58,373]],[[422,302],[428,296],[428,384],[421,386]]]},
    'rear-quarter': {rear:[[[349,183],[403,181],[506,184],[490,205],[391,210],[378,215]],[[400,181],[716,176],[721,184],[404,189]],[[653,185],[716,183],[719,203],[670,204]]]},
    front: {front:[[[148,201],[252,229],[222,248],[154,242]],[[534,231],[639,202],[644,242],[571,250]],[[143,286],[149,286],[149,378],[144,380]],[[639,287],[645,287],[645,379],[639,378]]]},
    rear: {rear:[[[146,157],[613,157],[614,166],[145,167]],[[148,166],[273,166],[255,186],[147,188]],[[482,166],[611,166],[612,188],[503,186]]]},
    side:{front:[[[48,254],[112,246],[100,260],[48,264]],[[70,290],[75,288],[75,341],[70,342]]],rear:[[[685,213],[739,210],[741,218],[721,227],[715,234],[708,230],[719,218],[684,218]]]},
    top:{front:[[[300,415],[306,433],[324,450],[312,442]],[[468,415],[460,435],[443,450],[456,441]]],rear:[[[309,57],[342,44],[382,40],[382,43],[342,47]],[[385,40],[426,44],[456,57],[426,47],[385,43]]]}
  };
  const exhausts={'rear-quarter':[[423,379],[454,379],[687,368],[710,366]],rear:[[180,383],[218,383],[539,383],[576,383]],side:[[741,334]]};
  const zoneBoxes=[[448,251,24,72],[296,251,24,72],[448,174,24,72],[296,174,24,72],[314,358,140,75],[315,48,138,52]];
  let selectedView='auto',preview='off',lastFrame=null,lastView=null,lastBits=null;
  function setShape(node,points){
    node.style.setProperty('--shape','polygon('+points.map(([x,y])=>`${x/768*100}% ${y/512*100}%`).join(',')+')');
  }
  function render(){
    const stage=document.querySelector('.static-vehicle');if(!stage)return;
    const demo=stage.dataset.demo==='true';
    const engine=demo?preview==='running':stage.dataset.liveEngine==='true';
    const armed=demo?preview==='armed':stage.dataset.liveArmed==='true';
    const alarm=demo?(preview==='weak'||preview==='strong'?preview:'none'):(stage.dataset.liveAlarm==='true'?'strong':'none');
    const bits=stage.dataset.zoneBits||'000000';
    // Auto is a discrete image selection, never a camera or rotation.
    const view=selectedView==='auto'?(bits.includes('1')&&!demo?'top':engine?'rear-quarter':'front-quarter'):selectedView;
    stage.dataset.engine=String(engine);stage.dataset.armed=String(armed);stage.dataset.alarm=alarm;
    const status=stage.querySelector('.lg-car-status');
    if(demo)status.textContent='Демо · '+labels[preview];
    else if(alarm==='strong')status.textContent=(stage.dataset.fresh==='true'?'Тревога StarLine':'Последние данные · тревога StarLine')+(engine?' · двигатель работает':'');
    stage.querySelector('[data-static-view]').value=selectedView;
    stage.querySelector('[data-preview]').value=preview;
    stage.querySelector('.vehicle-demo-control').hidden=!demo;
    stage.querySelector('.vehicle-demo-caption').hidden=!demo;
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
    const visibleBits=view==='top'&&!demo?bits:'000000';
    if(!changed&&visibleBits===lastBits)return;
    lastBits=visibleBits;
    const zones=stage.querySelector('.vehicle-zones');zones.replaceChildren();
    if(view==='top'&&!demo)zoneBoxes.forEach(([x,y,w,h],i)=>{
      if(bits[i]!=='1')return; const mark=document.createElement('span');mark.className='vehicle-zone';
      Object.assign(mark.style,{left:x/768*100+'%',top:y/512*100+'%',width:w/768*100+'%',height:h/512*100+'%'});zones.append(mark);
    });
  }
  document.addEventListener('change',e=>{
    if(e.target.matches('[data-static-view]')){selectedView=e.target.value;render()}
    if(e.target.matches('[data-preview]')){preview=e.target.value;render()}
  });
  const content=document.querySelector('#content');
  if(content)new MutationObserver(render).observe(content,{childList:true});
  render();
})();
