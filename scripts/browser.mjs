import {chromium} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import { cpus, release } from 'node:os'
import { createServer } from 'vite'

const server=await createServer({server:{port:5191,host:'127.0.0.1',hmr:false,watch:null},logLevel:'error'})
await server.listen()
const url=server.resolvedUrls.local[0]
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage','--use-angle=swiftshader']})
const errors=[], results=[],perf=[]
const out='qa/screenshots/'
await mkdir(out,{recursive:true})
const chosen=process.argv.slice(2)
const suite=(key)=>!chosen.length||chosen.includes(key)
async function open(width,height,dpr=1,mobile=false){
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,hasTouch:mobile,isMobile:mobile})
 page.on('pageerror',e=>{errors.push(String(e));console.error(e)})
 page.on('console',msg=>{if(msg.type()==='error'){errors.push(msg.text());console.error(msg.text())}})
 const t=Date.now()
 await page.goto(url)
 await page.waitForFunction(()=>window.lab!=null,null,{timeout:90000})
 const info=await page.evaluate(async()=>{await document.fonts.ready;const g=lab.e.renderer.getContext()
  return {ua:navigator.userAgent,gpu:g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),canvas:[lab.e.canvas.width,lab.e.canvas.height],draw:lab.e.renderer.info.render}})
 console.log('Ready',width,height,Date.now()-t,'ms',info.gpu)
 return {page,info}
}
async function shoot(page,filename){
 await page.screenshot({path:out+filename+'.png',timeout:100000})
 console.log('Capture',filename)
}
async function snapshots(){
 const {page}=await open(1440,900,1.5)
 await page.evaluate(()=>lab.suspend(true))
 const shots=[
 ['cutaway','cutaway'],['wireframe','wire'],['front','assembled','Front'],['rear','assembled','Rear'],['top','assembled','Top'],
 ['bottom','assembled','Bottom'],['left','assembled','Left'],['right','assembled','Right'],
 ['crank','crank'],['valvetrain','valves'],['single','single','Perspective',68],
 ['combustion-power','combustion','Perspective',45],['combustion-exhaust','combustion','Perspective',250],
 ['combustion-intake','combustion','Perspective',457],['combustion-compression','combustion','Perspective',621],
 ['combustion-spark','combustion','Perspective',713],
 ['exploded','exploded'],['transparent','transparent'],['desktop','assembled']]
 for(const [file,mode,view='Perspective',angle=0] of shots){
   if(chosen.length&&!suite('shots')&&!chosen.includes(file))continue
   await page.evaluate(({mode,view,angle})=>{
     lab.setMode(mode,true);lab.camera(view,0);lab.seek(angle);lab.draw(performance.now(),true)
   },{mode,view,angle})
   await shoot(page,file)
 }
 await page.close()
}
async function interactions(){
 const {page}=await open(1280,800)
 const get=expr=>page.evaluate(expr)
 const click=async id=>page.locator('#'+id).click()
 const check=async(label,expr)=>{const value=await get(expr);results.push({label,value}); console.log(label,value);assert.ok(value,label)}
 await check('WebGL2 assembly',()=>lab.e.model.parts.length>=1400&&lab.e.renderer.info.render.triangles>500000)
 await click('start')
 await page.waitForFunction(()=>lab.state.angle!==0)
 await page.waitForFunction(()=>lab.e.film.cacheValid)
 await shoot(page,'running')
 await click('play')
 await check('Paused and advanced',()=>!lab.transport.playing&&lab.state.angle!==0)
 await click('reverse')
 await check('Reverse set',()=>lab.transport.direction===-1)
 await page.locator('#setRPM').fill('6000');await page.keyboard.press('Enter')
 await check('Max RPM',()=>lab.transport.rpm===6000)
 await click('speed');await page.locator('[data-speed="0.001"]').click()
 await check('Slowest speed',()=>lab.transport.speed===.001)
 await click('start')
 await click('next')
 await check('Firing step to seven',()=>lab.transport.at()===60)
 await click('back')
 await check('Half-degree reverse',()=>lab.transport.at()===59.5)
 await click('forward');await click('previous')
 await check('Firing step to one',()=>lab.transport.at()===0)
 await page.locator('#scrub').press('End')
 await check('Timeline 720 endpoint',()=>lab.transport.at()===720)
 await page.locator('#scrub').press('Home')
 await click('teleButton')
 await check('Telemetry graph',()=>!!document.querySelector('#tele:not([hidden]) .tele-chart'))
 await page.locator('#tele .tele-graph-seek').click({position:{x:120,y:44}})
 await check('Graph seek',()=>lab.transport.at()>120&&lab.transport.at()<540)
 await page.waitForFunction(()=>!lab.e.rig.moving)
 await page.waitForTimeout(250)
 await shoot(page,'telemetry')
 await click('teleClose')
 await page.mouse.click(654,219)
 await check('Viewport part picking',()=>lab.e.selected?.name)
 await page.waitForFunction(()=>!lab.e.rig.moving)
 await page.waitForTimeout(250)
 await shoot(page,'inspection')
 await click('inspectorClose')
 await click('partsButton')
 await page.getByRole('searchbox').fill('Wrist pin 7')
 await check('Search hierarchy',()=>document.querySelector('#partsContent').innerText.includes('Wrist pin 7'))
 await page.locator('.tree-name').filter({hasText:'Wrist pin 7'}).first().click()
 await check('Inspection',()=>lab.e.selected?.name==='Wrist pin 7')
 await page.locator('#inspectorContent button').filter({hasText:/Isolate/}).first().click()
 await check('Isolate',()=>lab.e.isolated?.name==='Wrist pin 7')
 await click('exitIsolation')
 await page.locator('nav [data-mode=exploded]').click()
 await page.waitForFunction(()=>lab.e.explode===1)
 await page.locator('#split').press('Home')
 await check('Exploded pose reassembly',()=>lab.e.explode===0)
 await page.locator('nav [data-mode=cutaway]').click()
 await page.locator('[data-axis=Z]').click()
 await page.locator('#cut').press('ArrowRight')
 await check('Adjustable section',()=>document.getElementById('cut').value==='1')
 await click('flip');await click('reset')
 await check('Assembly reset',()=>lab.e.mode==='assembled'&&!lab.transport.playing&&lab.transport.at()===0)
 await click('camera');await page.locator('[data-view=Rear]').click()
 await check('Rear preset',()=>lab.e.rig.view==='Rear')
 await click('fit')
 await click('download')
 await check('Two model exports',()=>document.querySelectorAll('a[download$=glb]').length===2)
 await page.keyboard.press('Escape')
 await page.close()
 const {page:m}=await open(390,844,2,true)
 await shoot(m,'mobile')
 await m.locator('#modeMobile').tap()
 await m.locator('#moreMenu [data-mode=single]').tap()
 await m.locator('#cylNumber').selectOption('8')
 assert.equal(await m.evaluate(()=>lab.e.cylinder===8&&lab.e.mode==='single'),true)
 results.push({label:'Mobile tap and cylinder selection',value:true})
 await m.close()
}
async function benchmark(width,height,dpr,mobile){
 const {page,info}=await open(width,height,dpr,mobile)
 const live=await page.evaluate(async()=>{
  document.getElementById('start').click()
  const frame=()=>new Promise(requestAnimationFrame)
  for(let i=0;i<6;i++)await frame()
  const start=performance.now()
  const phase=lab.state.totalAngle
  let previous=phase,count=0
  for(let i=0;i<32;i++){
   await frame()
   if(lab.state.totalAngle>previous)count++
   previous=lab.state.totalAngle
  }
  const elapsedMs=performance.now()-start
  document.getElementById('play').click()
  return {elapsedMs,advancedFrames:count,renderedFps:count*1000/elapsedMs,source:'Browser animation callbacks with real controls and DOM updates, 700 RPM, 0.025×'}
 })
 console.log('Live',width,live)
 for(const mode of ['assembled','crank','single']){
  const times=await page.evaluate(async mode=>{
    lab.suspend(true);lab.setMode(mode,true)
    const e=lab.e,g=e.renderer.getContext()
    const times=[]
    for(let i=-3;i<18;i++){
      await new Promise(requestAnimationFrame)
      const t=performance.now()
      e.draw(lab.simulate(t*4.2,700),t,true)
      // Force completed work on this software driver for comparable samples.
      g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4))
      if(i>=0)times.push(performance.now()-t)
    }
    return {times,viewport:[e.width,e.height],buffer:[e.canvas.width,e.canvas.height],draw:e.renderer.info.render}
  },mode)
  const sorted=times.times.toSorted((a,b)=>a-b)
  const mean=sorted.reduce((s,t)=>s+t,0)/sorted.length
  const row={mode,width,height,dpr,mobileEmulation:mobile,liveAssembled:mode==='assembled'?live:undefined,...info,...times,meanMs:mean,medianMs:sorted[9],p95Ms:sorted[17],completedFramesPerSecond:1000/mean}
  perf.push(row)
  console.log('Bench',width,mode,row.completedFramesPerSecond)
 }
 await page.close()
}
try{
 if(suite('interact'))await interactions()
 if(suite('bench')){await benchmark(1280,800,1,false);await benchmark(390,844,2,true)}
 if(!chosen.length||chosen.some(k=>!['interact','bench'].includes(k)))await snapshots()
 assert.deepEqual(errors,[])
}finally{
 if(results.length)await writeFile('reports/browser.json',JSON.stringify({browser:browser.version(),results,errors},null,2)+'\n')
 if(perf.length)await writeFile('reports/performance.json',JSON.stringify({browser:browser.version(),cpu:cpus()[0].model,virtualCPUs:cpus().length,kernel:release(),method:'SwiftShader WebGL2 completed draws. 3 warmup and 18 measured frames with synchronous one-pixel readback. Excludes vsync wait and DOM updates.',records:perf},null,2)+'\n')
 await browser.close();await server.close()
}
