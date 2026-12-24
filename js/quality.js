/* Sensor operating evaluation is deliberately separate from laboratory compliance. */
const Quality = (() => {
 const LIMITS = { turbidity:5, conductivity:2800, temperature:25, labGradeTdsPpm:MOCK_CONFIG.labGradeTdsPpm };
 function assess(view, fresh, labSample) {
   if (!fresh) return {operating:'na',lab:labSample?'compliant':'none',overall:'na'};
   const operating = Number.isFinite(view.turb) && Number.isFinite(view.conductivity)
     ? (view.turb <= LIMITS.turbidity && view.conductivity <= LIMITS.conductivity ? 'within' : 'out') : 'na';
   let lab='none';
   if (labSample) lab=labSample.verdict==='compliant'?'compliant':'noncompliant';
   return {operating,lab,overall:operating};
 }
 function labVerdict(results) {
   const entered=Object.entries(results||{}).filter(([,v])=>v!==''&&v!==null&&v!==undefined);
   const failed=entered.filter(([id,value])=>{
     const p=LIMITS_CATALOGUE.lab.find(x=>x.id===id); if(!p)return false;
     const n=Number(value); return (p.max!==undefined&&n>p.max)||(p.min!==undefined&&n<p.min);
   });
   return {verdict:failed.length?'non-compliant':'compliant',entered:entered.length,failed:failed.map(x=>x[0])};
 }
 return {assess,LIMITS,labVerdict};
})();
