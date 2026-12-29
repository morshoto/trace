// Optional local QA driver. Pass an absolute playwright-core module path.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const { chromium } = await import(pathToFileURL(process.argv[2]))
const browser = await chromium.launch({channel:'chrome',headless:true})
try {
  const page = await browser.newPage()
  await page.route(/^https?:/,route=>route.abort())
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(new URL('./evaluate.html',import.meta.url).href)
  const output = page.locator('output')
  const run = async path=>{
    await page.selectOption('select',path)
    const previous=await output.getAttribute('data-run')
    await page.click('#evaluate')
    await page.waitForFunction(last=>document.querySelector('output').dataset.run!==last,previous,{timeout:10000})
    const result=await output.evaluate(el=>({...el.dataset}))
    assert.equal(result.path,path)
    assert.equal(result.sentinel,'0')
    assert.ok(Number(result.ms)>0)
    return Number(result.ms)
  }
  const timings={cold:[],warm:[],cache:[],weights:[],full:[]}
  for(let i=0;i<20;i++){
    for(const path of Object.keys(timings)) timings[path].push(await run(path))
  }
  for(const [path,times] of Object.entries(timings)){
    times.sort((a,b)=>a-b)
    console.log(path,{n:times.length,median:(times[9]+times[10])/2,p95:times[18]})
  }
  const last=await output.textContent()
  for(const mode of ['cancel','failure']){
    await page.selectOption('select',mode)
    await page.click('#evaluate')
    if(mode==='cancel')await page.click('#cancel')
    await page.waitForFunction(mode=>document.querySelector('#state').dataset.status===mode,mode)
    assert.equal(await output.textContent(),last)
  }
  assert.deepEqual(errors,[])
  console.log(browser.version(),'AC3 passed')
} finally {
  await browser.close()
}
