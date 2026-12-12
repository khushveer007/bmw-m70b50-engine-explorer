import {
  Box, Layers3, Layers2, Blend, UnfoldHorizontal, Boxes, ChevronDown, ChevronUp,
  Plus, Minus, Focus, RotateCcw, Video, Move3d, CircleHelp, CircleGauge, TableProperties,
  SlidersHorizontal, Maximize, Minimize, Download, Activity, ArrowUpRight, Settings2, Flame,
  Power, Play, Pause, SkipBack, SkipForward, StepBack, StepForward, Rewind, X,
  ScanLine, Orbit, Mouse, Hand, Grid2x2, Camera, ArrowLeftRight, CircleDot, Cuboid, Axis3d,
  Check, ArrowLeft, Info, Component, Cylinder, Cog, Gauge, Move, BoxSelect,
  createElement, type IconNode,
} from 'lucide'
import { modes,type Mode } from './engine'
import { views } from './camera'
import { D } from './spec'
export const icon=(symbol:IconNode,size=18,stroke=1.65)=>createElement(symbol,{width:String(size),height:String(size),'stroke-width':String(stroke),'aria-hidden':'true'}).outerHTML
export const icons={Box,ChevronDown,Power,Play,Pause,X,Maximize,Minimize,Check,ArrowLeft,Camera,ArrowLeftRight,Activity}
export const modeIcons:Record<Mode,IconNode>={assembled:Box,cutaway:ScanLine,exploded:Layers3,transparent:Blend,running:Gauge,crank:Cog,valves:Component,single:Cylinder,combustion:Flame,wire:Boxes}
const line=(label:string,svg:IconNode,attr:string,cls='')=>`<button class="${cls}" ${attr}>${icon(svg)}${label}</button>`
const tool=(svg:IconNode,label:string,id:string,size=18)=>`<button type="button" class="tool" id="${id}" title="${label}" aria-label="${label}">${icon(svg,size)}</button>`
const list=(n:number,fn:(index:number)=>string)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const modeItem=(id:Mode)=>line(modes[id],modeIcons[id],`data-mode="${id}"`)
const panel=(id:string,title:string,svg:IconNode)=>`<section class="drawer" id="${id}" hidden><div class="d-head">${icon(svg,17)}${title}${tool(X,'Close',id+'Close',17)}</div><div class="d-content" id="${id}Content"></div></section>`

export function layout(){
  return `
  <header>
    <div class="identity"><img src="./roundel.svg" width="39" height="39" alt="BMW">
      <div><h1>BMW M70B50</h1><div class="carline">E32 750i <i></i> 5.0 L V12</div></div>
    </div>
    <nav aria-label="View modes">${modeItem('assembled')}${modeItem('cutaway')}${modeItem('exploded')}
      <button id="more" aria-haspopup="true">More views ${icon(ChevronDown,15)}</button>
    </nav>
    <button id="modeMobile">Assembled${icon(ChevronDown,15)}</button>
    <div id="headtools">
      ${line('<span>Parts</span>',Layers2,'id="partsButton" title="Parts explorer" aria-label="Parts explorer"','parts-btn')}
      <b class="sep"></b>
      ${tool(Download,'Export engine','download')}${tool(Maximize,'Enter fullscreen','fullscreen',19)}
    </div>
  </header>
  <main id="stage">
    <canvas id="scene" data-engine aria-label="Interactive BMW M70B50 engine. Drag to orbit, right drag to pan, scroll to zoom."></canvas>
    <div id="busy" role="status"><i></i>Building assembly</div>
    <aside id="hud">
      <div class="readout"><div class="state"><i></i><span id="stateText">Stopped</span></div>
        <div class="count"><span id="liveRPM">0</span><small>RPM</small></div>
        <div class="tach" aria-hidden="true">${list(42,i=>`<b style="height:${i%7===0||i===41?16:11}px"></b>`)}</div>
        <div class="scale"><span>0</span><span>3 000</span><span>6 000</span></div>
      </div>
      <dl><div><dt>Crank angle</dt><dd id="crank">0.0°</dd></div><div><dt>Cam angle</dt><dd id="cam">0.0°</dd></div><div><dt>Firing cylinder</dt><dd id="firing">01</dd></div></dl>
      <button id="teleButton" aria-label="Live telemetry">${icon(Activity,16)}<span>Telemetry</span>${icon(ArrowUpRight,14)}</button>
    </aside>
    <div id="banks">
      <div class="eyebrow">Cylinder banks</div>
      <div id="lights">${list(12,i=>`<button class="lamp" data-cylinder="${i+1}" title="Inspect cylinder ${i+1}" aria-label="Inspect cylinder ${i+1}">${i+1}</button>`)}</div>
    </div>
    <div id="orientation">
      <button id="compass" title="Camera presets" aria-label="Camera presets"><svg viewBox="-50 -50 100 100" width="100" height="100" id="axes"></svg></button>
      <button id="viewPreset">Perspective${icon(ChevronDown,13)}</button>
    </div>
    <div id="tools">
      ${tool(Plus,'Zoom in','in',19)}${tool(Minus,'Zoom out','out',19)}<i></i>${tool(Focus,'Reset camera','fit',19)}
      ${tool(Camera,'Camera presets','camera',18)}<i></i>${tool(SlidersHorizontal,'Display settings','settings',18)}
    </div>
    <div class="hints">${icon(Orbit,15)}Orbit <i></i>${icon(Hand,14)}Pan <i></i>${icon(Mouse,14)}Zoom</div>
    <div id="context" hidden>
      <div id="splitCtrl" hidden><b>Separation</b><input aria-label="Explosion distance" type="range" min="0" max="100" id="split" value="100"><output>100%</output></div>
      <div id="cutCtrl" hidden><b>Section</b>${['X','Y','Z'].map(x=>`<button data-axis="${x}">${x}</button>`).join('')}<input aria-label="Section position" type="range" min="-500" max="500" id="cut" value="0"><output>0 mm</output>${tool(ArrowLeftRight,'Flip section','flip',15)}</div>
      <div id="cylCtrl" hidden><b>Cylinder</b><select id="cylNumber" aria-label="Inspection cylinder">${list(12,i=>`<option>${i+1}</option>`)}</select><span id="strokeLabel"></span><span id="gasNotice">Illustrative gas · 8° BTDC</span></div>
      <div id="isolateCtrl" hidden><b>Isolated</b><span id="isolatedItem"></span><button id="exitIsolation">Show all</button></div>
    </div>
    ${panel('parts','Parts explorer',Layers2)}${panel('inspector','Component',Box)}${panel('tele','Live telemetry',Activity)}
  </main>
  <footer>
    <div class="controls">
      <div class="engine-ctrl">
        <button id="start">${icon(Power,17,2.35)}<span>Start engine</span></button>
        <div class="rpm-ctrl">
          <input id="rpm" aria-label="Engine RPM" type="range" min="0" max="6000" step="1" value="700">
          <label><input type="number" min="0" max="6000" id="setRPM" aria-label="Set RPM" value="700" inputmode="numeric"><span>RPM</span></label>
        </div>
      </div>
      <div class="playback">
        ${tool(SkipBack,'Previous firing event','previous',19)}${tool(StepBack,'Step back 0.5°','back',18)}
        ${tool(Play,'Play','play',18)}${tool(StepForward,'Step forward 0.5°','forward',18)}${tool(SkipForward,'Next firing event','next',19)}
      </div>
      <div class="play-options">
        <button id="reverse" title="Reverse playback" aria-label="Reverse playback">${icon(Rewind,16)}<span>Reverse</span></button>
        <button id="speed" title="Playback speed" aria-label="Playback speed">0.025× ${icon(ChevronDown,14)}</button>
        <b class="sep"></b>${tool(RotateCcw,'Reset assembly','reset',18)}
      </div>
    </div>
    <div class="timeline">
      <div class="timeline-inner">
        <div class="graduations">${list(145,i=>`<i class="${i%12===0?'major':i%3===0?'mid':''}">${i%12===0?'<span>'+i*5+'°</span>':''}</i>`)}</div>
        <div id="timelineBar"></div><div id="playhead"></div>
        <input id="scrub" aria-label="Crankshaft angle in degrees" type="range" min="0" max="720" value="0" step=".1">
      </div>
    </div>
  </footer>
  <div class="popup" id="moreMenu" hidden>${(Object.keys(modes) as Mode[]).map(modeItem).join('')}</div>
  <div class="popup" id="exportMenu" hidden>
    <div class="eyebrow">Export model</div>
    <a href="./models/assembled.glb" download="BMW-M70B50-assembled.glb">${icon(Box,16)}Assembled<span>GLB</span></a>
    <a href="./models/exploded.glb" download="BMW-M70B50-exploded.glb">${icon(Layers3,16)}Exploded<span>GLB</span></a>
    ${line('Save render',Camera,'id="savePNG"')}<small>GLB files use cylinder 1 at firing TDC.</small>
  </div>
  <div class="popup" id="speedMenu" hidden><div class="eyebrow">Playback speed</div>${[1,.5,.25,.1,.05,.025,.01,.005,.001].map(x=>`<button data-speed="${x}">${x}×<span>${x===1?'Real time':x===.001?'Slowest':''}</span></button>`).join('')}</div>
  <div class="popup" id="cameras" hidden><div class="eyebrow">Camera presets</div>${Object.keys(views).map(view=>`<button data-view="${view}">${view}${icon(Check,14)}</button>`).join('')}</div>
  <div class="popup" id="options" hidden>
    <div class="eyebrow">Display</div>
    ${line('Ground grid',Grid2x2,'id="grid"')}${line('Turntable',Orbit,'id="spin"')}${line('Cinematic focus',Video,'id="cinema"')}
    ${line('Fullscreen',Maximize,'id="screenOption"')}
    <label class="exposure">Exposure <input aria-label="Exposure" id="exposure" type="range" min=".2" max="1.2" step=".01" value=".54"></label>
    ${line('Controls & model data',Info,'id="about"')}
  </div>
  <dialog id="guide"><div class="d-head">${icon(Info,18)}Model notes${tool(X,'Close notes','closeAbout')}</div>
    <article><h2>BMW M70B50</h2><p>Early E32 750i · 60° V12 · 4,988 cm³<br>84 mm bore · 75 mm stroke · 135 mm rods</p>
    <p>Each 720° cycle starts at cylinder 1 firing TDC. The amber indicator tracks the latest firing event. Gas flow and the 8° advance are illustrative. The actual ECU map is unknown.</p>
    <p>BMW workshop and training dimensions constrain the model. Castings, fixings and drive paths use estimated geometry. Click a part for its evidence and function.</p>
    <div class="eyebrow">Navigation</div><p>Drag to orbit, right-drag to pan and scroll to zoom. On touch screens, drag with one finger or pinch and pan with two.</p>
    <p><kbd>Space</kbd> Play or pause &nbsp; <kbd>R</kbd> Reverse<br><kbd>←</kbd> <kbd>→</kbd> Step 0.5° &nbsp; <kbd>Shift</kbd> Jump by firing event<br><kbd>Home</kbd> Reset camera &nbsp; <kbd>Esc</kbd> Dismiss</p>
    <a href="https://www.meeknet.co.uk/E38/Pdf/M70traininginfo.pdf" target="_blank" rel="noopener">BMW M70 training manual ${icon(ArrowUpRight,14)}</a>
    </article>
  </dialog>`
}
