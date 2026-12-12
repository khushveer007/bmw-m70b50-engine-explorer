import './app.css'
import { Vector3 } from 'three'
import { Engine, modes, type Mode } from './engine'
import { Transport, simulate, type State } from './simulation'
import type { View } from './camera'
import type { Part } from './assembly'
import { layout, icon, icons } from './layout'
import { Telemetry } from './telemetry'
import { Tree } from './tree'

const el=(id:string)=>document.getElementById(id)!
const field=(id:string)=>el(id) as HTMLInputElement
const all=(selector:string)=>[...document.querySelectorAll<HTMLElement>(selector)]
const on=(id:string,fn:()=>void)=>el(id).addEventListener('click',fn)
const updateText=(id:string,value:string)=>{if(el(id).textContent!==value)el(id).textContent=value}
const setFill=(id:string)=>{
  const f=field(id)
  f.style.setProperty('--fill',100*(+f.value- +f.min)/(+f.max- +f.min)+'%')
}
const setOn=(node:HTMLElement,on:boolean)=>{
  node.classList.toggle('on',on)
  node.setAttribute('aria-pressed',String(on))
}
const toggle=<T>(set:Set<T>,id:T)=>set.has(id)?set.delete(id):set.add(id)
const pad=(n:number)=>String(n).padStart(2,'0')

function axes(engine:Engine){
  const q=engine.rig.camera.quaternion.clone().invert()
  const items=['X','Y','Z'].map((axis,i)=>{
    const d=new Vector3(+(i===0),+(i===1),+(i===2)).applyQuaternion(q)
    const color=['#e18470','#99bc91','#8daed3'][i]
    return {axis,x:d.x*32,y:-d.y*32,z:d.z,color}
  })
  const x=items[0]!,y=items[1]!,z=items[2]!
  const cube=Array.from({length:8},(_,i)=>{
    const dx=i&1?1:-1,dy=i&2?1:-1,dz=i&4?1:-1
    return [(x.x*dx+y.x*dy+z.x*dz)*.37,(x.y*dx+y.y*dy+z.y*dz)*.37]
  })
  const sides=[[1,3,7,5],[2,3,7,6],[4,5,7,6]]
  const faces=items.map(({z},i)=>sides[i].map(k=>cube[z>0?k:k^(1<<i)].join(',')).join(' '))
  const sorted=items.slice().sort((a,b)=>a.z-b.z)
  const part=(p:typeof x)=>`<path d="M0 0L${p.x} ${p.y}" stroke="${p.color}" stroke-width="1.35"/><text fill="${p.color}" text-anchor="middle" x="${p.x*1.3}" y="${p.y*1.3+4}">${p.axis}</text>`
  el('axes').innerHTML=sorted.filter(p=>p.z<-.01).map(part).join('')+
    faces.map((f,i)=>`<polygon points="${f}" stroke="#8c939a" stroke-width=".85" fill="${['#34383d','#5a6066','#42474b'][i]}"/>`).join('')+
    sorted.filter(p=>p.z>=-.01).map(part).join('')
}
function init(){
  const canvas=el('scene') as HTMLCanvasElement
  const e=new Engine(canvas),transport=new Transport()
  let powered=false,drawer='',popup='',popupAnchor='',flip=false,axis='X'
  let dirty=true,wasPlaying=false,dragging=false,endPoint=false
  const bars=all('.tach b'),lights=all('.lamp'),moves=all('[data-mode]')
  let state=simulate(0)
  function treeUpdate(){tree.update(e.selected,e.hidden,e.systems,e.isolated);e.refresh();contextUI()}
  function inspect(p?:Part){
    e.selected=p
    if(p?.cylinder&&!['single','combustion'].includes(e.mode))e.cylinder=p.cylinder
    if(p)openDrawer('inspector')
    else if(drawer==='inspector')openDrawer('')
    treeUpdate()
  }
  function showAll(){
    const focused=!!e.isolated
    e.isolated=undefined;e.selected=undefined;e.hidden.clear();e.systems.clear()
    if(focused)e.camera()
    treeUpdate()
  }
  const tree=new Tree(el('partsContent'),el('inspectorContent'),e.model,{
    select:inspect,
    focus:p=>{e.focus(p);if(innerWidth<760)openDrawer('')},
    isolate:p=>{
      if(e.isolated===p){showAll();openDrawer('parts');return}
      e.isolated=p;e.selected=undefined;e.hidden.clear();e.systems.clear()
      treeUpdate();openDrawer('');e.focus(p)
    },
    toggle:p=>{toggle(e.hidden,p.id);if(e.hidden.has(p.id)&&p===e.selected){e.selected=undefined;openDrawer('parts')}treeUpdate()},
    toggleSystem:s=>{toggle(e.systems,s);treeUpdate()},
    restore:showAll
  })
  e.onSelect=p=>{if(!popup)inspect(p)}
  function cylinder(n:number){
    e.cylinder=n
    if(e.mode==='single'||e.mode==='combustion'){e.camera();e.refresh()}
    dirty=true
  }
  const telemetry=new Telemetry(el('teleContent'),cylinder,seek)
  function openDrawer(which:string){
    if(drawer==='inspector'&&which!=='inspector'){e.selected=undefined;e.refresh()}
    drawer=which
    for(const id of ['parts','inspector','tele'])el(id).hidden=which!==id
    el('stage').classList.toggle('open',!!which)
    setOn(el('partsButton'),which==='parts'||which==='inspector')
    setOn(el('teleButton'),which==='tele')
    if(which==='parts'||which==='inspector')tree.update(e.selected,e.hidden,e.systems,e.isolated)
    if(which==='tele')telemetry.update(state,e.cylinder)
    const before=e.width
    e.resize()
    if(before!==e.width&&!e.isolated)e.camera(e.rig.view,300)
    dirty=true
  }
  for(const k of ['tele','parts','inspector'])on(k+'Close',()=>openDrawer(''))
  on('partsButton',()=>openDrawer(drawer==='parts'?'':'parts'))
  on('teleButton',()=>openDrawer(drawer==='tele'?'':'tele'))
  function closeMenu(){if(popup){el(popup).hidden=true;el(popupAnchor).setAttribute('aria-expanded','false')}popup=''}
  function openMenu(id:string,anchor:string){
    const dismiss=popup===id
    closeMenu()
    if(dismiss)return
    popup=id;popupAnchor=anchor
    const button=el(anchor),menu=el(id)
    button.setAttribute('aria-expanded','true')
    const b=button.getBoundingClientRect()
    menu.hidden=false
    const r=menu.getBoundingClientRect()
    let x=b.right-r.width,y=b.bottom+7
    if(['camera','settings'].includes(anchor)&&innerWidth>760){x=b.left-r.width-13;y=b.top-r.height*.5}
    if(y+r.height>innerHeight-12)y=b.top-r.height-6
    menu.style.left=Math.min(innerWidth-12-r.width,Math.max(12,x))+'px'
    menu.style.top=Math.max(12,Math.min(innerHeight-12-r.height,y))+'px'
  }
  for(const [button,menu] of Object.entries({more:'moreMenu',modeMobile:'moreMenu',speed:'speedMenu',download:'exportMenu',camera:'cameras',viewPreset:'cameras',compass:'cameras',settings:'options'})){
    on(button,()=>openMenu(menu,button))
  }
  window.addEventListener('pointerdown',ev=>{
    if(popup&&!(ev.target as Element).closest('.popup,#'+popupAnchor))closeMenu()
  },true)
  for(const a of all('.popup a'))a.addEventListener('click',closeMenu)
  function updateTransport(){
    const p=transport.playing
    setOn(el('start'),powered);setOn(el('play'),p)
    el('start').innerHTML=icon(icons.Power,17,2.25)+'<span>'+(powered?'Stop engine':'Start engine')+'</span>'
    const text=p?'Pause':'Play'
    el('play').setAttribute('aria-label',text);el('play').title=text;el('play').innerHTML=icon(p?icons.Pause:icons.Play,18)
    setOn(el('reverse'),transport.direction<0)
    el('app').classList.toggle('running',p&&transport.rpm>0)
    updateText('stateText',p&&transport.rpm>0?transport.direction>0?'Running':'Reversing':powered?'Paused':'Stopped')
    field('rpm').value=field('setRPM').value=String(transport.rpm)
    el('speed').innerHTML=transport.speed+'× '+icon(icons.ChevronDown,14)
    for(const b of all('[data-speed]'))setOn(b,Number(b.dataset.speed)===transport.speed)
    setFill('rpm');dirty=true
  }
  function play(){
    if(!powered)powered=true
    transport.change({playing:!transport.playing,rpm:transport.rpm||700})
    endPoint=false;updateTransport()
  }
  function stop(){
    powered=false;transport.change({playing:false});transport.seek(0);endPoint=false
    updateTransport()
  }
  function seek(angle:number){
    transport.change({playing:false});transport.seek(angle);endPoint=angle===720;updateTransport()
  }
  function step(value:number,event=false){
    if(event)transport.event(value)
    else transport.step(value)
    endPoint=false;updateTransport()
  }
  on('start',()=>powered?stop():play());on('play',play)
  on('reverse',()=>{transport.change({direction:-transport.direction});updateTransport()})
  for(const [key,val] of [['previous',-1],['next',1],['back',-.5],['forward',.5]] as const)on(key,()=>step(val,Math.abs(val)===1))
  for(const b of all('[data-speed]'))b.onclick=()=>{transport.change({speed:+b.dataset.speed!});updateTransport();closeMenu()}
  function setRPM(n:number){
    transport.change({rpm:Math.min(6000,Math.max(0,Math.round(n)))})
    updateTransport()
  }
  field('rpm').oninput=ev=>setRPM(+(ev.target as HTMLInputElement).value)
  field('setRPM').onchange=()=>setRPM(+field('setRPM').value)
  field('setRPM').onkeydown=ev=>{if(ev.key==='Enter')field('setRPM').blur()}
  const scrub=field('scrub')
  scrub.oninput=()=>seek(+scrub.value)
  for(const f of all('input[type="range"]')){
    f.addEventListener('pointerdown',()=>{dragging=true})
    f.addEventListener('input',()=>setFill(f.id))
  }
  window.addEventListener('pointerup',()=>{if(dragging){dragging=false;e.dirty=true}})
  window.addEventListener('pointercancel',()=>{dragging=false})
  function contextUI(){
    const iso=!!e.isolated, mode=e.mode
    const single=mode==='single'||mode==='combustion'
    el('context').hidden=!iso&&!single&&!['cutaway','exploded'].includes(mode)
    el('isolateCtrl').hidden=!iso;el('cutCtrl').hidden=iso||mode!=='cutaway'
    el('splitCtrl').hidden=iso||mode!=='exploded';el('cylCtrl').hidden=iso||!single
    el('gasNotice').hidden=mode!=='combustion'
    if(iso)updateText('isolatedItem',e.isolated!.name)
    dirty=true
  }
  on('exitIsolation',showAll)
  function setMode(mode:Mode,snap=false){
    closeMenu();openDrawer('')
    e.setMode(mode,snap)
    for(const b of moves)setOn(b,b.dataset.mode===mode)
    el('modeMobile').innerHTML=modes[mode]+icon(icons.ChevronDown,14)
    const basic=['assembled','exploded','cutaway'].includes(mode)
    el('more').innerHTML=(basic?'More views':modes[mode])+icon(icons.ChevronDown,14)
    setOn(el('more'),!basic)
    if(mode==='running'&&!transport.playing)play()
    if(mode==='exploded'){field('split').value='100';setFill('split')}
    treeUpdate();viewUI()
  }
  for(const b of moves)b.onclick=()=>setMode(b.dataset.mode as Mode)
  for(const b of lights)b.onclick=()=>{
    cylinder(+b.dataset.cylinder!)
    if(!['combustion','single'].includes(e.mode))openDrawer('tele')
  }
  field('cylNumber').onchange=()=>cylinder(+field('cylNumber').value)
  field('split').oninput=()=>{e.setDistance(+field('split').value/100);dirty=true}
  function section(){
    for(const b of all('[data-axis]'))setOn(b,b.dataset.axis===axis)
    const val=+field('cut').value
    document.querySelector('#cutCtrl output')!.textContent=val+' mm'
    e.plane(axis,val,flip);setOn(el('flip'),flip);setFill('cut')
  }
  for(const b of all('[data-axis]'))b.onclick=()=>{axis=b.dataset.axis!;field('cut').value=axis==='Y'?'125':'0';section()}
  field('cut').oninput=section
  on('flip',()=>{flip=!flip;section()})
  function viewUI(){
    el('viewPreset').innerHTML=e.rig.view+icon(icons.ChevronDown,13)
    for(const b of all('[data-view]'))setOn(b,b.dataset.view===e.rig.view)
  }
  function camera(view:View,ms?:number){closeMenu();e.camera(view,ms);viewUI()}
  for(const b of all('[data-view]'))b.onclick=()=>camera(b.dataset.view as View)
  on('in',()=>e.rig.zoom(.78));on('out',()=>e.rig.zoom(1.28));on('fit',()=>camera('Perspective'))
  function displayUI(){
    setOn(el('spin'),e.autoOrbit);setOn(el('cinema'),e.film.cinematic);setOn(el('grid'),e.gridVisible)
    e.dirty=true;setFill('exposure')
  }
  on('spin',()=>{e.autoOrbit=!e.autoOrbit;displayUI()})
  on('grid',()=>{e.gridVisible=!e.gridVisible;displayUI()})
  on('cinema',()=>{e.film.cinematic=!e.film.cinematic;displayUI()})
  field('exposure').oninput=()=>{e.film.exposure=+field('exposure').value;e.dirty=true}
  on('reset',()=>{
    stop();transport.change({direction:1,speed:.025,rpm:700});e.cylinder=1
    axis='X';flip=false;field('cut').value='0';section()
    e.film.cinematic=false;e.gridVisible=true;e.autoOrbit=false;e.film.exposure=.54;field('exposure').value='.54'
    updateTransport();setMode('assembled');displayUI()
  })
  const guide=el('guide') as HTMLDialogElement
  on('about',()=>{closeMenu();guide.showModal()})
  on('closeAbout',()=>guide.close())
  on('screenOption',()=>{closeMenu();el('fullscreen').click()})
  on('fullscreen',async()=>{
    try{
      if(document.body.classList.contains('theater')){document.body.classList.remove('theater');return}
      if(document.fullscreenElement)await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }catch{document.body.classList.add('theater')}finally{e.resize();e.camera(e.rig.view,0)}
  })
  document.onfullscreenchange=()=>{
    const full=document.fullscreenElement
    el('fullscreen').innerHTML=icon(full?icons.Minimize:icons.Maximize)
    el('fullscreen').title=full?'Exit fullscreen':'Enter fullscreen'
  }
  function savePNG(){
    closeMenu()
    const quality=e.quality
    e.quality=Math.max(1,2304/(e.width*devicePixelRatio))
    e.draw(state,performance.now(),false,true)
    const link=document.createElement('a')
    link.download='BMW-M70B50-'+e.mode+'.png';link.href=canvas.toDataURL('image/png');link.click()
    e.quality=quality;e.dirty=true
  }
  on('savePNG',savePNG)
  window.addEventListener('keydown',ev=>{
    if(guide.open||ev.ctrlKey||ev.metaKey||ev.altKey)return
    if(ev.key==='Escape'){if(document.body.classList.contains('theater'))el('fullscreen').click();else if(popup)closeMenu();else if(drawer)openDrawer('');else if(e.isolated)showAll();else inspect();return}
    if((ev.target as Element)?.matches('input,select,textarea'))return
    if(ev.code==='Space')play()
    else if(ev.key==='ArrowLeft'||ev.key==='ArrowRight')step((ev.key==='ArrowRight'?1:-1)*(ev.shiftKey?1:.5),ev.shiftKey)
    else if(ev.key==='Home')camera('Perspective')
    else if(ev.key.toLowerCase()==='r')el('reverse').click()
    else return
    ev.preventDefault()
  })
  window.addEventListener('resize',()=>{closeMenu();e.resize();e.camera(e.rig.view,0)})
  function readouts(s:State){
    const a=endPoint?720:s.angle
    const rpm=powered?transport.rpm:0
    updateText('liveRPM',String(rpm))
    bars.forEach((bar,i)=>bar.classList.toggle('active',i<Math.round(rpm/6000*bars.length)))
    updateText('crank',a.toFixed(1)+'°');updateText('cam',(a/2).toFixed(1)+'°')
    updateText('firing',pad(s.firing))
    lights.forEach((b,i)=>{
      b.classList.toggle('fire',s.firing===i+1)
      b.classList.toggle('chosen',(drawer==='tele'||['combustion','single'].includes(e.mode))&&e.cylinder===i+1)
      b.title='Cylinder '+(i+1)+' · '+s.cylinders[i].stroke
    })
    scrub.value=String(a)
    scrub.parentElement!.style.setProperty('--position',a/7.2+'%')
    if(drawer==='tele')telemetry.update(s,e.cylinder)
    if(!el('cylCtrl').hidden){
      field('cylNumber').value=String(e.cylinder)
      updateText('strokeLabel',s.cylinders[e.cylinder-1].stroke)
    }
    if(e.mode==='exploded'){
      const val=Math.round(100*e.explode)
      field('split').value=String(val);setFill('split')
      document.querySelector('#splitCtrl output')!.textContent=val+'%'
    }
  }
  e.onDraw=()=>axes(e)
  function draw(t=performance.now(),force=false){
    const running=transport.playing&&transport.rpm>0
    if(running||wasPlaying||dirty||e.dirty||e.moving||force){
      state=simulate(transport.at(t),powered?transport.rpm:0)
      e.draw(state,t,running||dragging,force)
      readouts(state);dirty=false;wasPlaying=running
    }
  }
  section();displayUI();viewUI();updateTransport();setMode('assembled',true)
  let suspended=false,frames=0
  function frame(){
    if(!suspended)draw()
    frames=requestAnimationFrame(frame)
  }
  frame()
  el('busy').hidden=true
  if(import.meta.env.DEV){
    Object.assign(window,{lab:{e,transport,setMode,camera,seek,draw,section,cylinder,openDrawer,simulate,
      suspend:(on:boolean)=>{suspended=on},get state(){return state}}})
  }
  if(import.meta.hot)import.meta.hot.dispose(()=>{cancelAnimationFrame(frames);e.dispose()})
}
el('app').innerHTML=layout()
requestAnimationFrame(()=>requestAnimationFrame(()=>{
  try{init()}catch(err){
    el('busy').textContent='Unable to initialize the 3D view. Enable WebGL 2 and reload.'
    console.error(err)
  }
}))
