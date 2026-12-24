/* Deterministic-enough ESP32 v3 simulator. */
const Sim = (() => {
 const STEP_MS=MOCK_CONFIG.readingIntervalSec*1000, CMD_TIMEOUT_MS=MOCK_CONFIG.commandTimeoutSec*1000, HIST_POINTS=150, RT={};
 const rt=id=>RT[id]||(RT[id]={inbox:[],buffer:[],lastStep:0,hist:[],skew:0,wasOffline:false, badReadings:0,goodReadings:0,retries:0,batchStart:Date.now(),batchVolume:0});
 const rnd=(a,b)=>a+Math.random()*(b-a), clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 function tripReasons(T){const r=[];if(T.turb>MOCK_CONFIG.turbidityVeryHighNTU)r.push('turbidity');if(T.conductivity>MOCK_CONFIG.conductivityVeryHigh)r.push('conductivity');if(T.filtered>=MOCK_CONFIG.tankFullPct)r.push('filtered_full');if(T.bache>=MOCK_CONFIG.tankFullPct)r.push('bache_full');return r;}
 function stepDevice(site,now){
  const s=site.sim,T=s.truth,m=s.mode,base=s.base,R=rt(site.id),cfg=site.cfg;
  if(m.rain){T.first=clamp(T.first+40,0,100);if(T.first>=(cfg.wakeLevelPct||MOCK_CONFIG.wakeLevelPct))m.firstEmpty=false;m.rain=false;}
  if(m.firstEmpty)T.first=clamp(T.first-4,0,100);else T.first=clamp(T.first-0.08,0,100);
  if(m.dirty)T.turb+=(14-T.turb)*.3;else T.turb+=(base.turb*(1+rnd(-.09,.09))-T.turb)*.35;
  const condTarget=(m.tdsHigh?4500:m.tdsJump?base.conductivity*1.9:base.conductivity)*(1+rnd(-.02,.02));
  T.conductivity+=(condTarget-T.conductivity)*.25;
  T.tdsIn=Math.max(0,T.conductivity*(cfg.tdsFactor||MOCK_CONFIG.tdsFactor)+20);
  T.tdsOut=site.cfg.labModule?(m.resinExhausted?12:Math.max(1,T.tdsIn*.02)+rnd(-.25,.3)):Math.max(0,T.tdsIn*.7);
  T.tds=T.tdsOut; T.temp=m.warm?29:22+rnd(-.2,.2);
  if(m.filteredFull)T.filtered=96;else T.filtered=clamp(T.filtered+(T.valve==='A'?.12:-.08),0,100);
  if(m.bacheFull)T.bache=96;else T.bache=clamp(T.bache+(T.valve==='A'?.05:-.04),0,100);
  T.flow=m.clogged?5:(T.valve==='A'?14+rnd(-1,1):T.valve==='B'?9+rnd(-1,1):0);
  if(m.criticalBatt)T.battery=8;else if(m.lowBatt)T.battery=15;else T.battery=clamp(T.battery-.002,0,100);
  if(site.cfg.labModule)T.resin=clamp(T.resin-(T.tdsIn*MOCK_CONFIG.readingIntervalSec/60000),0,100);
  // local device safety
  if(T.valve==='A'&&(T.filtered>=MOCK_CONFIG.tankFullPct||T.bache>=MOCK_CONFIG.tankFullPct)){T.valve='stopped';R.buffer.push({kind:'local_stop',at:now,reasons:['tank_full']});}
  if(T.valve==='A'||T.valve==='B'){
   if(T.turb>5||T.conductivity>2800)R.badReadings++;else R.badReadings=0;
   if(R.badReadings>=(cfg.rejectConsecutiveReadings||MOCK_CONFIG.rejectConsecutiveReadings)){
    const start=R.batchStart; const batch={id:site.id.toUpperCase()+'-B'+String((site.batches||[]).length+1).padStart(4,'0'),siteId:site.id,start,end:now,volume:cfg.batchVolumeL||MOCK_CONFIG.batchVolumeL,outcome:'rejected',reason:T.turb>5?'turbidity':'conductivity',retry:++R.retries,minTurb:T.turb,maxTurb:T.turb,minConductivity:T.conductivity,maxConductivity:T.conductivity,labSampleId:null};
    site.batches.unshift(batch);R.batchStart=now;R.badReadings=0;T.valve=R.retries>=(cfg.retryLimit||MOCK_CONFIG.retryLimit)?'stopped':'B';
    R.buffer.push({kind:'batch_rejected',at:now,batchId:batch.id,reasons:[batch.reason]});
   }
   if(T.valve==='B'&&T.turb<=5&&T.conductivity<=2800){R.goodReadings++;if(R.goodReadings>=MOCK_CONFIG.releaseConsecutiveReadings){T.valve='A';R.retries=0;R.goodReadings=0;}}
   else R.goodReadings=0;
  }
 }
 function emit(site,now){const s=site.sim,T=s.truth,R=rt(site.id);if(s.mode.offline)return null;
  if(T.first<MOCK_CONFIG.sleepLevelPct){site.view.deviceState='sleeping';return null;}
  site.view.deviceState='awake';return {t:now,first:T.first,filtered:T.filtered,bache:T.bache,tds:T.tds,tdsIn:T.tdsIn,tdsOut:T.tdsOut,conductivity:T.conductivity,turb:T.turb,temp:T.temp,flow:T.flow,total:T.total,battery:T.battery,tdsRef:T.tdsRef,valve:T.valve,events:R.buffer.splice(0)};
 }
 function deliver(site,cmd,now){if(site.sim.mode.offline)return false;rt(site.id).inbox.push({cmd,due:now+rnd(1400,2500)});return true;}
 function pump(site,now){const s=site.sim,T=s.truth,R=rt(site.id),cfg=site.cfg,out=[];R.inbox=R.inbox.filter(item=>{if(item.due>now)return true;const c=item.cmd;if(s.mode.cmd==='silent')return false;let resp;
  if(s.mode.cmd==='fail')resp={cmdId:c.id,ok:false,reason:'relay_fault',valve:T.valve,t:now};
  else if(c.type==='STOP'){T.valve='B';resp={cmdId:c.id,ok:true,valve:'B',t:now};}
  else {const trip=tripReasons(T);if(trip.length||R.retries>=(cfg.retryLimit||MOCK_CONFIG.retryLimit))resp={cmdId:c.id,ok:false,refused:true,reason:'local_safety',valve:T.valve,t:now};else{T.valve='A';resp={cmdId:c.id,ok:true,valve:'A',t:now};}}
  if(!s.mode.offline)out.push(resp);return false;});return out;}
 function toggle(site,key){const s=site.sim,T=s.truth,m=s.mode;m[key]=!m[key];
  if(key==='lowBatt')T.battery=m[key]?15:85;if(key==='criticalBatt')T.battery=m[key]?8:85;
  if(key==='firstEmpty'&&m[key])T.first=0;
  if(key==='rain'&&m[key])T.first=40;
  if(key==='filteredFull'&&!m[key])T.filtered=65;
  if(key==='bacheFull'&&!m[key])T.bache=62;
  if(key==='resinExhausted'&&m[key])T.resin=15;
  if(key==='offline'&&!m[key])rt(site.id).wasOffline=true;
  return m[key];}
 /* ── Historique fictif (données de démonstration) ──
    Courbes générées de façon déterministe par site : elles se terminent exactement sur la valeur
    courante, donc la courbe en direct continue sans saut. */
 const seedOf=id=>[...String(id)].reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7);
 function prng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};}
 function seedHistory(site,now){const R=rt(site.id);if(R.hist.length)return;
  const v=site.view,end=site.sim.mode.offline?(v.lastReadingAt||now):now,r=prng(seedOf(site.id)),ph=r()*6,N=HIST_POINTS,last=N-1;
  const j=a=>(r()-.5)*2*a, lab=!!site.cfg.labModule;
  const tdsNow=v.tdsOut??v.tds;
  const shape={
   tds:i=>tdsNow*(.035*Math.sin(i/21+ph)+.018*Math.sin(i/6.5+ph*2)+(i>88&&i<112?.03*Math.sin((i-88)/24*Math.PI):0))+(lab?j(.12):tdsNow*j(.008)),
   conductivity:i=>v.conductivity*(.03*Math.sin(i/21+ph)+.015*Math.sin(i/6.5+ph*2))+v.conductivity*j(.006),
   turb:i=>.14*Math.sin(i/17+ph)+.9*Math.exp(-Math.pow((i-64)/9,2))+j(.05),
   temp:i=>.45*Math.sin(i/45+ph)+j(.06),
   flow:i=>.9*Math.sin(i/11+ph)+(i>38&&i<47?-3.2:0)+j(.45),
   filtered:i=>.12*i+j(.12), bache:i=>.05*i+j(.08), first:i=>-.08*i+j(.05)
  };
  const cur={tds:tdsNow,conductivity:v.conductivity,turb:v.turb,temp:v.temp,flow:v.flow,filtered:v.filtered,bache:v.bache,first:v.first};
  const lim={tds:[0,1e9],conductivity:[0,1e9],turb:[.1,1e9],temp:[0,60],flow:[0,40],filtered:[0,100],bache:[0,100],first:[0,100]};
  const pts=[];for(let i=0;i<N;i++)pts.push({t:end-(last-i)*STEP_MS});
  Object.keys(shape).forEach(k=>{const e=shape[k](last);pts.forEach((p,i)=>{p[k]=clamp(cur[k]+shape[k](i)-e,lim[k][0],lim[k][1]);});});
  Object.keys(cur).forEach(k=>{pts[last][k]=cur[k];});
  pts.forEach(p=>{p.tdsOut=p.tds;p.tdsIn=v.tdsIn;});
  R.hist=pts;
  /* 7 jours, un point toutes les 30 min, pour l'écran Historique */
  const L=[],H30=1800000,r2=prng(seedOf(site.id)+99),K=336;
  for(let k=0;k<K;k++){const t=end-(K-1-k)*H30,d=new Date(t),h=d.getHours()+d.getMinutes()/60,day=Math.floor(k/48),spike=(day===2&&k%48>=30&&k%48<34)?1:0;
   const prod=h>=6&&h<22, wave=Math.sin((h-6)/24*2*Math.PI);
   L.push({t,
    tds:Math.max(lab?.4:20,tdsNow*(1+.06*Math.sin(k/9+ph)+(r2()-.5)*.05+spike*.25)),
    conductivity:v.conductivity*(1+.05*Math.sin(k/9+ph)+(r2()-.5)*.04),
    turb:Math.max(.2,(site.sim.base.turb)*(1+.12*Math.sin(k/7)+(r2()-.5)*.2)+spike*4.6),
    temp:21+2.2*Math.sin((h-9)/24*2*Math.PI)+(r2()-.5)*.4,
    flow:prod?(r2()<.12?0:13+(r2()-.5)*3):(r2()<.8?0:6+r2()*3),
    filtered:clamp(55-28*wave+(r2()-.5)*5,6,98), bache:clamp(60-22*Math.sin((h-9)/24*2*Math.PI)+(r2()-.5)*4,8,98),
    first:clamp(65+18*Math.sin((h-3)/24*2*Math.PI)+(r2()-.5)*5,12,98)});}
  R.long=L;}
 /* série complète (7 jours + direct) pour l'écran Historique */
 function series(site){const R=rt(site.id),from=R.hist.length?R.hist[0].t:Infinity;return (R.long||[]).filter(p=>p.t<from).concat(R.hist);}
 function pushHist(site,msg){const R=rt(site.id);R.hist.push({t:msg.t,...msg});while(R.hist.length>HIST_POINTS)R.hist.shift();}
 return {STEP_MS,CMD_TIMEOUT_MS,rt,stepDevice,emit,deliver,pump,toggle,seedHistory,series,pushHist,tripReasons};
})();
