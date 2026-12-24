/* REWATER — couche de données (prototype hors ligne).
   Toute la persistance passe par ce fichier : quand le backend/API SQL existera,
   seules ces fonctions changent. Aucun identifiant de base de données ne doit
   jamais être placé dans le JavaScript du navigateur. */
const API = (() => {
  const KEY = 'rewater.state.v1';
  const VERSION = 4;

  // Compte de démonstration UNIQUEMENT. La vraie validation (mot de passe haché)
  // se fera côté serveur.
  const DEMO_ACCOUNT = { email: 'admin@rewater.demo', password: 'rewater', name: 'Administrateur', client: 'Client de démonstration' };

  const DEFAULT_THR = { full: 95, low: 10, turbWarn: 5, turbCrit: 10, conductivityWarn: 2800, conductivityCrit: 4200, tdsWarn:500,tdsCrit:1000,battLow: 20 };
  function seedSites(now) {
    const mk = (id, name, city, type, o) => { o.tdsIn = Math.round(o.cond * MOCK_CONFIG.tdsFactor + 20); o.tds = o.lab ? Math.max(1, +(o.tdsIn * .02).toFixed(1)) : Math.round(o.tdsIn * .7); return ({
      id, name, city, type, address: '', active: true,
      cfg: { ...MOCK_CONFIG, disconnectTimeoutSec: 120, firstCapL:o.firstCap, filteredCapL:o.filteredCap, bacheCapL:o.bacheCap,
        labModule: !!o.lab, deviceId:'ESP32-'+id.toUpperCase(), connectionMode:'simulation', thr:{...DEFAULT_THR} },
      sim: { base:{tds:o.tds,turb:o.turb,conductivity:o.cond}, truth:{first:o.first,filtered:o.filtered,bache:o.bache,tdsIn:o.tdsIn,tdsOut:o.tds,tds:o.tds,conductivity:o.cond,turb:o.turb,temp:22,flow:14,total:o.total,battery:o.batt,valve:'A',draw:false,tdsRef:o.tds,resin: o.lab?86:100}, mode:{dirty:false,tdsHigh:false,tdsJump:false,warm:false,firstEmpty:false,rain:false,filteredFull:false,bacheFull:false,clogged:false,resinExhausted:false,lowBatt:false,criticalBatt:false,offline:!!o.offline,cmd:'normal'} },
      view:{lastReadingAt:o.offline?now-180000:0,first:o.first,filtered:o.filtered,bache:o.bache,tds:o.tds,tdsIn:o.tdsIn,tdsOut:o.tds,conductivity:o.cond,turb:o.turb,temp:22,flow:14,total:o.total,battery:o.batt,valve:{state:'A',at:now-3600000,source:'init'},deviceState:o.offline?'disconnected':'awake'},
      alerts:[],commands:[],events:[],batches:[],labSamples:[],filters:[],seq:0
    }); };
    const s1=mk('s1','Hôtel Les Jasmins','Alger','hotel',{firstCap:2000,filteredCap:1000,bacheCap:5000,first:64,filtered:62,bache:48,tds:180,cond:360,turb:1.2,total:12480,batt:88});
    const s2=mk('s2','Hôtel El Bahia','Oran','hotel',{firstCap:2500,filteredCap:1200,bacheCap:6000,first:70,filtered:71,bache:55,tds:240,cond:480,turb:1.4,total:8310,batt:74});
    const s3=mk('s3','Laboratoire Atlas','Blida','laboratory',{firstCap:1500,filteredCap:800,bacheCap:3000,first:54,filtered:66,bache:60,tds:3,cond:6,turb:0.8,total:20950,batt:91,lab:true});
    const s4=mk('s4','Hôtel du Parc','Sétif','hotel',{firstCap:1800,filteredCap:600,bacheCap:3000,first:44,filtered:38,bache:42,tds:160,cond:320,turb:0.9,total:3120,batt:63,offline:true});
    const sites = {s1,s2,s3,s4};
    seedMockActivity(sites, now);
    return sites;
  }

  /* ── Activité fictive : alertes et lots passés, pour que les écrans ne soient pas vides ── */
  const H = 3600000, D = 24 * H;
  const META = {
    turb_warn:['quality','warning','NTU'], turb_crit:['quality','critical','NTU'],
    conductivity_warn:['quality','warning','µS/cm'], temp_warn:['quality','warning','°C'],
    batch_rejected:['valve','warning',''], clogging:['consumables','warning','L/min'],
    consumable_due:['consumables','info','%'], battery_low:['device','warning','%'],
    battery_critical:['device','critical','%'], device_offline:['device','warning',''],
    cmd_timeout:['device','warning',''], tank_full:['device','warning','%'], tank_low:['device','info','%'],
    lab_grade_out:['quality','warning','ppm'], resin_replace:['consumables','warning','%'], lab_no_recent:['quality','info','']
  };
  /* [type, il y a (ms), valeur, état, détail/lot, durée avant retour dans la plage (ms)] — 'open' = revenue dans la plage, en attente d'acquittement */
  const MOCK_ALERTS = {
    s1: [['turb_warn',35*60000,6.1,'open'],['consumable_due',2*H,9,'open','Cartouche'],['tank_full',5*H,96,'resolved'],
         ['batch_rejected',26*H,null,'resolved','S1-B0004'],['temp_warn',2*D,26.3,'resolved'],['battery_low',4*D,19,'resolved']],
    s2: [['turb_crit',12*60000,10.8,'open'],['clogging',70*60000,6.2,'open'],['conductivity_warn',3*H,3020,'resolved'],
         ['battery_low',D,19,'resolved'],['cmd_timeout',2*D,null,'resolved','STOP'],['tank_low',4*D,9,'resolved']],
    s3: [['lab_grade_out',20*60000,6.2,'open'],['lab_grade_out',6*H,7.4,'resolved'],['resin_replace',2*D,18,'resolved'],['lab_no_recent',5*D,null,'resolved']],
    s4: [['battery_critical',2*D,9,'resolved'],['battery_low',3*D,19,'resolved'],['device_offline',5*D,null,'resolved']]
  };
  /* [rejeté ?, motif] pour les lots, du plus ancien au plus récent */
  const MOCK_BATCHES = {
    s1: [0,0,0,'turbidity',0,0], s2: [0,0,'conductivity',0,0,0], s3: [0,0,0,0,0,0], s4: [0,0,0,0,0,0]
  };
  /* [type, il y a, état, motif] du plus ancien au plus récent ; [il y a, motifs] pour les arrêts locaux */
  const MOCK_COMMANDS = {
    s1: [['STOP', 27*H, 'confirmed'], ['RESUME', 26*H, 'confirmed'], ['RESUME', 4*H + 40*60000, 'confirmed']],
    s2: [['STOP', 2*D, 'timeout'], ['STOP', 2*D - 5*60000, 'confirmed'], ['RESUME', 2*D - 3*H, 'confirmed']],
    s3: [['STOP', 3*D, 'confirmed'], ['RESUME', 3*D - 2*H, 'confirmed']],
    s4: [['STOP', 6*D, 'confirmed'], ['RESUME', 5*D + 20*H, 'failed', 'relay_fault'], ['RESUME', 5*D + 19*H, 'confirmed']]
  };
  const MOCK_EVENTS = { s1: [[5*H, ['tank_full']]], s2: [[D + 6*H, ['tank_full']]], s3: [], s4: [[4*D, ['turbidity']]] };
  function seedMockActivity(sites, now) {
    Object.values(sites).forEach(site => {
      const plan = MOCK_BATCHES[site.id] || [];
      const n = plan.length, gap = 9 * H;
      for (let i = 0; i < n; i++) {                       // du plus ancien au plus récent
        const end = now - (n - 1 - i) * gap - (site.sim.mode.offline ? 5 * H : 20 * 60000);
        const bad = plan[i];
        site.batches.unshift({ id: site.id.toUpperCase() + '-B' + String(i + 1).padStart(4, '0'), siteId: site.id,
          start: end - 70 * 60000, end, volume: 100, outcome: bad ? 'rejected' : 'delivered', reason: bad || null,
          retry: bad ? 1 : 0, minTurb: bad ? 5.2 : 0.9, maxTurb: bad ? 7.4 : 1.6, minConductivity: site.sim.base.conductivity * .96,
          maxConductivity: bad === 'conductivity' ? 2950 : site.sim.base.conductivity * 1.06, labSampleId: null });
      }
      /* commandes vanne passées et arrêts locaux signalés par l'ESP32 */
      (MOCK_COMMANDS[site.id] || []).forEach(([type, ago, status, reason]) => {
        site.commands.unshift({ id: 'c' + (++site.seq), type, sentAt: now - ago, status, ...(reason ? { reason } : {}) });
      });
      (MOCK_EVENTS[site.id] || []).forEach(([ago, reasons]) => {
        site.events.unshift({ id: 'e' + (++site.seq), kind: 'local_stop', at: now - ago, reasons, synced: true });
      });
      const list = (MOCK_ALERTS[site.id] || []).slice().sort((a, b) => b[1] - a[1]);   // plus ancien d'abord → ids croissants
      list.forEach(([type, ago, value, status, detail]) => {
        const m = META[type], at = now - ago, back = at + Math.min(ago * .4, 40 * 60000);
        const a = { id: `${site.id}-${String(++site.seq).padStart(4, '0')}`, siteId: site.id, type, cat: m[0], sev: m[1], at, value, unit: m[2],
          status, inRange: true, inRangeAt: back };
        if (detail) { a.detail = detail; if (/^S\d+-B/.test(detail)) a.batchId = detail; }
        if (status === 'resolved') Object.assign(a, { ackBy: DEMO_ACCOUNT.name, ackAt: back + 4 * 60000, resolvedAt: back + 4 * 60000 });
        site.alerts.unshift(a);
      });
    });
  }

  function fresh() {
    const now = Date.now();
    return { v: VERSION, lang: 'fr', sound: true, session: null, lastSite: null, sites: seedSites(now) };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && s.v === VERSION && s.sites) return s;
        if (s && s.sites) { const migrated=fresh(); migrated.lang=s.lang==='ar'?'ar':'fr'; migrated.sound=s.sound!==false; migrated.session=s.session||null; return migrated; }
      }
    } catch (e) { /* stockage indisponible : on repart d'un état neuf */ }
    return fresh();
  }
  function save(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignoré */ }
  }
  function reset(state) {
    const keep = { lang: state.lang, sound: state.sound, session: state.session };
    const f = fresh();
    Object.assign(state, f, keep);
    save(state);
  }

  async function login(email, password) {
    await new Promise(r => setTimeout(r, 250));
    if (String(email).trim().toLowerCase() === DEMO_ACCOUNT.email && password === DEMO_ACCOUNT.password) {
      return { email: DEMO_ACCOUNT.email, name: DEMO_ACCOUNT.name, client: DEMO_ACCOUNT.client, at: Date.now() };
    }
    const err = new Error('invalid'); err.code = 'invalid'; throw err;
  }

  return { load, save, reset, login, DEMO_ACCOUNT, DEFAULT_THR };
})();
