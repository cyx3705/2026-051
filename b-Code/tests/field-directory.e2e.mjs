// NOMOS-MAP-DIRECTORY-001. Run against a temporary host and a clean browser profile.
import {chromium} from 'playwright'
import {ensureHostHandle} from '../../../2026-052-NomosCore/b-code-图引擎/dist/host-client.js'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const root=resolve(import.meta.dirname,'../../../2026-052-NomosCore')
const runtimeDir=await mkdtemp(resolve(tmpdir(),'nomos-catalog-'))
let host,browser
try{
 host=await ensureHostHandle('http://127.0.0.1:0',{root,runtimeDir})
 browser=await chromium.launch({channel:'chromium',args:['--enable-webgl','--disable-software-rasterizer','--force_high_performance_gpu']})
 const page=await browser.newPage({viewport:{width:1280,height:850}})
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200),m.location().url)})
 page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url().slice(0,200))})
 page.setDefaultTimeout(30000)
 const dock=page.locator('.map-dock')
 const tab=name=>dock.getByRole('tab',{name})
 const tile=name=>dock.getByRole('button',{name,exact:true})
 const subscribe=name=>dock.getByRole('checkbox',{name:'订阅'+name,exact:true})
 const layers=()=>page.evaluate(()=>window.nomosMap.getView().layers)
 const capture=async name=>{
  if(process.env.NOMOS_DIRECTORY_PREVIEW)await dock.screenshot({path:resolve(process.env.NOMOS_DIRECTORY_PREVIEW,name+'.png')})
 }
 await page.goto(host.url+'/',{waitUntil:'domcontentloaded'})
 await tab('我的图层').waitFor()
 await page.waitForFunction(()=>!!window.nomosMap&&!document.getElementById('mapStartup')?.open)
 assert.deepEqual(await dock.getByRole('tab').allTextContents(),['我的图层','场目录','球体与视图'])
 const choices=dock.locator('.layer-icon-matrix button.choice')
 assert.equal(await choices.count(),13)
 const before=await layers()
 await capture('sub-home')
 await tab('场目录').click()
 await subscribe('战线阻力场').waitFor({state:'attached'})
 await capture('sub-directory')
 const visibleGroup=()=>dock.getByText('组合场 · 3',{exact:true}).evaluate(el=>{
  const r=el.getBoundingClientRect(),list=el.closest('.field-directory').getBoundingClientRect()
  return r.top>=list.top&&r.bottom<=list.bottom
 })
 assert.ok(await visibleGroup())
 await page.setViewportSize({width:860,height:600})
 assert.ok(await visibleGroup())
 await capture('sub-compact')
 await page.setViewportSize({width:1280,height:850})
 assert.equal(await dock.getByRole('table',{name:'源数据场'}).getByRole('checkbox').count(),11)
 const raw=dock.getByRole('table',{name:'源数据场'})
 const combined=dock.getByRole('table',{name:'组合场'})
 assert.equal(await raw.getByText('人口场 · 格内人数').count(),1)
 assert.equal(await raw.getByText('人口密度场').count(),0)
 assert.equal(await combined.getByRole('checkbox').count(),3)
 assert.equal(await raw.getByText('政权场',{exact:true}).count(),0)
 assert.equal(await combined.getByRole('checkbox',{name:'订阅政权场',exact:true}).count(),1)
 assert.ok(await subscribe('人口密度场').isChecked())
 for(const label of ['城市场','事件场'])assert.match(await raw.getByText(label).getAttribute('title'),/点位 · 格内计数/)
 await subscribe('高度场').uncheck()
 const search=dock.getByRole('searchbox')
 await search.fill('战线')
 assert.equal(await dock.getByRole('checkbox').count(),1)
 await subscribe('战线阻力场').check()
 await combined.getByRole('row').filter({hasText:'战线阻力场'}).getByText('依赖场').click()
 await capture('sub-filter')
 assert.deepEqual(await layers(),before)
 assert.equal(await page.evaluate(()=>!!window.nomosMap.renderer.gpu.resistanceAtlas),false)
 await tab('我的图层').click()
 assert.equal(await tile('高度场').count(),0)
 assert.equal(await tile('战线阻力场').getAttribute('aria-pressed'),'false')
 await tile('排序').click()
 await tile('前移战线阻力场').click()
 await tile('完成').click()
 const order=()=>choices.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')))
 const expected=await order()
 assert.equal(expected.at(-2),'战线阻力场')
 await capture('sub-mixed')
 await tile('战线阻力场').click()
 await page.waitForFunction(()=>window.nomosMap.renderer.state.resistanceOverlay===true)
 await page.waitForFunction(()=>!!window.nomosMap.renderer.gpu.resistanceAtlas)
 await page.waitForFunction(()=>{
  const gpu=window.nomosMap.renderer.gpu
  return gpu.gl.getUniform(gpu.program,gpu.uniforms.outputLayer)===8
 })
 assert.deepEqual(await layers(),{...before,resistance:true})
 await tile('战线阻力场').click()
 await page.waitForFunction(()=>window.nomosMap.renderer.state.resistanceOverlay===false)
 await page.waitForFunction(()=>{
  const gpu=window.nomosMap.renderer.gpu
  return gpu.gl.getUniform(gpu.program,gpu.uniforms.outputLayer)===0
 })
 await page.reload({waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>!!window.nomosMap&&!document.getElementById('mapStartup')?.open)
 await tile('战线阻力场').waitFor()
 assert.deepEqual(await order(),expected)
 await tab('我的图层').press('ArrowRight')
 await search.fill('不存在的场')
 await dock.getByText('没有匹配的场').waitFor()
 await search.fill('')
 for(const box of await dock.getByRole('checkbox').all())if(await box.isChecked())await box.uncheck()
 await tab('我的图层').click()
 await tile('暂无订阅场 · 前往场目录').click()
 await subscribe('高度场').check()
 await tab('球体与视图').click()
 await dock.getByText('空间投影',{exact:true}).waitFor()
 await tab('我的图层').click()
 assert.deepEqual(await order(),['高度场'])
 // An old layer-name subscription must stay pinned to the density display.
 await page.evaluate(()=>localStorage.setItem('nomos.map.subscriptions.v1',JSON.stringify(['population','water'])))
 await page.reload({waitUntil:'domcontentloaded'})
 await tile('人口密度场').waitFor()
 assert.deepEqual(await order(),['人口密度场','内水场'])
 assert.deepEqual(errors,[])
 console.log('PASS registry groups, source and density distinction, point counts, subscriptions, order, WebGL resistance, reload, empty state and legacy subscriptions')
}finally{
 await browser?.close()
 await host?.close()
 await rm(runtimeDir,{recursive:true,force:true,maxRetries:5})
}
