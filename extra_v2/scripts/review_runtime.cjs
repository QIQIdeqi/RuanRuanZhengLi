// Isolated LayaAir review. Native headless Chrome + Node CDP, no desktop input.
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const {spawn}=require('node:child_process');
const out=path.resolve(__dirname,'..'), game=path.resolve(out,'../out-web');
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let child, server;
async function main(){
  server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    let file=path.join(game,decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
    if(/^\/res\/(sofa|box|lamp|books|truck|mover|packbox|room)\.glb$/.test(url.pathname)) file=path.join(out,path.basename(url.pathname));
    if(!file.startsWith(game+path.sep)&&!file.startsWith(out+path.sep)){res.writeHead(403).end();return;}
    try{
      let data=fs.readFileSync(file);
      res.setHeader('Content-Type',({'.js':'application/javascript','.html':'text/html; charset=utf-8','.json':'application/json','.glb':'model/gltf-binary','.png':'image/png'})[path.extname(file)]||'application/octet-stream');
      if(url.pathname==='/js/bundle.js'&&req.headers.referer?.includes('v2spacing=1')){
        let s=data.toString('utf8');
        const old='FURN_TOP = { 红: 0.86, 黄: 0.7, 蓝: 0.9, 绿: 0.62';
        if(!s.includes(old))throw Error('Cannot locate preview height table');
        data=Buffer.from(s.replace(old,'FURN_TOP = { 红: 1.0, 黄: 0.5, 蓝: 0.9, 绿: 0.608'));
      }
      res.end(data);
    }catch(e){res.writeHead(404).end(String(e));}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const port=server.address().port;
  const endpoint=await new Promise((resolve,reject)=>{
    child=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${path.join(out,'.review_profile')}`,'--enable-unsafe-swiftshader','--use-angle=swiftshader','--window-size=390,844','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
    child.on('error',reject);
    let buf=''; child.stderr.on('data',d=>{buf+=d;let m=buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)resolve(m[1]);});
  });
  const u=new URL(endpoint);
  const target=await (await fetch(`http://${u.host}/json/new?about:blank`,{method:'PUT'})).json();
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  let id=0, waiting=new Map(), logs=[],errors=[];
  ws.addEventListener('message',e=>{
    const msg=JSON.parse(e.data);
    if(msg.id){let p=waiting.get(msg.id);waiting.delete(msg.id);if(msg.error)p.reject(Error(JSON.stringify(msg.error)));else p.resolve(msg.result);}
    if(msg.method==='Runtime.consoleAPICalled')logs.push(msg.params.args.map(a=>a.value??a.description??'').join(' '));
    if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
  });
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;waiting.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
  await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  const reports=[];
  for(const [label,query] of [['current_spacing','lv=1'],['v2_spacing','lv=1&v2spacing=1'],['level4','lv=4&v2spacing=1']]){
    logs=[];errors=[];
    await send('Page.navigate',{url:`http://127.0.0.1:${port}/?${query}`});
    let state;
    for(let i=0;i<90;i++){
      await delay(500);
      const r=await send('Runtime.evaluate',{expression:'globalThis.__rr ? {state:__rr.state(),items:__rr.items(),camera:__rr.cam(),stage:__rr.stage()} : null',returnByValue:true});
      state=r.result.value;
      if(state||errors.length)break;
    }
    await delay(1800);
    const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(out,'renders',`laya_${label}.png`),Buffer.from(shot.data,'base64'));
    if(!state)throw Error('LayaAir failed to boot: '+JSON.stringify(errors));
    if(label==='level4'){
      const items=state.items.flat().filter(Boolean);
      const tops=Object.values(Object.groupBy(items,x=>x.si)).map(a=>a.at(-1));
      for(const item of tops.slice(0,2)){
        const x=item.x*390/state.stage[0], y=item.y*844/state.stage[1];
        await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
        await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
        await delay(5500);
      }
      const shot2=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      fs.writeFileSync(path.join(out,'renders','laya_cargo.png'),Buffer.from(shot2.data,'base64'));
      const r=await send('Runtime.evaluate',{expression:'({state:__rr.state(),cargo:__rr.cargo()})',returnByValue:true});
      state.after=r.result.value;
    }
    reports.push({label,errors,logs,state});
  }
  fs.writeFileSync(path.join(out,'runtime_review.json'),JSON.stringify(reports,null,2));
  ws.close();
  if(reports.some(r=>r.errors.length))throw Error('Runtime errors recorded');
  console.log('LAYA_HEADLESS_PASS',reports.map(x=>x.label).join(','));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(child)child.kill();if(server)server.close();});
