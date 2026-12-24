/* Alert lifecycle: open -> acknowledged -> resolved only after condition clears. */
const Alerts = (() => {
 const META={
  turb_warn:{cat:'quality',sev:'warning',unit:'NTU'},turb_crit:{cat:'quality',sev:'critical',unit:'NTU'},
  conductivity_warn:{cat:'quality',sev:'warning',unit:'µS/cm'},conductivity_crit:{cat:'quality',sev:'critical',unit:'µS/cm'},
  temp_warn:{cat:'quality',sev:'warning',unit:'°C'},batch_rejected:{cat:'valve',sev:'warning',unit:''},
  retry_limit:{cat:'valve',sev:'critical',unit:''},lab_noncompliant:{cat:'quality',sev:'critical',unit:''},
  lab_no_recent:{cat:'quality',sev:'info',unit:''},lab_grade_out:{cat:'quality',sev:'warning',unit:'ppm'},
  resin_replace:{cat:'consumables',sev:'warning',unit:'%'},clogging:{cat:'consumables',sev:'warning',unit:'L/min'},
  consumable_due:{cat:'consumables',sev:'info',unit:'%'},battery_low:{cat:'device',sev:'warning',unit:'%'},battery_critical:{cat:'device',sev:'critical',unit:'%'},
  device_offline:{cat:'device',sev:'warning',unit:''},cmd_failed:{cat:'device',sev:'warning',unit:''},cmd_timeout:{cat:'device',sev:'warning',unit:''},
  tank_full:{cat:'device',sev:'warning',unit:'%'},tank_low:{cat:'device',sev:'info',unit:'%'}
 };
 const isActive=a=>a.status!=='resolved';
 const activeOf=(site,type,batchId)=>site.alerts.find(a=>a.type===type&&isActive(a)&&(!batchId||a.batchId===batchId));
 function raise(site,type,value,now,extra={}){const m=META[type]||{cat:'device',sev:'warning',unit:''};const a={id:`${site.id}-${String(++site.seq).padStart(4,'0')}`,siteId:site.id,type,cat:m.cat,sev:m.sev,at:now,value,unit:m.unit,status:'open',inRange:false,...extra};site.alerts.unshift(a);return a;}
 function settle(site,type,condition,value,now,created){const a=activeOf(site,type);if(condition){if(!a)created.push(raise(site,type,value,now));else if(a.inRange)a.inRange=false;}else if(a&&!a.inRange){a.inRange=true;a.inRangeAt=now;if(a.status==='acknowledged'){a.status='resolved';a.resolvedAt=now;}}}
 function evaluate(site,v,now){const out=[];
  settle(site,'turb_warn',v.turb>5,v.turb,now,out);settle(site,'turb_crit',v.turb>10,v.turb,now,out);
  settle(site,'conductivity_warn',v.conductivity>2800,v.conductivity,now,out);settle(site,'conductivity_crit',v.conductivity>4200,v.conductivity,now,out);
  settle(site,'temp_warn',v.temp>25,v.temp,now,out);settle(site,'battery_low',v.battery<=20,v.battery,now,out);settle(site,'battery_critical',v.battery<=10,v.battery,now,out);
  settle(site,'tank_full',v.filtered>=95||v.bache>=95,Math.max(v.filtered||0,v.bache||0),now,out);settle(site,'tank_low',v.first<=10||v.filtered<=10||v.bache<=10,Math.min(v.first||100,v.filtered||100,v.bache||100),now,out);
  if(site.cfg.labModule){settle(site,'lab_grade_out',(v.tdsOut??v.tds)>5,v.tdsOut??v.tds,now,out);settle(site,'resin_replace',(site.sim.truth.resin||100)<=20||(v.tdsOut??v.tds)>10,site.sim.truth.resin,now,out);}
  settle(site,'clogging',v.flow<7,v.flow,now,out);
  return out;
 }
 function batchRejected(site,batch,now){return raise(site,'batch_rejected',null,now,{batchId:batch.id,detail:batch.reason});}
 function setDisconnected(site,disconnected,now){const out=[];settle(site,'device_offline',disconnected,null,now,out);return out;}
 function raiseCommandAlert(site,type,cmdType,now){const a=activeOf(site,type);if(a)return null;return raise(site,type,null,now,{detail:cmdType});}
 function commandConfirmed(site,now){['cmd_failed','cmd_timeout'].forEach(t=>{const a=activeOf(site,t);if(a){a.inRange=true;a.inRangeAt=now;if(a.status==='acknowledged'){a.status='resolved';a.resolvedAt=now;}}});}
 function acknowledge(site,id,user,now){const a=site.alerts.find(x=>x.id===id);if(!a||a.status!=='open')return false;a.ackBy=user;a.ackAt=now;if(a.inRange){a.status='resolved';a.resolvedAt=now;}else a.status='acknowledged';return true;}
 const active=site=>site.alerts.filter(isActive),allCleared=site=>site.alerts.every(a=>a.status==='resolved'),metaOf=type=>META[type];
 return {evaluate,batchRejected,setDisconnected,raiseCommandAlert,commandConfirmed,acknowledge,active,allCleared,metaOf,isActive,raise};
})();
