import {chromium} from 'playwright'
import {preview} from 'vite'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const app=await preview({preview:{host:'127.0.0.1',port:4187}})
const b=await chromium.launch({args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
const results=[]
try{
  for(const [title,url] of [['portable',pathToFileURL(resolve('M70B50.html')).href],['production',app.resolvedUrls.local[0]]]){
    const p=await b.newPage({viewport:{width:1366,height:768}})
    const errors=[]
    p.on('pageerror',e=>errors.push(String(e)))
    p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
    await p.goto(url)
    await p.waitForSelector('#busy[hidden]',{state:'attached',timeout:45000})
    const snapshot=await p.evaluate(()=>{
      const c=document.querySelector('canvas')
      const g=c.getContext('webgl2')
      const buf=new Uint8Array(4)
      g.readPixels(c.width/2,c.height/2,1,1,g.RGBA,g.UNSIGNED_BYTE,buf)
      return {resolution:[c.width,c.height],pixel:[...buf],width:document.documentElement.scrollWidth}
    })
    assert.ok(snapshot.pixel[3]&&snapshot.pixel[0])
    await p.locator('#start').click()
    await p.waitForFunction(()=>document.getElementById('liveRPM').textContent==='700')
    await p.locator('#play').click()
    await p.locator('#download').click()
    const downloads=await p.evaluate(()=>[...document.querySelectorAll('a[download]')].map(a=>a.getAttribute('href')))
    assert.equal(downloads.length,2)
    const downloadPromise=p.waitForEvent('download')
    await p.locator('a[download]').first().click()
    const dl=await downloadPromise
    assert.equal(await dl.failure(),null)
    assert.deepEqual(errors,[])
    const result={title,...snapshot,downloads,downloaded:dl.suggestedFilename(),errors}
    results.push(result)
    console.log(result)
    await p.close()
  }
  await writeFile('reports/delivery.json',JSON.stringify(results,null,2)+'\n')
}finally{
 await b.close()
 app.httpServer.close()
}
