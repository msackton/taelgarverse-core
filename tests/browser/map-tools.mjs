import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {inlineMapSizeClass} from '../../src/map-block.mjs';
const root=process.cwd(),outputs=path.join(root,'outputs');await fs.mkdir(outputs,{recursive:true});
const bundle=await build({entryPoints:['tests/fixtures/map-tools-browser.mjs'],outfile:'fixture.js',bundle:true,format:'iife',platform:'browser',target:'es2022',write:false,loader:{'.png':'dataurl','.svg':'dataurl','.woff2':'dataurl'},logLevel:'silent'});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
const real=process.env.MAP_PREVIEW_IMAGE,art=real?await fs.readFile(real):Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#b7d8df"/><path d="M0 0H950L800 200 1100 380 900 700 500 600 200 1000H0Z" fill="#d9d8b9" stroke="#72876b" stroke-width="8"/><text x="500" y="350" font-family="serif" font-size="55" fill="#526750">The Green Sea</text></svg>');
const [height,width]=real?[4070,6268]:[1000,1600];
const config={version:2,image:'/map-image',bounds:[[0,0],[height,width]],crop:{x:0,y:0,width,height},sourceOffset:[0,0],defaultZoom:-5,height:'620px',width:'100%',minZoom:-5,maxZoom:4,fitBounds:true,measurement:{xScale:.6,yScale:.6,unit:'miles'}};
const figure=(id,layout={height:config.height,width:config.width},crop=config.crop)=>`<figure id="${id}" class="leaflet-map${inlineMapSizeClass(layout)}" data-map-title="Green Sea" data-map='${JSON.stringify({...config,crop})}'><div class="map-canvas" tabindex="0" role="region" aria-label="Map canvas" style="--map-height:${layout.height??config.height};--map-width:${layout.width??config.width}"></div><figcaption><span class="map-status" role="status"></span><a href="/map-image" target="_blank" rel="noopener">Open full source image</a></figcaption></figure>`;
const portrait={x:width*.2,y:height*.05,width:height*.6,height:height*.9};
// Match the World of Taelgar crop's proportions in the smaller test image.
const worldCrop={x:width*.025,y:height*.025,width:height*.95*253/172,height:height*.95};
const server=createServer((request,response)=>{if(request.url==='/fixture.js'){response.setHeader('Content-Type','text/javascript');response.end(js);}else if(request.url==='/fixture.css'){response.setHeader('Content-Type','text/css');response.end(css);}else if(request.url==='/map-image'){response.setHeader('Content-Type',real?'image/png':'image/svg+xml');response.end(art);}else{response.setHeader('Content-Type','text/html');response.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:0;background:var(--bg);color:var(--text);font-family:system-ui,sans-serif}main{max-width:1180px;margin:32px auto;padding:0 22px}.preview-eyebrow{color:var(--muted);font-size:12px;letter-spacing:.12em}h1{font:600 30px Georgia,serif;margin:8px 0 25px}#second{margin-top:80px}</style></head><body><main class="article-main md-typeset"><p class="preview-eyebrow">TAELGAR · LOCAL MAP TOOLS PREVIEW</p><h1>The Green Sea</h1>${figure('first')}${figure('second')}<div id="layout-host">${figure('responsive',{},worldCrop)}${figure('portrait',{},portrait)}${figure('fixed-width',{width:'450px'})}</div></main><script src="/fixture.js"></script></body></html>`);}}).listen(0,'127.0.0.1');await once(server,'listening');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||'/usr/bin/chromium',args:['--no-sandbox']});let page;
try{
 page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}`);
 const first=page.locator('#first'),canvas=first.getByRole('region',{name:'Map canvas'}),toolbar=first.getByRole('toolbar',{name:'Map tools'});await page.waitForFunction(()=>document.querySelector('#first')?.dataset.mapReady==='true');
 assert.equal(await toolbar.getByRole('button',{name:'Ping',exact:true}).count(),0,'ordinary note maps omit the shared-only Ping tool');
 assert.equal(await toolbar.locator('.map-tool-scope').count(),0,'local maps omit the scope badge');
 const viewControls=toolbar.getByRole('group',{name:'Map view',exact:true});
 const viewOrder=await viewControls.locator(':scope > :is(button,a,details)').evaluateAll(elements=>elements.map(element=>(element.querySelector('summary')??element).getAttribute('aria-label')));
 assert.deepEqual(viewOrder,['Zoom out','Zoom in','Fit map','Layers','Fullscreen','Open source image']);
 const annotationActions=toolbar.getByRole('group',{name:'Annotation actions',exact:true});
 assert.deepEqual(await annotationActions.getByRole('button').evaluateAll(elements=>elements.map(element=>element.getAttribute('aria-label'))),['Clear annotations','Undo','Redo']);
 assert.equal(await annotationActions.evaluate(element=>element.previousElementSibling.className),'map-measure-split','actions follow the editing modes');
 await toolbar.getByRole('button',{name:'Fullscreen',exact:true}).click();await page.waitForFunction(()=>{const figure=document.fullscreenElement,canvas=figure?.querySelector('.map-canvas'),image=figure?.querySelector('.leaflet-image-layer');if(!canvas||!image)return false;const a=canvas.getBoundingClientRect(),b=image.getBoundingClientRect();return b.left>=a.left-2&&b.right<=a.right+2&&b.top>=a.top-2&&b.bottom<=a.bottom+2&&(b.width>a.width*.95||b.height>a.height*.95);});const fullBox=await canvas.boundingBox(),viewport=page.viewportSize();assert.ok(Math.abs(fullBox.y+fullBox.height-viewport.height)<2,'fullscreen map reaches the bottom of the window');assert.ok(fullBox.height>viewport.height*.85,'fullscreen uses the available height');const fullImage=await first.locator('.leaflet-image-layer').boundingBox();assert.ok(fullImage.width>fullBox.width*.95||fullImage.height>fullBox.height*.95,'fullscreen fits the source image to the available area');await page.screenshot({path:path.join(outputs,'taelgar-core-map-fullscreen.png')});await toolbar.getByRole('button',{name:'Fullscreen',exact:true}).click();await page.waitForFunction(()=>!document.fullscreenElement);assert.ok((await canvas.boundingBox()).height<=625,'exiting fullscreen restores the embedded height');
 const sourceImage=viewControls.getByRole('link',{name:'Open source image',exact:true});assert.equal(await sourceImage.getAttribute('href'),'/map-image');assert.equal(await sourceImage.getAttribute('rel'),'noopener');
 assert.equal(await first.locator('figcaption').isVisible(),false,'source action no longer leaves a footer');
 await first.evaluate(figure=>{const button=document.createElement('button');button.textContent='Edit this map';figure.querySelector('figcaption').append(button);});assert.equal(await first.getByRole('button',{name:'Edit this map',exact:true}).isVisible(),true,'Obsidian authoring action remains available');await first.getByRole('button',{name:'Edit this map',exact:true}).evaluate(button=>button.remove());
 const [sourceTab]=await Promise.all([page.waitForEvent('popup'),sourceImage.click()]);await sourceTab.waitForLoadState();assert.ok(sourceTab.url().endsWith('/map-image'));await sourceTab.close();
 assert.ok((await first.locator('.map-widget-header').boundingBox()).height<=70,'article theme keeps the tool strip compact');
 const second=page.locator('#second'),secondCanvas=second.getByRole('region',{name:'Map canvas'}),secondTools=second.getByRole('toolbar',{name:'Map tools'});await secondCanvas.scrollIntoViewIfNeeded();await secondTools.getByRole('button',{name:'Sketch',exact:true}).click();const edgeImage=await second.locator('.leaflet-image-layer').boundingBox();await page.mouse.move(edgeImage.x+edgeImage.width*.8,edgeImage.y+edgeImage.height*.4);await page.mouse.down();await page.mouse.move(edgeImage.x+edgeImage.width+30,edgeImage.y+edgeImage.height*.6,{steps:15});await page.mouse.move(edgeImage.x+edgeImage.width+40,edgeImage.y+edgeImage.height*.9);await page.mouse.move(edgeImage.x+edgeImage.width*.4,edgeImage.y+edgeImage.height*.8);await page.mouse.up();const edgePath=await second.locator('.map-sketch-path').boundingBox();assert.ok(Math.abs(edgePath.x+edgePath.width-edgeImage.x-edgeImage.width)<2,'sketch stops at the actual image boundary');assert.ok(edgePath.height<edgeImage.height*.3,'sketch does not slide along the edge or reconnect on reentry');await secondTools.getByRole('button',{name:'Undo',exact:true}).click();assert.equal(await second.locator('.map-sketch-path').count(),0);await secondTools.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await second.locator('.map-sketch-path').count(),1);await secondTools.getByRole('button',{name:'Clear sketches',exact:true}).click();await canvas.scrollIntoViewIfNeeded();
 await toolbar.getByRole('button',{name:'Sketch',exact:true}).click();let box=await canvas.boundingBox();
 await page.mouse.move(box.x+box.width*.35,box.y+box.height*.4);await page.mouse.down();await page.mouse.move(box.x+box.width*.6,box.y+box.height*.6,{steps:20});await page.mouse.up();assert.equal(await first.locator('.map-sketch-path').count(),1);assert.equal(await page.locator('#second .map-sketch-path').count(),0);
 await toolbar.getByRole('button',{name:'Undo',exact:true}).click();assert.equal(await first.locator('.map-sketch-path').count(),0);await toolbar.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await first.locator('.map-sketch-path').count(),1);
 await toolbar.getByRole('button',{name:'Select',exact:true}).click();const line=await first.locator('.map-sketch-path').boundingBox();await page.mouse.click(line.x+line.width/2,line.y+line.height/2);await toolbar.getByText('1 selected',{exact:true}).waitFor();await canvas.focus();await page.keyboard.press('Delete');assert.equal(await first.locator('.map-sketch-path').count(),0);
 await toolbar.getByRole('button',{name:'Sketch',exact:true}).click();await toolbar.getByText('Options',{exact:true}).click();await toolbar.getByLabel('Trace path',{exact:true}).uncheck();await toolbar.getByText('Options',{exact:true}).click();box=await canvas.boundingBox();
 for(const [x,y] of [[.32,.48],[.43,.30],[.55,.47],[.45,.64]])await page.mouse.click(box.x+box.width*x,box.y+box.height*y);
 await toolbar.getByRole('button',{name:'Undo',exact:true}).click();assert.equal(await first.locator('.map-sketch-point').count(),3);await toolbar.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await first.locator('.map-sketch-point').count(),4);
 const header=first.locator('.map-widget-header'),closedOptionsHeight=(await header.boundingBox()).height;
 await toolbar.getByText('Options',{exact:true}).click();await toolbar.getByRole('button',{name:'Close shape',exact:true}).click();assert.equal(await first.locator('.map-sketch-path').count(),1);assert.equal(await first.locator('.map-shape-label-sketch').textContent(),'1');
 assert.equal((await header.boundingBox()).height,closedOptionsHeight,'opening Options does not grow the header');await first.screenshot({path:path.join(outputs,'taelgar-core-map-tools.png')});
 // Contrast follows manual appearance and the operating-system preference, including hover.
 const contrast=locator=>locator.evaluate(element=>{
   const rgb=value=>value.match(/[\d.]+/g).map(Number),luminance=channels=>channels.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   let background;for(let node=element;node;node=node.parentElement){const channels=rgb(getComputedStyle(node).backgroundColor);if((channels[3]??1)===1){background=channels;break;}}
   const foreground=luminance(rgb(getComputedStyle(element).color)),back=luminance(background);return (Math.max(foreground,back)+.05)/(Math.min(foreground,back)+.05);
 });
 for(const [theme,scheme] of [['light','light'],['dark','light'],[null,'dark'],['light','dark']]){
   await page.emulateMedia({colorScheme:scheme});await page.evaluate(theme=>{if(theme)document.documentElement.dataset.theme=theme;else delete document.documentElement.dataset.theme;},theme);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const pan=toolbar.getByRole('button',{name:'Pan',exact:true}),options=toolbar.locator('summary[aria-label="Options"]');await pan.hover();
   for(const element of [pan,sourceImage,toolbar.getByRole('button',{name:'Sketch',exact:true}),options,toolbar.locator('.map-tool-popover label').first(),toolbar.locator('.map-tool-help')]){const ratio=await contrast(element);assert.ok(ratio>=4.5,`${theme??'system'} / ${scheme}: ${await element.getAttribute('aria-label')??await element.textContent()} contrast ${ratio}`);}
   await options.hover();assert.ok(await contrast(options)>=4.5,'menu hover keeps readable text');
   if(theme==='dark')await first.screenshot({path:path.join(outputs,'taelgar-core-map-tools-dark.png')});
 }
 await page.emulateMedia({colorScheme:'light'});
 await toolbar.getByText('Options',{exact:true}).click();await toolbar.getByRole('button',{name:/^Measure: (Line|Trace)$/}).click();assert.equal(await toolbar.locator('summary[aria-label=Options]').isVisible(),false,'Measure has no Options menu');box=await canvas.boundingBox();
 const traceMeasurement=async(close=true)=>{await page.mouse.move(box.x+box.width*.35,box.y+box.height*.4);await page.mouse.down();for(const [x,y] of [[.6,.4],[.6,.6],[.35,.6],...(close?[[.35,.405]]:[])])await page.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps:10});await page.mouse.up();await first.getByText(close?/Total:.*Area:/:/^Total:/).waitFor();};
 assert.equal(await toolbar.getByRole('button',{name:'Measure: Line',exact:true}).getAttribute('aria-pressed'),'true');await traceMeasurement(false);const straightPath=await first.locator('.map-measure-line').getAttribute('d');assert.deepEqual(straightPath.match(/[ML]/g),['M','L'],'a wandering drag keeps only the two straight-line endpoints');assert.equal(await first.locator('.map-measure-area').count(),0);
 const measureToggle=toolbar.getByRole('button',{name:'Measurement mode',exact:true});await measureToggle.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await toolbar.getByRole('button',{name:'Measure: Trace',exact:true}).waitFor();assert.equal(await first.locator('.map-measure-line').getAttribute('d'),straightPath,'switching modes preserves completed measurements');
 await measureToggle.click();for(const theme of ['dark','light']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));for(const node of [measureToggle,toolbar.getByRole('menuitemradio',{name:'Straight line',exact:true}),toolbar.getByRole('menuitemradio',{name:'Trace',exact:true})])assert.ok(await contrast(node)>=4.5,`${theme} measurement mode contrast`);await first.screenshot({path:path.join(outputs,`taelgar-core-measure-menu-${theme}.png`)});}await page.keyboard.press('Escape');assert.equal(await toolbar.getByRole('menu',{name:'Measurement mode',exact:true}).isVisible(),false);await toolbar.getByRole('button',{name:'Clear measurements',exact:true}).click();
 await page.mouse.click(box.x+box.width*.35,box.y+box.height*.4);assert.equal(await first.locator('.map-measure-line').count(),0,'Measure does not add clicked points');const beforeMeasureBox=await canvas.boundingBox();await traceMeasurement(false);assert.equal(await first.locator('.map-measure-area').count(),0,'a trace ending away from the start stays open');assert.equal(await first.locator('.map-line-label').textContent(),'1');assert.match(await first.locator('.map-tool-readout').textContent(),/Line 1: [\d,.]+ miles/);
 await page.mouse.move(box.x+box.width*.35,box.y+box.height*.65);await page.mouse.down();await page.mouse.move(box.x+box.width*.6,box.y+box.height*.65,{steps:10});await page.mouse.up();assert.deepEqual(await first.locator('.map-line-label').allTextContents(),['1','2']);assert.match(await first.locator('.map-tool-readout').textContent(),/Line 2: [\d,.]+ miles/);await toolbar.getByRole('button',{name:'Undo',exact:true}).click();assert.deepEqual(await first.locator('.map-line-label').allTextContents(),['1']);await toolbar.getByRole('button',{name:'Redo',exact:true}).click();assert.deepEqual(await first.locator('.map-line-label').allTextContents(),['1','2']);await first.screenshot({path:path.join(outputs,'taelgar-core-numbered-measurements.png')});await toolbar.getByRole('button',{name:'Clear measurements',exact:true}).click();await traceMeasurement();assert.equal(await first.locator('.map-measure-area').count(),1,'release near the start closes the trace');assert.deepEqual(await canvas.boundingBox(),beforeMeasureBox,'measurement readout does not move the canvas');assert.equal(await first.locator('.map-sketch-path').count(),1);
 await toolbar.getByRole('button',{name:'Clear measurements',exact:true}).click();assert.equal(await first.locator('.map-measure-line').count(),0);assert.equal(await first.locator('.map-sketch-path').count(),1,'clearing measurements preserves sketches');
 await toolbar.getByRole('button',{name:'Undo',exact:true}).click();assert.ok(await first.locator('.map-measure-line').count()>0,'Undo restores cleared measurements');await toolbar.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await first.locator('.map-measure-line').count(),0);
 await traceMeasurement();
 await toolbar.getByRole('button',{name:'Sketch',exact:true}).click();const clearSketches=annotationActions.getByRole('button',{name:'Clear sketches',exact:true});
 await clearSketches.click();assert.equal(await first.locator('.map-sketch-path').count(),0);assert.ok(await first.locator('.map-measure-line').count()>0,'clearing sketches preserves measurements');
 await toolbar.getByRole('button',{name:'Undo',exact:true}).click();assert.equal(await first.locator('.map-sketch-path').count(),1,'Undo restores cleared sketches');await toolbar.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await first.locator('.map-sketch-path').count(),0);await toolbar.getByRole('button',{name:'Undo',exact:true}).click();
 await toolbar.getByRole('button',{name:'Eraser',exact:true}).click();assert.equal(await toolbar.locator('summary[aria-label=Options]').isVisible(),false,'Eraser has no Options menu');const shapeBox=await first.locator('.map-sketch-path').boundingBox();await page.mouse.click(shapeBox.x+shapeBox.width/2,shapeBox.y+shapeBox.height/2);assert.equal(await first.locator('.map-sketch-path').count(),0);await toolbar.getByRole('button',{name:'Undo',exact:true}).click();assert.equal(await first.locator('.map-sketch-path').count(),1,'Undo restores erasing');await toolbar.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await first.locator('.map-sketch-path').count(),0);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await toolbar.getByRole('button',{name:'Pan',exact:true}).click();await viewControls.locator('summary[aria-label="Layers"]').click();const layersBox=await viewControls.locator('.map-tool-popover').boundingBox();assert.ok(layersBox.x>=0 && layersBox.x+layersBox.width<=390,'Layers stays inside the phone viewport');await viewControls.locator('summary[aria-label="Layers"]').click();await first.screenshot({path:path.join(outputs,'taelgar-core-map-tools-phone.png')});await page.reload();await page.waitForFunction(()=>document.querySelector('#first')?.dataset.mapReady==='true');await toolbar.getByRole('button',{name:'Measure: Trace',exact:true}).waitFor();assert.equal(await first.locator('.map-measure-line').count(),0,'measurements remain temporary while the mode preference survives reload');assert.deepEqual(errors,[]);
 await page.setViewportSize({width:1440,height:1000});
 const splitMap=page.locator('#responsive'),responsive=splitMap.locator('.map-canvas');
 const expectSize=async(locator,expectedWidth,expectedHeight,message)=>{
   const frame=await locator.boundingBox();
   assert.ok(Math.abs(frame.width-expectedWidth)<=1 && Math.abs(frame.height-expectedHeight)<=1,`${message}: ${frame.width} × ${frame.height}`);
 };
 const expectFit=id=>page.waitForFunction(id=>{
   const figure=document.getElementById(id),canvas=figure.querySelector('.map-canvas'),image=figure.querySelector('.leaflet-image-layer');
   if(!image)return false;
   const {crop,bounds}=JSON.parse(figure.dataset.map);
   const frame=canvas.getBoundingClientRect(),art=image.getBoundingClientRect();
   const xScale=art.width/bounds[1][1],yScale=art.height/bounds[1][0];
   const cropCenterX=art.left+(crop.x+crop.width/2)*xScale,cropCenterY=art.top+(crop.y+crop.height/2)*yScale;
   const fitScale=Math.min(canvas.clientWidth/crop.width,canvas.clientHeight/crop.height);
   return Math.abs(cropCenterX-frame.left-frame.width/2)<2 && Math.abs(cropCenterY-frame.top-frame.height/2)<2 &&
     Math.abs(crop.width*(xScale-fitScale))<2 && Math.abs(crop.height*(yScale-fitScale))<2;
 },id,{timeout:5000});
 const host=page.locator('#layout-host'),desktopWidth=(await host.boundingBox()).width;
 const worldHeight=frameWidth=>frameWidth*worldCrop.height/worldCrop.width;
 await expectSize(responsive,desktopWidth,worldHeight(desktopWidth),'wide inline maps use the full pane at the crop ratio');
 await expectFit('responsive');
 const desktopCap=await page.evaluate(()=>Math.max(innerHeight*.75,innerHeight-8*parseFloat(getComputedStyle(document.documentElement).fontSize)));
 await expectSize(page.locator('#portrait .map-canvas'),desktopWidth,desktopCap,'a portrait crop is capped at the viewport limit');
 await expectFit('portrait');
 await expectSize(page.locator('#fixed-width .map-canvas'),450,450*height/width,'an authored width is retained with automatic height');
 assert.ok(Math.abs((await canvas.boundingBox()).height-620)<=2,'an authored map keeps its explicit height');
 await page.setViewportSize({width:1920,height:1415});
 await page.locator('main').evaluate(element=>element.style.maxWidth='1868px');
 await expectSize(responsive,1824,worldHeight(1824),'the world crop fills a wide Obsidian pane below the viewport height limit');
 await expectFit('responsive');
 await page.locator('main').evaluate(element=>element.style.removeProperty('max-width'));
 await page.setViewportSize({width:1440,height:1000});
 await host.evaluate(element=>element.style.width='480px');
 await expectSize(responsive,480,worldHeight(480),'inline height follows the map crop in a smaller pane');
 await expectFit('responsive');
 const image=splitMap.locator('.leaflet-image-layer'),fittedImageWidth=(await image.boundingBox()).width;
 await splitMap.getByRole('button',{name:'Zoom in',exact:true}).click();
 await page.waitForFunction(target=>Math.abs(document.querySelector('#responsive .leaflet-image-layer').getBoundingClientRect().width-target)<2,
   fittedImageWidth*Math.SQRT2);
 const zoomedImageWidth=(await image.boundingBox()).width;
 await host.evaluate(element=>element.style.width='260px');
 await expectSize(responsive,260,worldHeight(260),'a narrow desktop pane keeps the crop aspect ratio');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.ok(Math.abs((await image.boundingBox()).width-zoomedImageWidth)<2,'resizing preserves a manually zoomed-in view');
 await splitMap.getByRole('button',{name:'Fit map',exact:true}).click();
 await expectFit('responsive');
 const splitHeader=await splitMap.locator('.map-widget-header').boundingBox();
 const splitLayers=splitMap.locator('summary[aria-label="Layers"]');
 await splitLayers.click();
 const splitMenu=await splitMap.locator('.map-tool-viewport .map-tool-popover').boundingBox();
 assert.ok(splitMenu.x>=splitHeader.x && splitMenu.x+splitMenu.width<=splitHeader.x+splitHeader.width,'Layers is usable in a narrow desktop pane');
 await splitLayers.click();
 await host.evaluate(element=>element.style.removeProperty('width'));
 await page.setViewportSize({width:390,height:844});
 const phoneWidth=(await host.boundingBox()).width;
 await expectSize(responsive,phoneWidth,worldHeight(phoneWidth),'phone maps follow the available width and map crop');
 await expectFit('responsive');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'inline maps stay within the phone viewport');
 console.log('Core browser tools passed: sketch, point/close shape, selection/delete, separate header clearing, sketch/measurement undo and redo, clean boundary clipping, straight/trace mode selection, remembered preference, numbered line distances and nearby closure, independent maps, light/dark/system contrast, toolbar grouping, and responsive note maps.');
}catch(error){await page?.screenshot({path:path.join(outputs,'taelgar-core-map-tools-failure.png'),fullPage:true});throw error;}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
