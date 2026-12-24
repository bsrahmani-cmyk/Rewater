/* REWATER — interface : Connexion, Sites, Tableau de bord, Alertes. */
(function () {
  'use strict';
  const { t, fmtTime, fmtDateTime, ago, num } = I18N;
  const state = API.load();
  I18N.setLang(state.lang);

  const $app = document.getElementById('app');
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);
  const sites = () => Object.values(state.sites).filter(s => s.active);
  const save = () => API.save(state);

  /* ───────────── icônes ───────────── */
  const ic = {
    sites: '<path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    dash: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/><circle cx="12" cy="17" r="1"/>',
    bell: '<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>',
    out: '<path d="M9 4H5v16h4"/><path d="M16 8l4 4-4 4M20 12H9"/>',
    on: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
    off: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9.5l4 5M21 9.5l-4 5"/>',
    warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    batch: '<path d="M7 3h10v3l-1.5 2v11a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V8L7 6z"/><path d="M8.5 13h7"/>',
    history: '<path d="M4 5v5h5"/><path d="M4.6 14a8 8 0 1 0 1-5.6L4 10"/><path d="M12 8v4l3 2"/>',
    tools: '<path d="M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    wifi: '<path d="M3 9a14 14 0 0 1 18 0M6 12.5a9 9 0 0 1 12 0M9 16a4.5 4.5 0 0 1 6 0"/><circle cx="12" cy="19" r="1"/>'
  };
  const icon = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true">${ic[n]}</svg>`;

  /* ───────────── son & notifications ───────────── */
  let ac = null;
  document.addEventListener('click', () => {
    try {
      if (!ac && window.AudioContext) ac = new AudioContext();
      if (ac && ac.state === 'suspended') ac.resume();
    } catch (e) { /* audio indisponible */ }
  });
  function beep(sev) {
    if (!state.sound || !ac || ac.state !== 'running') return;
    try {
      let t0 = ac.currentTime + 0.02;
      const n = sev === 'critical' ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.value = sev === 'critical' ? 988 : 784;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
        o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + 0.22);
        t0 += 0.28;
      }
    } catch (e) { /* ignoré */ }
  }
  function toast(msg, kind = 'info', ms = 5000) {
    const box = document.getElementById('toasts'); if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + kind; el.textContent = msg;
    while (box.children.length >= 3) box.firstChild.remove();
    box.appendChild(el);
    setTimeout(() => el.remove(), kind === 'bad' ? Math.max(ms, 8000) : ms);
  }
  function notifyNew(site, list) {
    list.filter(a => a.sev !== 'info').forEach(a => {
      const label = t('alert.' + a.type);
      toast(t('toast.newalert', { type: label, site: site.name }), a.sev === 'critical' ? 'bad' : 'warn');
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        try { new Notification('REWATER — ' + site.name, { body: label }); } catch (e) { /* ignoré */ }
      }
    });
    const worst = list.find(a => a.sev === 'critical') || list.find(a => a.sev === 'warning');
    if (worst) beep(worst.sev);
  }

  /* ───────────── logique métier ───────────── */
  const skewOf = site => Sim.rt(site.id).skew;
  const elapsed = (site, now) => (site.view.lastReadingAt ? now + skewOf(site) - site.view.lastReadingAt : Infinity);
  const isConnected = (site, now = Date.now()) => site.view.deviceState === 'sleeping' ? (now - (site.view.lastReadingAt || now) <= (MOCK_CONFIG.sleepCheckInMin * 60 + MOCK_CONFIG.wakeGraceSec) * 1000) : elapsed(site, now) <= (site.cfg.disconnectTimeoutSec || MOCK_CONFIG.disconnectDelaySec) * 1000;
  const lastCmd = site => site.commands[0];

  function onReading(site, msg) {
    const v = site.view, R = Sim.rt(site.id);
    Object.assign(v, { lastReadingAt: msg.t, first:msg.first, filtered: msg.filtered, bache: msg.bache, tds: msg.tds, tdsIn:msg.tdsIn, tdsOut:msg.tdsOut, conductivity:msg.conductivity, turb: msg.turb, temp:msg.temp, flow: msg.flow, total: msg.total, battery: msg.battery, tdsRef: msg.tdsRef, deviceState:'awake' });
    R.skew = 0;
    let localSource = null;
    msg.events.forEach(ev => {
      if (ev.kind === 'batch_rejected') {
        const batch = site.batches.find(b => b.id === ev.batchId);
        if (batch) { const alert = Alerts.batchRejected(site, batch, ev.at); if (alert) notifyNew(site, [alert]); }
        if (Sim.rt(site.id).retries >= (site.cfg.retryLimit||MOCK_CONFIG.retryLimit)) { const alert = Alerts.raise(site, 'retry_limit', null, ev.at); if (alert) notifyNew(site, [alert]); }
      }
      const synced = msg.t - ev.at > 5000;
      site.events.unshift({ id: 'e' + (++site.seq), kind: 'local_stop', at: ev.at, reasons: ev.reasons, synced });
      localSource = ev;
    });
    const pending = lastCmd(site) && lastCmd(site).status === 'pending';
    if (!pending && (msg.valve !== v.valve.state || localSource)) {
      v.valve = { state: msg.valve, at: msg.t, source: localSource ? 'local' : 'report', reasons: localSource ? localSource.reasons : undefined };
    }
    Sim.pushHist(site, msg);
    return Alerts.evaluate(site, v, msg.t);
  }

  function sendCommand(site, type) {
    const now = Date.now();
    const cmd = { id: 'c' + (++site.seq), type, sentAt: now, status: 'pending' };
    site.commands.unshift(cmd);
    if (site.view.deviceState === 'sleeping' && isConnected(site, now)) {
      cmd.status = 'queued';
      toast(ui('Commande en attente du réveil de l’appareil.','الأمر في انتظار استيقاظ الجهاز.'),'info');
    } else if (!isConnected(site, now)) {
      cmd.status = 'undelivered';
      toast(t('toast.undelivered'), 'bad');
    } else {
      Sim.deliver(site, cmd, now);
      toast(t(type === 'STOP' ? 'toast.stop.sent' : 'toast.resume.sent'), 'info');
    }
    save(); updateAll();
  }
  function onResponse(site, resp, now) {
    const cmd = site.commands.find(c => c.id === resp.cmdId); if (!cmd) return;
    cmd.respondedAt = resp.t;
    if (resp.ok) {
      cmd.status = 'confirmed';
      site.view.valve = { state: resp.valve, at: resp.t, source: 'command' };
      Alerts.commandConfirmed(site, now);
      toast(t(cmd.type === 'STOP' ? 'toast.stop.ok' : 'toast.resume.ok'), 'good');
    } else if (resp.refused) {
      cmd.status = 'refused'; cmd.reason = resp.reason;
      site.view.valve = { state: resp.valve, at: resp.t, source: 'report' };
      toast(t('toast.cmd.refused'), 'warn');
    } else {
      cmd.status = 'failed'; cmd.reason = resp.reason;
      const a = Alerts.raiseCommandAlert(site, 'cmd_failed', cmd.type, now);
      toast(t('toast.cmd.failed'), 'bad');
      if (a) notifyNew(site, [a]);
    }
    save();
  }
  function checkCommandTimeouts(site, now) {
    const c = lastCmd(site);
    if (c && c.status === 'pending' && now - c.sentAt > Sim.CMD_TIMEOUT_MS) {
      c.status = 'timeout';
      const a = Alerts.raiseCommandAlert(site, 'cmd_timeout', c.type, now);
      toast(t('toast.cmd.timeout'), 'bad');
      if (a) notifyNew(site, [a]);
      save();
    }
  }

  function valveInfo(site) {
    const v = site.view.valve, c = lastCmd(site);
    const lastState = t(v.state === 'A' ? 'valve.pathA' : v.state === 'B' ? 'valve.pathB' : v.state === 'stopped' ? 'valve.stopped' : 'valve.unknown');
    if (c && c.status === 'pending') return { kind: 'pending', label: t('valve.pending'), detail: t('valve.d.pending', { cmd: c.type, time: fmtTime(c.sentAt) }) };
    if (c && c.status === 'failed') return { kind: 'failed', label: t('valve.failed'), detail: t('valve.d.failed', { cmd: c.type, reason: t('reason.' + (c.reason || 'relay_fault')), last: lastState }) };
    if (c && c.status === 'refused') return { kind: 'refused', label: t('valve.refused'), detail: t('valve.d.refused', { cmd: c.type, reason: t('reason.' + (c.reason || 'local_safety')), last: lastState }) };
    if (c && c.status === 'timeout' && v.at <= c.sentAt) return { kind: 'timeout', label: t('valve.timeout'), detail: t('valve.d.timeout', { cmd: c.type, last: lastState }) };
    if (c && c.status === 'undelivered' && v.at <= c.sentAt) return { kind: 'unknown', label: t('valve.unknown'), detail: t('valve.d.undelivered', { cmd: c.type }) };
    const label = lastState;
    let detail;
    if (v.source === 'local' && v.state === 'stopped') detail = t('valve.d.local', { reasons: (v.reasons || []).map(r => t('reason.' + r)).join(', ') || '—' });
    else detail = t('valve.d.confirmed', { time: fmtTime(v.at) });
    if (!isConnected(site)) detail = t('valve.d.stale') + ' ' + detail;
    return { kind: v.state, label, detail };
  }
  function controls(site) {
    const info = valveInfo(site), conn = isConnected(site), st = site.view.valve.state;
    const pending = info.kind === 'pending';
    const act = Alerts.active(site);
    const res = { stop: !pending && st !== 'stopped' && st !== 'B', resume: false, note: '' };
    if (pending) res.note = t('resume.pending');
    else if (st === 'A') res.note = (info.kind === 'timeout' || info.kind === 'unknown') ? t('resume.unknown') : t('resume.open');
    else if (site.view.deviceState === 'sleeping') res.note = ui('RESUME disponible au réveil de l’appareil.','يتاح الاستئناف بعد استيقاظ الجهاز.');
    else if (!conn) res.note = t('resume.offline');
    else if (act.length) {
      const list = act.slice(0, 3).map(a => `${t('alert.' + a.type)} (${t('st.' + a.status)})`).join(', ') + (act.length > 3 ? '…' : '');
      res.note = t('resume.need') + ' ' + t('resume.blocked', { n: act.length, list });
    } else { res.resume = true; res.note = t('resume.ready'); }
    return res;
  }

  function siteStatus(site) {
    if (!site.active) return 'inactive';
    if (site.view.deviceState === 'sleeping') return 'sleeping';
    if (!isConnected(site)) return 'disconnected';
    const act = Alerts.active(site);
    if (act.some(a => a.sev === 'critical')) return 'critical';
    if (act.some(a => a.sev === 'warning')) return 'warning';
    return 'ok';
  }

  /* ───────────── boucle de simulation ───────────── */
  let lastSave = 0;
  function tick() {
    const now = Date.now();
    sites().forEach(site => {
      const R = Sim.rt(site.id);
      let created = [];
      if (now - R.lastStep >= Sim.STEP_MS) {
        R.lastStep = now;
        Sim.stepDevice(site, now);
        const msg = Sim.emit(site, now);
        if (msg) created = created.concat(onReading(site, msg));
      }
      if(site.view.deviceState==='awake'){const queued=site.commands.filter(c=>c.status==='queued');queued.forEach(c=>{c.status='pending';c.sentAt=now;Sim.deliver(site,c,now);});}
      Sim.pump(site, now).forEach(r => onResponse(site, r, now));
      checkCommandTimeouts(site, now);
      created = created.concat(Alerts.setDisconnected(site, !isConnected(site, now), now));
      if (created.length && state.session) notifyNew(site, created);
    });
    if (now - lastSave > 5000) { lastSave = now; save(); }
    updateAll();
  }

  /* ───────────── routage ───────────── */
  let route = { name: 'login' };
  let shellBuilt = false;
  function parse() {
    const h = location.hash.replace(/^#\/?/, '');
    const p = h.split('/');
    if (p[0] === 'site' && p[1] && state.sites[p[1]]) return { name: 'dashboard', id: p[1] };
    if (p[0] === 'alerts') return { name: 'alerts' };
    if (p[0] === 'batches') return { name: 'batches' };
    if (p[0] === 'history') return { name: 'history' };
    if (p[0] === 'maintenance') return { name: 'maintenance' };
    if (p[0] === 'settings') return { name: 'settings' };
    if (p[0] === 'sites') return { name: 'sites' };
    return { name: state.session ? 'sites' : 'login' };
  }
  function render() {
    route = parse();
    if (!state.session && route.name !== 'login') { route = { name: 'login' }; }
    if (state.session && location.hash.replace('#/', '') === 'login') { location.hash = '#/sites'; return; }
    if (route.name === 'login') { shellBuilt = false; renderLogin(); return; }
    if (!shellBuilt) buildShell();
    if (route.name === 'dashboard') state.lastSite = route.id;
    renderView();
    document.querySelectorAll('[data-nav]').forEach(a => {
      const on = a.dataset.nav === route.name;
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);

  /* ───────────── connexion ───────────── */
  function langSwitch() {
    const l = I18N.getLang();
    return `<div class="lang" role="group" aria-label="${esc(t('footer.lang'))}">
      <button type="button" data-act="lang" data-lang="fr" aria-pressed="${l === 'fr'}">FR</button>
      <button type="button" data-act="lang" data-lang="ar" aria-pressed="${l === 'ar'}" lang="ar">عربي</button></div>`;
  }
  function npText() {
    return `<strong>${esc(ui('On donne une nouvelle vie à l’eau','نمنح الماء حياة جديدة'))}</strong><span class="sep">·</span><span class="np-sub">${esc(ui('Tout usage de boisson exige une confirmation de laboratoire.','يتطلب الاستخدام للشرب تأكيدًا مخبريًا.'))}</span>`;
  }

  function renderLogin() {
    $app.innerHTML = `
      <div class="login-page">
        <div class="login-top">${langSwitch()}</div>
        <div class="login-card">
          <img class="login-logo" src="assets/logo.png" alt="REWATER" width="260">
          <h1>${esc(t('login.title'))}</h1>
          <p class="muted">${esc(t('login.sub'))}</p>
          <form id="loginForm" novalidate>
            <label for="em">${esc(t('login.email'))}</label>
            <input id="em" name="email" type="email" autocomplete="username" value="" required>
            <label for="pw">${esc(t('login.password'))}</label>
            <input id="pw" name="password" type="password" autocomplete="current-password" required>
            <p class="form-err" id="loginErr" role="alert" hidden></p>
            <button class="btn primary block" type="submit">${esc(t('login.submit'))}</button>
          </form>
          <div class="demo-box">
            <strong>${esc(t('login.demo'))}</strong>
            <code dir="ltr">${esc(API.DEMO_ACCOUNT.email)}</code> · <code dir="ltr">${esc(API.DEMO_ACCOUNT.password)}</code>
            <button type="button" class="link" data-act="fill-demo">↳ OK</button>
            <p class="muted small">${esc(t('login.demo.note'))}</p>
          </div>
        </div>
        <div class="np-strip login-np">${npText()}</div>
      </div>
      <div id="toasts" aria-live="polite"></div>`;
    const f = document.getElementById('loginForm');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const err = document.getElementById('loginErr');
      const email = f.email.value, pw = f.password.value;
      if (!email.trim() || !pw) { err.textContent = t('login.err.required'); err.hidden = false; return; }
      try {
        state.session = await API.login(email, pw);
        err.hidden = true; save();
        location.hash = '#/sites'; render();
      } catch (x) { err.textContent = t('login.err.invalid'); err.hidden = false; f.password.select(); }
    });
    document.getElementById('em').focus();
  }

  /* ───────────── coque (menu + barre) ───────────── */
  function buildShell() {
    shellBuilt = true;
    const target = state.lastSite && state.sites[state.lastSite] ? state.lastSite : 's1';
    $app.innerHTML = `
      <div class="shell">
        <aside class="side">
          <a class="brand" href="#/sites"><img src="assets/logo.png" alt="REWATER" width="168"></a>
          <nav aria-label="${esc(t('nav.menu'))}">
            <a class="nav-i" data-nav="sites" href="#/sites">${icon('sites')}<span>${esc(t('nav.sites'))}</span></a>
            <a class="nav-i" data-nav="dashboard" data-k="navdash" href="#/site/${target}">${icon('dash')}<span>${esc(t('nav.dashboard'))}</span></a>
            <a class="nav-i" data-nav="batches" href="#/batches">${icon('batch')}<span>${ui('Lots','الدفعات')}</span></a>
            <a class="nav-i" data-nav="alerts" href="#/alerts">${icon('bell')}<span>${esc(t('nav.alerts'))}</span><b class="count" data-k="navcount" hidden></b></a>
            <a class="nav-i" data-nav="history" href="#/history">${icon('history')}<span>${ui('Historique','السجل')}</span></a>
            <a class="nav-i" data-nav="maintenance" href="#/maintenance">${icon('tools')}<span>${ui('Maintenance','الصيانة')}</span></a>
            <a class="nav-i" data-nav="settings" href="#/settings">${icon('gear')}<span>${ui('Paramètres','الإعدادات')}</span></a>
          </nav>
          <div class="side-foot">
            <div class="who"><strong>${esc(state.session.client)}</strong><span class="muted small" dir="ltr">${esc(state.session.email)}</span></div>
            <button class="btn ghost block" type="button" data-act="logout">${icon('out')}<span>${esc(t('nav.logout'))}</span></button>
          </div>
        </aside>
        <div class="main-col">
          <div class="np-strip">${npText()}</div>
          <header class="top">
            <span class="chip demo">${esc(t('demo.badge'))}</span>
            <span class="net" data-k="net"></span>
            <span class="grow"></span>
            <button type="button" class="btn ghost sm" data-k="notif" data-act="notif" hidden>${icon('bell')}<span>${esc(t('notif.enable'))}</span></button>
            <button type="button" class="icon-btn" data-act="sound" data-k="sound"></button>
            ${langSwitch()}
          </header>
          <div id="banner"></div>
          <main id="view" tabindex="-1"></main>
        </div>
      </div>
      <div id="toasts" aria-live="polite"></div>
      <dialog id="dlg" aria-labelledby="dlgT">
        <form method="dialog">
          <h3 id="dlgT">${esc(t('stop.confirm.title'))}</h3>
          <p>${esc(t('stop.confirm.body'))}</p>
          <div class="dlg-btns">
            <button class="btn ghost" value="cancel">${esc(t('btn.cancel'))}</button>
            <button class="btn stop" value="ok" data-k="dlgok">${esc(t('btn.sendstop'))}</button>
          </div>
        </form>
      </dialog>`;
    updateShell();
  }
  function updateShell() {
    const root = $app; if (!root.querySelector('.shell')) return;
    const net = root.querySelector('[data-k="net"]');
    const on = navigator.onLine;
    net.className = 'net ' + (on ? 'on' : 'off');
    net.innerHTML = `${icon('wifi')}<span>${esc(t(on ? 'net.online' : 'net.offline'))}</span>`;
    const sb = root.querySelector('[data-k="sound"]');
    sb.innerHTML = icon(state.sound ? 'on' : 'off');
    sb.setAttribute('aria-label', t(state.sound ? 'sound.on' : 'sound.off'));
    sb.title = t(state.sound ? 'sound.on' : 'sound.off');
    const nb = root.querySelector('[data-k="notif"]');
    nb.hidden = !('Notification' in window) || Notification.permission !== 'default';
    // compteur d'alertes ouvertes (non acquittées)
    const nOpen = sites().reduce((n, s) => n + s.alerts.filter(a => a.status === 'open').length, 0);
    const cnt = root.querySelector('[data-k="navcount"]');
    cnt.hidden = !nOpen; cnt.textContent = nOpen;
    // bannière
    const open = [];
    sites().forEach(s => s.alerts.forEach(a => { if (a.status === 'open' && a.sev !== 'info') open.push({ s, a }); }));
    open.sort((x, y) => y.a.at - x.a.at);
    const bn = document.getElementById('banner');
    const sig = open.length ? open.length + '|' + open[0].a.id + '|' + I18N.getLang() + '|' + (open.some(o => o.a.sev === 'critical') ? 'c' : 'w') : '';
    if (bn.dataset.sig !== sig) {
      bn.dataset.sig = sig;
      bn.innerHTML = open.length ? `<div class="banner ${open.some(o => o.a.sev === 'critical') ? 'crit' : 'warn'}" role="alert">
        ${icon('warn')}<span>${esc(t('banner.open', { n: open.length, type: t('alert.' + open[0].a.type), site: open[0].s.name }))}</span>
        <a class="btn sm light" href="#/alerts">${esc(t('banner.view'))}</a></div>` : '';
    }
  }

  function renderView() {
    const v = document.getElementById('view');
    v.dataset.sig = '';
    if (route.name === 'sites') renderSites(v);
    else if (route.name === 'dashboard') renderDashboard(v);
    else if (route.name === 'alerts') renderAlerts(v);
    else if (route.name === 'batches') renderBatches(v);
    else if (route.name === 'history') renderHistory(v);
    else if (route.name === 'maintenance') renderMaintenance(v);
    else if (route.name === 'settings') renderSettings(v);
    updateAll();
  }
  function updateAll() {
    updateShell();
    if (route.name === 'sites') updateSites();
    else if (route.name === 'dashboard') updateDashboard();
    else if (route.name === 'alerts') updateAlerts();
    else if (route.name === 'batches') updateBatches();
    else if (route.name === 'history') updateHistory();
    else if (route.name === 'maintenance') updateMaintenance();
  }
  const refs = root => {
    const o = {};
    root.querySelectorAll('[data-k]').forEach(el => { o[el.dataset.k] = el; });
    return o;
  };
  function setHTML(el, html) { if (el.dataset.sig !== html) { el.dataset.sig = html; el.innerHTML = html; } }

  /* ───────────── écran Sites ───────────── */
  function levelBar(label, k) {
    return `<div class="lv"><span class="lv-l">${esc(label)}</span><span class="lv-bar"><i data-k="${k}-bar"></i></span><b data-k="${k}-pct"></b></div>`;
  }
  function renderSites(v) {
    const list = sites();
    v.innerHTML = `
      <div class="page-head"><div><h2>${esc(t('sites.title'))}</h2><p class="muted">${esc(t('sites.count', { n: list.length }))}</p></div></div>
      <details class="card"><summary><b>${ui('Ajouter un site','إضافة موقع')}</b></summary><form id="addSiteForm" class="form-grid"><label>${ui('Nom','الاسم')}<input name="name" required></label><label>${ui('Ville','المدينة')}<input name="city" required></label><label>${ui('Adresse / contact','العنوان / جهة الاتصال')}<input name="address"></label><label>${ui('Type','النوع')}<select name="type"><option value="hotel">Hôtel</option><option value="laboratory">Laboratoire</option></select></label><label>${ui('Capacité premier réservoir (L)','سعة الخزان الأول (لتر)')}<input name="firstCapL" type="number" min="1" value="2000"></label><label>${ui('Capacité réservoir filtré (L)','سعة الخزان المصفّى (لتر)')}<input name="filteredCapL" type="number" min="1" value="1000"></label><label>${ui('Capacité bâche à eau (L)','سعة حوض المياه (لتر)')}<input name="bacheCapL" type="number" min="1" value="5000"></label><label>${ui('Module laboratoire','وحدة المختبر')}<select name="labModule"><option value="no">Non</option><option value="yes">Oui</option></select></label><label>${ui('ID appareil','معرّف الجهاز')}<input name="deviceId"></label><button class="btn primary" type="submit">${ui('Créer le site','إنشاء الموقع')}</button></form></details>
      <label class="site-type-filter">${ui("Type de site","نوع الموقع")}<select id="siteTypeFilter"><option value="all">${ui("Tous","الكل")}</option><option value="hotel">Hôtel</option><option value="laboratory">Laboratoire</option></select></label><div class="site-grid">${list.map(s => `
        <a class="card site-card" href="#/site/${s.id}" data-site="${s.id}" aria-label="${esc(s.name)} — ${esc(t('sites.open'))}">
          <div class="sc-top"><div><h3>${esc(s.name)}</h3><span class="muted">${esc(s.city)} · ${esc(s.type==='laboratory'?'Laboratoire':'Hôtel')}</span></div><span class="status" data-k="status"></span></div>
          <div class="sc-levels">${levelBar(ui('Premier réservoir','الخزان الأول'), 'i')}${levelBar(t('gauge.filtered.short'), 'f')}${levelBar(t('gauge.bache'), 'b')}</div>
          <dl class="sc-meta">
            <div><dt>${esc(t('sites.last'))}</dt><dd data-k="last"></dd></div>
            <div><dt>${esc(t('sites.alerts'))}</dt><dd data-k="alerts"></dd></div>
          </dl>
        </a>`).join('')}</div>`;
  }
  function updateSites() {
    const now = Date.now();
    document.querySelectorAll('.site-card').forEach(card => {
      const s = state.sites[card.dataset.site], r = refs(card), st = siteStatus(s), conn = isConnected(s, now);
      const filter = (document.getElementById('siteTypeFilter') || {}).value || 'all';
      card.hidden = filter !== 'all' && s.type !== filter;
      r.status.className = 'status st-' + st; r.status.textContent = t('status.' + st);
      card.classList.toggle('is-stale', !conn || s.view.deviceState === 'sleeping');
      r['i-bar'].style.width = (s.view.first||s.sim.truth.first).toFixed(1) + '%'; r['i-pct'].textContent = Math.round(s.view.first||s.sim.truth.first) + ' %';
      r['f-bar'].style.width = s.view.filtered.toFixed(1) + '%'; r['f-pct'].textContent = Math.round(s.view.filtered) + ' %';
      r['b-bar'].style.width = s.view.bache.toFixed(1) + '%'; r['b-pct'].textContent = Math.round(s.view.bache) + ' %';
      const act = Alerts.active(s), open = act.filter(a => a.status === 'open').length;
      r.last.textContent = s.view.lastReadingAt ? `${s.view.deviceState === 'sleeping' ? ui('Dernières valeurs connues · ','آخر القيم المعروفة · ') : ''}${fmtTime(s.view.lastReadingAt)} · ${ago(elapsed(s, now))}` : t('ago.never');
      r.alerts.innerHTML = act.length ? `<b class="al-n ${open ? 'has-open' : ''}">${act.length}</b>${open ? `<span class="muted small"> (${esc(t('st.open'))} : ${open})</span>` : ''}` : `<span class="muted">${esc(t('sites.none'))}</span>`;
    });
  }

  /* ───────────── tableau de bord ───────────── */
  let chartTab = 'tds';
  function gaugeCard(key, title, thr) {
    return `<section class="card gauge" data-g="${key}">
      <header class="card-h"><h3>${esc(title)}</h3><span class="chip" data-k="${key}-state"></span></header>
      <div class="g-wrap">${Charts.gaugeSVG([thr.low, thr.full])}
        <div class="g-read" dir="ltr"><span class="g-pct" data-k="${key}-pct">–</span><span class="g-unit">%</span></div></div>
      <p class="g-vol" data-k="${key}-vol"></p>
      <p class="muted small">${esc(t('gauge.thr', { low: thr.low, full: thr.full }))}</p>
    </section>`;
  }
  function renderDashboard(v) {
    const s = state.sites[route.id], thr = s.cfg.thr;
    Sim.seedHistory(s, Date.now());
    v.innerHTML = `
      <div class="dash is-stale-host" data-site="${s.id}">
        <div class="page-head">
          <div>
            <a class="back" href="#/sites">${icon('back')}<span>${esc(t('dash.back'))}</span></a>
            <h2>${esc(s.name)} <span class="muted city">· ${esc(s.city)}</span></h2>
          </div>
          <div class="head-badges">
            <span class="chip sim">${esc(t('dash.mode'))}</span>
            <span class="conn" data-k="conn"><i class="dot"></i><b data-k="connT"></b></span>
            <span class="muted small" data-k="last"></span>
          </div>
        </div>
        <p class="frozen" data-k="frozen" hidden></p>

        <div class="grid4">
          ${gaugeCard('i', ui('Premier réservoir','الخزان الأول'), thr)}
          ${gaugeCard('f', t('gauge.filtered.short'), thr)}
          ${gaugeCard('b', t('gauge.bache'), thr)}
          <section class="card valve" data-k="valveCard">
            <header class="card-h"><h3>${esc(t('valve.title'))}</h3></header>
            <div class="valve-state"><span class="vbadge" data-k="vbadge"></span></div>
            <p class="v-detail muted" data-k="vdetail" aria-live="polite"></p>
            <div class="v-btns">
              <button type="button" class="btn stop big" data-act="stop" data-k="stopBtn"><b>${esc(t('btn.stop'))}</b><span>${esc(t('btn.stop.sub'))}</span></button>
              <button type="button" class="btn resume big" data-act="resume" data-k="resumeBtn"><b>${esc(t('btn.resume'))}</b><span>${esc(t('btn.resume.sub'))}</span></button>
            </div>
            <p class="v-note" data-k="vnote"></p>
          </section>
        </div>

        <div class="grid3 row2">
          <section class="card quality span2">
            <header class="card-h"><h3>${esc(t('q.title'))}</h3><span class="chip prov">${esc(t('q.prov'))}</span></header>
            <div class="q-grid">
              <div class="readings">
                <div class="reading"><span class="r-label">${esc(ui('TDS sortie','TDS المخرج'))}</span><span class="r-val" data-k="tds" dir="ltr"></span><span class="r-unit">ppm</span></div>
                <div class="reading"><span class="r-label">${esc(t('turb'))}</span><span class="r-val" data-k="turb" dir="ltr"></span><span class="r-unit">NTU</span><span class="r-lim" dir="ltr">≤ 5</span></div>
                <div class="reading"><span class="r-label">${esc(ui('Conductivité','الموصلية'))}</span><span class="r-val" data-k="conductivity" dir="ltr"></span><span class="r-unit">µS/cm</span><span class="r-lim" dir="ltr">≤ 2 800</span></div>
                <div class="reading"><span class="r-label">${esc(ui('Température','درجة الحرارة'))}</span><span class="r-val" data-k="temperature" dir="ltr"></span><span class="r-unit">°C</span><span class="r-lim" dir="ltr">≤ 25</span></div>
              </div>
              <div class="decision" data-k="decision">
                <span class="dec-label">${esc(t('q.overall'))}</span>
                <strong class="dec-val" data-k="overall"></strong>
                <ul><li><span>${esc(ui('TDS entrée / sortie','TDS المدخل / المخرج'))}</span><b data-k="tdsio" dir="ltr"></b></li></ul>
                <p class="muted small">${esc(t('q.rule'))}</p>
              </div>
            </div>
            <p class="muted small" data-k="labStatus"></p><p class="note">${esc(ui('Indicatif, à partir des capteurs uniquement. Les résultats de laboratoire déterminent la conformité.','مؤشر من المستشعرات فقط. نتائج المختبر هي التي تحدد المطابقة.'))}</p>
          </section>
          <section class="card device">
            <header class="card-h"><h3>${esc(t('dev.title'))}</h3></header>
            <dl class="kv">
              <div><dt>${esc(t('dev.flow'))}</dt><dd><b data-k="flow" dir="ltr"></b> <span class="muted">L/min</span></dd></div>
              <div><dt>${esc(t('dev.total'))}</dt><dd><b data-k="total" dir="ltr"></b> <span class="muted">L</span></dd></div>
              <div><dt>${esc(t('dev.battery'))}</dt><dd><span class="batt"><i data-k="battBar"></i></span> <b data-k="batt" dir="ltr"></b></dd></div>
              <div><dt>${esc(t('dev.mode'))}</dt><dd>${esc(t('dev.mode.sim'))}</dd></div>
            </dl>
            <p class="small warn-t" data-k="battNote" hidden></p>
          </section>
        </div>

        ${s.cfg.labModule ? `<section class="card"><header class="card-h"><h3>${ui('Module laboratoire','وحدة المختبر')}</h3><span class="chip sim">${ui('Eau de qualité laboratoire · non destinée à la boisson','مياه مختبر · غير مخصصة للشرب')}</span></header><div class="stats"><div class="stat"><span class="muted">${ui('Capacité résine restante','سعة الراتنج المتبقية')}</span><strong>${Math.round(s.sim.truth.resin||80)} %</strong></div><div class="stat"><span class="muted">${ui('TDS entrée / sortie','TDS المدخل / المخرج')}</span><strong dir="ltr">${num(s.view.tdsIn||0)} / ${num(s.view.tdsOut||0,1)} ppm</strong></div><div class="stat"><span class="muted">${ui('Cible TDS laboratoire','هدف TDS للمختبر')}</span><strong dir="ltr">&lt; 5 ppm</strong></div></div></section>` : ''}
        <section class="card"><header class="card-h"><h3>${ui('Étapes de filtration','مراحل الترشيح')}</h3></header><div class="filter-stack">${['Sable / média','Cartouche','Charbon actif','Membrane UF 0,1 µm',...(s.cfg.labModule?['Résine']:[])].map((x,i)=>{const life=100-(i*7);return `<div class="filter-stage"><div class="fs-top"><b>${x}</b><span class="badge b-pass">${ui('En service','قيد التشغيل')}</span></div><div class="fs-bar"><i style="width:${life}%"></i></div><small class="muted">${ui('Vie restante','العمر المتبقي')} · ${life} %</small></div>`;}).join('')}</div></section>
        <section class="card"><header class="card-h"><h3>${ui('Volumes','الأحجام')}</h3></header><div class="stats"><div class="stat"><span class="muted">${ui('Acheminé vers le stockage','تم توجيهه للتخزين')}</span><strong>${num(s.view.total||0)} L</strong></div><div class="stat"><span class="muted">${ui('Rejeté','مرفوض')}</span><strong>${num((s.batches||[]).filter(b=>b.outcome==='rejected').reduce((n,b)=>n+b.volume,0))} L</strong></div><div class="stat"><span class="muted">${ui('Taux de rejet','نسبة الرفض')}</span><strong>${(s.batches||[]).length?Math.round(100*(s.batches||[]).filter(b=>b.outcome==='rejected').length/s.batches.length):0} %</strong></div></div></section>
        <div class="grid3 row3">
          <section class="card chart span2">
            <header class="card-h">
              <h3>${esc(t('chart.title'))}</h3>
              <div class="tabs" role="tablist">
                ${['tds', 'turb', 'temp', 'levels', 'flow'].map(k => `<button type="button" role="tab" data-act="tab" data-tab="${k}" aria-selected="${chartTab === k}">${esc(t('chart.' + k))}</button>`).join('')}
              </div>
            </header>
            <div class="legend" data-k="legend"></div>
            <svg class="chart-svg" data-k="chart" role="img" aria-label="${esc(t('chart.title'))}"></svg>
          </section>
          <div class="stack">
            <section class="card">
              <header class="card-h"><h3>${esc(t('act.title'))}</h3></header>
              <div data-k="actList"></div>
              <a class="small link-a" href="#/alerts">${esc(t('act.all'))} →</a>
            </section>
            <section class="card">
              <header class="card-h"><h3>${esc(t('log.title'))}</h3></header>
              <div data-k="log"></div>
            </section>
          </div>
        </div>

        <details class="card sim-panel">
          <summary><b>${esc(t('sim.title'))}</b><span class="muted small">${esc(t('sim.sub'))}</span></summary>
          <div class="sim-btns">
            ${['dirty', 'tdsHigh', 'tdsJump', 'warm', 'rain', 'firstEmpty', 'filteredFull', 'bacheFull', 'clogged', 'resinExhausted', 'offline', 'lowBatt', 'criticalBatt'].map(k => `<button type="button" class="tog" data-act="sim" data-key="${k}" aria-pressed="false">${esc(t('sim.' + k))}</button>`).join('')}
            <button type="button" class="tog skip" data-act="skip" title="${esc(t('sim.skip.hint'))}">${esc(t('sim.skip'))}</button>
          </div>
          <div class="sim-cmd"><span>${esc(t('sim.cmd'))} :</span>
            ${['normal', 'fail', 'silent'].map(k => `<button type="button" class="tog" data-act="simcmd" data-val="${k}" aria-pressed="false">${esc(t('sim.cmd.' + k))}</button>`).join('')}
            <span class="grow"></span><button type="button" class="btn ghost sm" data-act="reset">${esc(t('sim.reset'))}</button>
          </div>
        </details>
      </div>`;
  }

  function gaugeState(pct, thr) { return pct >= thr.full ? 'full' : pct <= thr.low ? 'low' : 'normal'; }

  const stamp = ms => Date.now() - ms < 20 * 3600000 ? fmtTime(ms) : fmtDateTime(ms);   // date seulement si ancien
  function updateDashboard() {
    const root = document.querySelector('.dash'); if (!root) return;
    const s = state.sites[route.id], U = refs(root), v = s.view, now = Date.now(), conn = isConnected(s, now), thr = s.cfg.thr;
    root.classList.toggle('is-stale', !conn || v.deviceState === 'sleeping');
    U.conn.className = 'conn ' + (conn ? 'ok' : 'bad');
    U.connT.textContent = v.deviceState === 'sleeping' ? ui('En veille · en attente d’eau','في وضع السكون · بانتظار الماء') : t(conn ? 'conn.connected' : 'conn.disconnected');
    U.last.textContent = v.lastReadingAt ? t('conn.last', { time: fmtTime(v.lastReadingAt), ago: ago(elapsed(s, now)) }) : '';
    U.frozen.hidden = conn;
    if (!conn) U.frozen.textContent = t('conn.frozen', { min: Math.round(s.cfg.disconnectTimeoutSec / 60) });

    [['i', v.first||s.sim.truth.first, s.cfg.firstCapL], ['f', v.filtered, s.cfg.filteredCapL], ['b', v.bache, s.cfg.bacheCapL]].forEach(([k, pct, cap]) => {
      const st = gaugeState(pct, thr), card = root.querySelector(`[data-g="${k}"]`);
      card.className = 'card gauge g-' + st;
      Charts.setGauge(card, pct);
      U[k + '-pct'].textContent = Math.round(pct);
      U[k + '-vol'].textContent = t('gauge.volume', { v: num(Math.round(cap * pct / 100)), cap: num(cap) });
      U[k + '-state'].textContent = t('gauge.state.' + st);
      U[k + '-state'].className = 'chip gs-' + st;
    });

    // vanne
    const vi = valveInfo(s), ct = controls(s);
    U.vbadge.className = 'vbadge vk-' + vi.kind;
    U.vbadge.innerHTML = (vi.kind === 'pending' ? '<i class="spin" aria-hidden="true"></i>' : '') + esc(vi.label);
    U.vdetail.textContent = vi.detail;
    U.stopBtn.disabled = !ct.stop; U.resumeBtn.disabled = !ct.resume;
    U.vnote.textContent = ct.note; U.vnote.className = 'v-note' + (ct.resume ? ' ready' : '');

    // Sensor status is indicative only; lab compliance remains separate.
    U.tds.textContent=num(v.tdsOut ?? v.tds, s.cfg.labModule ? 1 : 0); U.turb.textContent=num(v.turb,1);
    U.tds.className='r-val'; U.turb.className='r-val '+(v.turb>5?'warn':'');
    if(U.conductivity)U.conductivity.textContent=num(v.conductivity||0);
    if(U.temperature)U.temperature.textContent=num(v.temp||0,1);
    const fresh = conn && v.deviceState === 'awake';
    const latestLab = labRows().find(l => l.site === s.id && now - l.date <= (s.cfg.labValidityDays || MOCK_CONFIG.labValidityDays) * 86400000);
    const q = Quality.assess(v, fresh, latestLab);
    if (U.tdsio) U.tdsio.textContent = `${num(v.tdsIn || 0)} / ${num(v.tdsOut ?? v.tds ?? 0)} ppm`;
    U.decision.className='decision q-'+q.operating;
    U.overall.textContent=t(q.operating==='within'?'q.within':q.operating==='out'?'q.out':'q.na');
    U.tds.className='r-val'+(fresh?'':' stale');
    if(U.labStatus)U.labStatus.textContent=latestLab ? `${latestLab.verdict==='compliant'?ui('Conforme sur les paramètres saisis','مطابق ضمن المعايير المدخلة'):ui('Non conforme · Ne pas utiliser pour la boisson','غير مطابق · لا تستخدم للشرب')} · ${latestLab.code} · ${fmtDateTime(latestLab.date)} · ${latestLab.entered??Object.keys(latestLab.results||{}).length}/${LIMITS_CATALOGUE.lab.length} ${ui('paramètres saisis','معيارًا مدخلًا')} · ${ui('lot','الدفعة')} ${latestLab.batch||'—'}` : ui('Dans les limites par capteurs. Non confirmé par un laboratoire.','ضمن الحدود وفق المستشعرات. لم يؤكدها المختبر.');

    // appareil
    U.flow.textContent = num(v.flow, 1); U.total.textContent = num(Math.round(v.total));
    U.batt.textContent = Math.round(v.battery) + ' %';
    U.battBar.style.width = Math.round(v.battery) + '%';
    U.battBar.parentElement.classList.toggle('low', v.battery <= thr.battLow);
    U.battNote.hidden = v.battery > thr.battLow; U.battNote.textContent = t('dev.batt.low', { v: thr.battLow });

    // courbe
    const R = Sim.rt(s.id), hist = R.hist;
    let tEnd = now + R.skew;
    if (!conn && v.lastReadingAt && tEnd - v.lastReadingAt > 300000) tEnd = v.lastReadingAt;   // appareil déconnecté : on fige sur les dernières 5 min connues
    const L = { now: t('chart.now'), min: n => t('chart.min', { n }), none: t('chart.nodata') };
    const series = d => hist.map(h => ({ t: h.t, v: h[d] }));
    let leg = '';
    if (chartTab === 'tds') {
      Charts.line(U.chart, [{ cls: 's-a', data: series('tds') }], { windowMs: 300000, tEnd, labels: L, minSpan: Math.max(8, (v.tdsOut ?? v.tds ?? 0) * 0.3), thr: [{ v: thr.tdsWarn, label: t('chart.thr', { v: thr.tdsWarn }) }] });
      leg = `<span><i class="sw s-a"></i>${esc(t('tds'))} (ppm)</span>`;
    } else if (chartTab === 'turb') {
      Charts.line(U.chart, [{ cls: 's-a', data: series('turb') }], { windowMs: 300000, tEnd, labels: L, yMin: 0, minSpan: 3, fmt: x => x.toFixed(1), thr: [{ v: thr.turbWarn, label: t('chart.thr', { v: thr.turbWarn }) }] });
      leg = `<span><i class="sw s-a"></i>${esc(t('turb'))} (NTU)</span>`;
    } else if(chartTab === 'temp') {
      Charts.line(U.chart,[{cls:'s-a',data:series('temp')}],{windowMs:300000,tEnd,labels:L,yMin:15,yMax:30,fmt:x=>x.toFixed(0),thr:[{v:25,label:'25 °C'}]});
      leg=`<span><i class="sw s-a"></i>${esc(ui('Température','درجة الحرارة'))} (°C)</span>`;
    } else if(chartTab === 'flow') {
      Charts.line(U.chart,[{cls:'s-a',data:series('flow')}],{windowMs:300000,tEnd,labels:L,yMin:0,minSpan:10});
      leg=`<span><i class="sw s-a"></i>${esc(ui('Débit','التدفق'))} (L/min)</span>`;
    } else {
      Charts.line(U.chart, [{ cls: 's-a', data: series('filtered') }, { cls: 's-b', data: series('bache') }], { windowMs: 300000, tEnd, labels: L, yMin: 0, yMax: 100, thr: [{ v: thr.full, label: thr.full + ' %' }, { v: thr.low, label: thr.low + ' %' }] });
      leg = `<span><i class="sw s-a"></i>${esc(t('gauge.filtered'))}</span><span><i class="sw s-b"></i>${esc(t('gauge.bache'))}</span>`;
    }
    setHTML(U.legend, leg);

    // alertes actives + journal
    const act = Alerts.active(s);
    setHTML(U.actList, act.length ? `<ul class="mini-al">${act.map(a => `
      <li class="sev-${a.sev}"><div><span class="badge sv-${a.sev}">${esc(t('sev.' + a.sev))}</span> <b>${esc(t('alert.' + a.type))}</b>
        <span class="muted small">${a.value != null ? ' · ' + esc(num(a.value, a.unit === 'NTU' ? 1 : 0)) + ' ' + esc(a.unit) : ''}</span></div>
        <div class="mini-r"><span class="badge st-${a.status}">${esc(t('st.' + a.status))}${a.inRange && a.status === 'open' ? ' ✓' : ''}</span>
        ${a.status === 'open' ? `<button type="button" class="btn sm" data-act="ack" data-site="${s.id}" data-id="${a.id}">${esc(t('al.ack'))}</button>` : ''}</div></li>`).join('')}</ul>` : `<p class="muted">${esc(t('act.none'))}</p>`);

    const entries = s.commands.map(c => ({ at: c.sentAt, c })).concat(s.events.map(e => ({ at: e.at, e })));
    entries.sort((a, b) => b.at - a.at);
    setHTML(U.log, entries.length ? `<ul class="log">${entries.slice(0, 6).map(x => x.c
      ? `<li><b class="cmdn">${esc(t('cmd.' + x.c.type.toLowerCase()))}</b><span class="badge cs-${x.c.status}">${esc(t('cs.' + x.c.status))}</span><span class="muted small">${stamp(x.c.sentAt)}${x.c.reason ? ' · ' + esc(t('reason.' + x.c.reason)) : ''}</span></li>`
      : `<li><b class="cmdn local">${esc(t('log.local'))}</b><span class="muted small">${stamp(x.e.at)} · ${esc(x.e.reasons.map(r => t('reason.' + r)).join(', '))}${x.e.synced ? ' · ' + esc(t('log.synced')) : ''}</span></li>`).join('')}</ul>` : `<p class="muted">${esc(t('log.none'))}</p>`);

    // panneau simulation
    root.querySelectorAll('[data-act="sim"]').forEach(b => b.setAttribute('aria-pressed', String(!!s.sim.mode[b.dataset.key])));
    root.querySelectorAll('[data-act="simcmd"]').forEach(b => b.setAttribute('aria-pressed', String(s.sim.mode.cmd === b.dataset.val)));
  }

  function renderBatches(v){
    v.innerHTML=`<div class="page-head"><div><h2>${ui('Lots','الدفعات')}</h2><p class="muted">${ui('Lots évalués par les indicateurs en ligne. Chaque rejet est associé à une alerte.','دفعات يتم تقييمها بالمؤشرات المباشرة. يرتبط كل رفض بتنبيه.')}</p></div><button class="btn primary" data-act="export-batches">${ui('Exporter CSV','تصدير CSV')}</button></div><section class="card"><div class="form-grid"><label>${ui('Site','الموقع')}<select id="batchSite">${sites().map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label><label>${ui('Résultat','النتيجة')}<select id="batchOutcome"><option value="all">${ui('Tous','الكل')}</option><option value="rejected">${ui('Rejetés','مرفوضة')}</option></select></label></div></section><section class="card table-card"><div class="table-wrap"><table class="al-table"><thead><tr><th>ID</th><th>${ui('Début / fin','البداية / النهاية')}</th><th>${ui('Volume','الحجم')}</th><th>${ui('Résultat','النتيجة')}</th><th>${ui('Motif','السبب')}</th><th>${ui('Reprises','إعادات')}</th><th>${ui('Alerte','التنبيه')}</th></tr></thead><tbody data-k="batchRows"></tbody></table></div></section>`;
    updateBatches();
  }
  function updateBatches(){
    const U=refs(document.getElementById('view'));if(!U.batchRows)return;
    const sid=document.getElementById('batchSite')?.value||sites()[0]?.id, outcome=document.getElementById('batchOutcome')?.value||'all';
    const rows=(state.sites[sid]?.batches||[]).filter(b=>outcome==='all'||b.outcome===outcome);
    U.batchRows.innerHTML=rows.map(b=>{const a=state.sites[sid].alerts.find(x=>x.batchId===b.id);return `<tr><td><b>${esc(b.id)}</b></td><td>${fmtDateTime(b.start)}<div class="muted small">${fmtDateTime(b.end)}</div></td><td>${num(b.volume)} L</td><td>${esc(b.outcome==='rejected'?ui('Rejeté · voie B','مرفوض · المسار B'):b.outcome==='delivered'?ui('Acheminé · voie A','تم التوجيه · المسار A'):ui('Arrêté','متوقف'))}</td><td>${esc(b.reason?ui(b.reason==='turbidity'?'Turbidité':'Conductivité',b.reason==='turbidity'?'العكارة':'الموصلية'):'—')}</td><td>${b.retry||0}</td><td>${a?`<a href="#/alerts">${esc(a.id)}</a>`:'—'}</td></tr>`}).join('')||`<tr><td colspan="7" class="empty">${ui('Aucun lot enregistré pour ce site.','لا توجد دفعات مسجلة لهذا الموقع.')}</td></tr>`;
  }

  /* ───────────── écran Alertes ───────────── */
  const alF = { status: 'active', site: 'all' };
  function renderAlerts(v) {
    v.innerHTML = `
      <div class="page-head"><div><h2>${esc(t('al.title'))}</h2><p class="muted narrow">${esc(t('al.sub'))}</p></div></div>
      <div class="filters">
        <div class="tabs" role="tablist">${['active', 'cleared', 'all'].map(k => `<button type="button" role="tab" data-act="alf" data-f="${k}" aria-selected="${alF.status === k}">${esc(t('al.f.' + k))}</button>`).join('')}</div>
        <label class="sel"><span>${esc(t('al.f.site'))}</span>
          <select data-act="alsite"><option value="all">${esc(t('al.f.allsites'))}</option>
          ${sites().map(s => `<option value="${s.id}" ${alF.site === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      </div>
      <div class="card table-card"><div class="table-wrap"><table class="al-table">
        <thead><tr><th>${esc(t('al.col.time'))}</th><th>${esc(t('al.col.site'))}</th><th>${esc(t('al.col.type'))}</th><th>${esc(t('al.col.value'))}</th><th>${esc(t('al.col.sev'))}</th><th>${esc(t('al.col.status'))}</th><th>${esc(t('al.col.action'))}</th></tr></thead>
        <tbody data-k="rows"></tbody></table></div><p class="empty" data-k="empty" hidden>${esc(t('al.none'))}</p></div>`;
  }
  function updateAlerts() {
    const v = document.getElementById('view'); const U = refs(v); if (!U.rows) return;
    let rows = [];
    sites().forEach(s => { if (alF.site === 'all' || alF.site === s.id) s.alerts.forEach(a => rows.push({ s, a })); });
    rows = rows.filter(({ a }) => alF.status === 'all' ? true : alF.status === 'active' ? a.status !== 'resolved' : a.status === 'resolved');
    rows.sort((x, y) => y.a.at - x.a.at);
    U.empty.hidden = rows.length > 0;
    setHTML(U.rows, rows.map(({ s, a }) => {
      const sub = a.status === 'resolved' ? t('al.cleared.at', { time: fmtTime(a.resolvedAt) })
        : a.status === 'open' && a.inRange ? t('al.inrange', { time: fmtTime(a.inRangeAt) })
        : a.status === 'acknowledged' ? t('al.waiting') : '';
      const ackTxt = a.ackBy ? t('al.ack.by', { user: a.ackBy, time: fmtTime(a.ackAt) }) : '';
      const act = Alerts.metaOf(a.type).act === 'close' ? `<div class="muted small">${esc(t('alert.act.close'))}</div>` : '';
      const val = a.value != null ? `<span dir="ltr">${esc(num(a.value, a.unit === 'NTU' ? 1 : 0))} ${esc(a.unit)}</span>` : (a.detail ? esc(a.detail) : '—');
      return `<tr class="sev-${a.sev} st-row-${a.status}">
        <td class="nowrap"><span dir="ltr">${esc(fmtDateTime(a.at))}</span></td>
        <td>${esc(s.name)}</td>
        <td><b>${esc(t('alert.' + a.type))}</b><div class="muted small">${esc(t('al.cat.' + a.cat))}</div>${act}</td>
        <td>${val}</td>
        <td><span class="badge sv-${a.sev}">${esc(t('sev.' + a.sev))}</span></td>
        <td><span class="badge st-${a.status}">${esc(t('st.' + a.status))}</span>${sub ? `<div class="muted small">${esc(sub)}</div>` : ''}${ackTxt ? `<div class="muted small">${esc(ackTxt)}</div>` : ''}</td>
        <td>${a.status === 'open' ? `<button type="button" class="btn sm" data-act="ack" data-site="${s.id}" data-id="${a.id}">${esc(t('al.ack'))}</button>` : ''}</td></tr>`;
    }).join(''));
  }


  /* ───────────── historique, maintenance et paramètres ───────────── */
  const ui = (fr, ar) => I18N.getLang() === 'ar' ? ar : fr;
  const dateInput = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
  let histSite = state.lastSite || 's1';
  let histFrom = dateInput(Date.now() - 7*86400000), histTo = dateInput(Date.now());
  let histMetric = 'tds';
  const labRows = () => state.labSamples || (state.labSamples = [
    { code:'LAB-2026-041', site:'s1', point:'Réservoir filtré', date:Date.now()-2*86400000, lab:'Laboratoire central', accredited:true, batch:'S1-B0005', verdict:'compliant', results:{conductivity:364,turbidity_lab:1.1,ph:7.2} },
    { code:'LAB-2026-038', site:'s2', point:'Bâche à eau', date:Date.now()-8*86400000, lab:'Laboratoire régional', accredited:true, batch:'S2-B0003', verdict:'compliant', results:{conductivity:486,turbidity_lab:2.4,ph:7.0} },
    { code:'LAB-2026-044', site:'s3', point:'Sortie', date:Date.now()-3*86400000, lab:'Laboratoire Atlas (interne)', accredited:false, batch:'S3-B0006', verdict:'compliant', results:{conductivity:6,turbidity_lab:0.4,ph:6.9} }
  ]);
  /* lots d'historique = lots réels des sites (même source que l'écran Lots) */
  const batchRows = () => Object.values(state.sites).flatMap(st => (st.batches || []).map(b => ({ id:b.id, site:st.id, start:b.start, volume:b.volume, outcome:b.outcome, reason:b.reason, retry:b.retry })));
  const paramLabel = id => { const p = (typeof LIMITS_CATALOGUE !== 'undefined' ? LIMITS_CATALOGUE.lab : []).find(x => x.id === id); return p ? `${p.name}` + (p.unit ? ` (${p.unit})` : '') : id; };
  function renderHistory(v) {
    v.innerHTML = `<div class="page-head"><div><h2>${ui('Historique et contrôle qualité','السجل ومراقبة الجودة')}</h2><p class="muted">${ui('Mesures, lots, analyses de laboratoire et cycle de vie des filtres.','القياسات والدفعات والتحاليل المخبرية وسجل المرشحات.')}</p></div><button class="btn primary" data-act="export-history">${ui('Exporter le tableur','تصدير جدول البيانات')}</button></div>
      <section class="card history-filters"><div class="form-grid"><label>${ui('Site','الموقع')}<select id="histSite">${Object.values(state.sites).map(s=>`<option value="${s.id}" ${s.id===histSite?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label><label>${ui('Du','من')}<input id="histFrom" type="date" value="${histFrom}"></label><label>${ui('Au','إلى')}<input id="histTo" type="date" value="${histTo}"></label><label>${ui('Mesure affichée','المقياس المعروض')}<select id="histMetric"><option value="tds">TDS (mg/L)</option><option value="turb">${ui('Turbidité (NTU)','العكارة (NTU)')}</option><option value="filtered">${ui('Réservoir filtré (%)','الخزان المصفّى (%)')}</option><option value="bache">${ui('Bâche à eau (%)','حوض المياه (%)')}</option><option value="first">${ui('Premier réservoir (%)','الخزان الأول (%)')}</option><option value="flow">${ui('Débit (L/min)','التدفق (لتر/دقيقة)')}</option></select></label></div><p class="muted small">${ui('Les mesures actuellement disponibles dans cette démonstration couvrent la session en cours. La conservation de 12 mois dépendra du futur backend SQL.','القياسات المتاحة في هذا العرض تخص الجلسة الحالية. يتطلب الاحتفاظ لمدة 12 شهرًا ربط قاعدة بيانات SQL.')}</p></section>
      <div class="grid3 history-kpis"><article class="card"><span class="muted">${ui('Mesures affichées','القياسات المعروضة')}</span><strong data-k="histCount">—</strong></article><article class="card"><span class="muted">${ui('Lots dans la période','الدفعات خلال الفترة')}</span><strong data-k="batchCount">—</strong></article><article class="card"><span class="muted">${ui('Échantillons labo','عينات المختبر')}</span><strong data-k="labCount">—</strong></article></div>
      <section class="card"><div class="card-h"><h3>${ui('Historique des capteurs','سجل المستشعرات')}</h3><span class="chip sim">${ui('Données de démonstration','بيانات تجريبية')}</span></div><div class="history-chart" data-k="historyChart"></div></section>
      <section class="card"><div class="card-h"><h3>${ui('Lots de production','دفعات الإنتاج')}</h3></div><div class="table-wrap"><table class="al-table"><thead><tr><th>${ui('Lot','الدفعة')}</th><th>${ui('Date','التاريخ')}</th><th>${ui('Volume','الحجم')}</th><th>${ui('Résultat','النتيجة')}</th></tr></thead><tbody data-k="batchRows"></tbody></table></div></section>
      <section class="card"><div class="card-h"><h3>${ui('Échantillons et résultats de laboratoire','عينات ونتائج المختبر')}</h3></div>
      <details><summary>${ui('Saisir un échantillon laboratoire','إدخال عينة مخبرية')}</summary><form id="labSampleForm" class="form-grid">
      <label>${ui('Code échantillon','رمز العينة')}<input name="code" required></label>
      <label>${ui('Point de prélèvement','نقطة أخذ العينة')}<select name="point"><option>Entrée filtre</option><option>Réservoir filtré</option><option>Bâche à eau</option><option>Sortie</option></select></label>
      <label>${ui('Laboratoire','المختبر')}<input name="lab" required></label>
      <label>${ui('Accrédité','معتمد')}<select name="accredited"><option value="yes">Oui</option><option value="no">Non</option></select></label>
      <label>${ui('Date de prélèvement','تاريخ أخذ العينة')}<input name="sampleDate" type="date" required value="${dateInput(Date.now())}"></label>
      <label>${ui('Lot lié','الدفعة المرتبطة')}<select name="batch"><option value="">—</option>${(state.sites[histSite]?.batches||[]).map(b=>`<option value="${b.id}">${b.id}</option>`).join('')}</select></label>
      <div class="span2"><h4>${ui('Paramètres mesurés · laisser vide si non analysé','المعايير المقاسة · اتركها فارغة إذا لم يتم تحليلها')}</h4>${['microbiological','physico-chemical','chemical','organic','radioactive','disinfection'].map(group=>`<div class="lab-param-group"><h4>${ui(group==='microbiological'?'Microbiologiques':group==='physico-chemical'?'Physico-chimiques':group==='chemical'?'Chimiques':group==='organic'?'Organiques et pesticides':group==='radioactive'?'Radioactifs':'Désinfection',group==='microbiological'?'ميكروبيولوجية':group==='physico-chemical'?'فيزيائية وكيميائية':group==='chemical'?'كيميائية':group==='organic'?'عضوية ومبيدات':group==='radioactive'?'إشعاعية':'التطهير')}</h4><div class="form-grid">${LIMITS_CATALOGUE.lab.filter(x=>x.group===group).map(x=>`<label>${esc(x.name)} (${esc(x.unit)})<input name="param_${x.id}" type="number" step="any" placeholder="${x.min!==undefined?'min '+x.min:x.max!==undefined?'max '+x.max:''}"></label>`).join('')}</div></div>`).join('')}</div>
      <button class="btn primary" type="submit">${ui('Enregistrer les résultats','حفظ النتائج')}</button></form></details>
      <div class="table-wrap"><table class="al-table"><thead><tr><th>${ui('Code','الرمز')}</th><th>${ui('Prélèvement','أخذ العينة')}</th><th>${ui('Laboratoire','المختبر')}</th><th>${ui('Lot','الدفعة')}</th><th>${ui('Verdict / paramètres saisis','النتيجة / المعايير المدخلة')}</th></tr></thead><tbody data-k="labRows"></tbody></table></div></section>
      <section class="card"><div class="card-h"><h3>${ui('Cycle de vie des filtres','دورة حياة المرشحات')}</h3><button class="btn sm" data-act="filter-replace">${ui('Enregistrer un remplacement','تسجيل استبدال')}</button></div><div data-k="filterHistory" class="timeline"></div></section>
      <section class="card"><h3>${ui('Historique des alertes','سجل التنبيهات')}</h3><div class="table-wrap"><table class="al-table"><thead><tr><th>${ui('Date','التاريخ')}</th><th>${ui('Type','النوع')}</th><th>${ui('Valeur / détail','القيمة / التفاصيل')}</th><th>${ui('Sévérité','الخطورة')}</th><th>${ui('Statut','الحالة')}</th></tr></thead><tbody data-k="historyAlerts"></tbody></table></div></section>
      <section class="card"><h3>${ui('Événements et commandes','الأحداث والأوامر')}</h3><div class="table-wrap"><table class="al-table"><thead><tr><th>${ui('Date','التاريخ')}</th><th>${ui('Type','النوع')}</th><th>${ui('Détail','التفاصيل')}</th><th>${ui('État','الحالة')}</th></tr></thead><tbody data-k="eventRows"></tbody></table></div></section>`;
    document.getElementById('histMetric').value = histMetric;
    updateHistory();
  }
  function updateHistory() {
    const s = state.sites[histSite]; if (!s) return;
    const from = new Date(histFrom+'T00:00:00').getTime(), to = new Date(histTo+'T23:59:59').getTime();
    const hist = Sim.series(s).filter(x=>x.t>=from && x.t<=to);
    const batches = batchRows().filter(x=>x.site===s.id && x.start>=from && x.start<=to);
    const labs = labRows().filter(x=>x.site===s.id && x.date>=from && x.date<=to);
    const U=refs(document.getElementById('view')); if(!U.historyChart)return;
    U.histCount.textContent=hist.length; U.batchCount.textContent=batches.length; U.labCount.textContent=labs.length;
    const metric=histMetric, vals=hist.map(x=>Number(x[metric])).filter(Number.isFinite);
    const labels={tds:'TDS · mg/L',turb:'Turbidité · NTU',filtered:'Réservoir filtré · %',bache:'Bâche à eau · %',first:'Premier réservoir · %',flow:'Débit · L/min'};
    if(!vals.length) U.historyChart.innerHTML=`<p class="empty">${ui('Aucune mesure pour cette période. Modifiez les dates ou attendez de nouvelles lectures.','لا توجد قياسات في هذه الفترة. غيّر التواريخ أو انتظر قراءات جديدة.')}</p>`;
    else { const min=Math.min(...vals),max=Math.max(...vals),range=max-min||1, pts=vals.map((n,i)=>`${(i/(Math.max(1,vals.length-1)))*760},${150-((n-min)/range)*120}`).join(' '); U.historyChart.innerHTML=`<div class="chart-legend"><b>${labels[metric]}</b><span>${ui('Min','الأدنى')}: ${num(min,1)} · ${ui('Max','الأعلى')}: ${num(max,1)}</span></div><svg viewBox="0 0 760 170" role="img" aria-label="${labels[metric]}"><path d="M0 150H760" stroke="#DEE5F0"/><polyline points="${pts}" fill="none" stroke="#03A2F2" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><p class="muted small">${hist.length} ${ui('points de mesure','نقطة قياس')} · ${fmtDateTime(hist[0].t)} — ${fmtDateTime(hist[hist.length-1].t)}</p>`; }
    U.batchRows.innerHTML=batches.map(b=>`<tr><td><b>${esc(b.id)}</b></td><td><span dir="ltr">${fmtDateTime(b.start)}</span></td><td>${num(b.volume)} L</td><td><span class="badge ${b.outcome==='rejected'?'b-fail':'b-pass'}">${esc(b.outcome==='rejected'?ui('Rejeté','مرفوض'):ui('Acheminé','تم التوجيه'))}</span></td></tr>`).join('')||`<tr><td colspan="4" class="empty">${ui('Aucun lot dans cette période.','لا توجد دفعات في هذه الفترة.')}</td></tr>`;
    U.labRows.innerHTML=labs.map(l=>{const ok=l.verdict==='compliant',res=Array.isArray(l.results)?l.results.map(r=>`${esc(r[0])}: <b>${esc(r[1])} ${esc(r[2])}</b>`):Object.entries(l.results||{}).map(([k,v])=>`${esc(paramLabel(k))}: <b>${esc(v)}</b>`);return `<tr><td class="nowrap"><b>${esc(l.code)}</b></td><td>${esc(l.point)}<div class="muted small"><span dir="ltr">${fmtDateTime(l.date)}</span></div></td><td>${esc(l.lab)}</td><td class="nowrap">${esc(l.batch||'—')}</td><td><span class="badge ${ok?'b-pass':'b-fail'}">${esc(ok?ui('Conforme','مطابق'):ui('Non conforme','غير مطابق'))}</span> <span class="muted small">${l.entered??res.length} ${ui('paramètres saisis','معيارًا مدخلًا')}</span><div class="small lab-res">${res.join(' · ')}</div></td></tr>`;}).join('')||`<tr><td colspan="5" class="empty">${ui('Aucun résultat laboratoire dans cette période.','لا توجد نتائج مختبر في هذه الفترة.')}</td></tr>`;
    const f=s.cfg.filterHistory||[{name:'Filtre principal F-001',date:Date.now()-90*86400000,detail:ui('Installation initiale','التركيب الأولي')}];
    U.filterHistory.innerHTML=f.map(x=>`<div class="timeline-item"><b>${esc(x.name)}</b><span>${fmtDateTime(x.date)}</span><p class="muted">${esc(x.detail||'')}</p></div>`).join('');
    const alerts=s.alerts.filter(a=>a.at>=from&&a.at<=to).sort((a,b)=>b.at-a.at); U.historyAlerts.innerHTML=alerts.map(a=>`<tr><td>${fmtDateTime(a.at)}</td><td>${esc(t('alert.'+a.type))}</td><td>${esc(a.value==null?(a.detail||'—'):(num(a.value,1)+' '+(a.unit||'')))}</td><td>${esc(t('sev.'+a.sev))}</td><td>${esc(t('st.'+a.status))}</td></tr>`).join('')||`<tr><td colspan="5" class="empty">${ui('Aucune alerte dans cette période.','لا توجد تنبيهات في هذه الفترة.')}</td></tr>`;
    const events=s.commands.map(c=>({at:c.sentAt,type:c.type,detail:ui('Commande envoyée','تم إرسال الأمر'),status:t('cs.'+c.status)})).concat(s.events.map(e=>({at:e.at,type:ui('Arrêt local','إيقاف محلي'),detail:(e.reasons||[]).join(', '),status:ui('Signalé par ESP32','تم الإبلاغ بواسطة ESP32')}))).sort((a,b)=>b.at-a.at).filter(x=>x.at>=from&&x.at<=to);
    U.eventRows.innerHTML=events.map(x=>`<tr><td>${fmtDateTime(x.at)}</td><td>${esc(x.type)}</td><td>${esc(x.detail)}</td><td>${esc(x.status)}</td></tr>`).join('')||`<tr><td colspan="4" class="empty">${ui('Aucun événement dans cette période.','لا توجد أحداث في هذه الفترة.')}</td></tr>`;
  }
  function renderMaintenance(v) {
    if(!state.maintenance){
      const defs=[['Backwash sable / média',7],['Nettoyage premier rinçage et préfiltre',30],['Contrôle cartouche',30],['Nettoyage membrane UF',30],['Remplacement membrane UF',365],['Remplacement charbon actif',180],['Calibration capteurs turbidité / TDS / température',30],['Nettoyage des réservoirs',90],['Vérification raccords',60],['Contrôle dosage chlore',7],['Contrôle batterie',90]];
      state.maintenance=sites().flatMap(site=>defs.map((d,i)=>({id:'M-'+site.id+'-'+i,site:site.id,task:d[0],due:Date.now()+(i%3-1)*86400000,frequency:d[1],logs:[]})));
    }
    v.innerHTML=`<div class="page-head"><div><h2>${ui('Maintenance','الصيانة')}</h2><p class="muted">${ui('Planification des interventions et journal des travaux réalisés.','جدولة أعمال الصيانة وسجل الإنجاز.')}</p></div><button class="btn primary" data-act="add-maintenance">${ui('Ajouter une tâche','إضافة مهمة')}</button></div><div class="grid3"><article class="card"><span class="muted">${ui('En retard','متأخرة')}</span><strong data-k="mOverdue">0</strong></article><article class="card"><span class="muted">${ui('À venir (7 jours)','مستحقة خلال 7 أيام')}</span><strong data-k="mSoon">0</strong></article><article class="card"><span class="muted">${ui('Travaux terminés','الأعمال المنجزة')}</span><strong data-k="mDone">0</strong></article></div><section class="card"><h3>${ui('Tâches à traiter','المهام المطلوبة')}</h3><div class="table-wrap"><table class="al-table"><thead><tr><th>${ui('Tâche','المهمة')}</th><th>${ui('Site','الموقع')}</th><th>${ui('Échéance','تاريخ الاستحقاق')}</th><th>${ui('Fréquence','التكرار')}</th><th>${ui('État','الحالة')}</th><th>${ui('Action','الإجراء')}</th></tr></thead><tbody data-k="maintenanceRows"></tbody></table></div></section><section class="card"><h3>${ui('Journal complet des interventions','السجل الكامل للتدخلات')}</h3><div class="table-wrap"><table class="al-table"><thead><tr><th>${ui('Date','التاريخ')}</th><th>${ui('Tâche','المهمة')}</th><th>${ui('Site','الموقع')}</th><th>${ui('Notes','ملاحظات')}</th></tr></thead><tbody data-k="maintenanceLog"></tbody></table></div></section>`;updateMaintenance();
  }
  function updateMaintenance(){const U=refs(document.getElementById('view'));if(!U.maintenanceRows)return;const now=Date.now(),tasks=state.maintenance||[],over=tasks.filter(x=>x.due<now),soon=tasks.filter(x=>x.due>=now&&x.due<now+7*86400000);U.mOverdue.textContent=over.length;U.mSoon.textContent=soon.length;U.mDone.textContent=tasks.reduce((n,x)=>n+(x.logs||[]).length,0);U.maintenanceRows.innerHTML=tasks.slice().sort((a,b)=>a.due-b.due).map(x=>`<tr><td><b>${esc(x.task)}</b></td><td>${esc(state.sites[x.site]?.name||'—')}</td><td>${fmtDateTime(x.due)}</td><td>${x.frequency} ${ui('jours','أيام')}</td><td><span class="badge ${x.due<now?'b-fail':'b-pass'}">${x.due<now?ui('En retard','متأخرة'):ui('Planifiée','مجدولة')}</span></td><td><button class="btn sm" data-act="complete-maintenance" data-id="${x.id}">${ui('Terminer','إتمام')}</button></td></tr>`).join('');const logs=tasks.flatMap(x=>(x.logs||[]).map(l=>({task:x.task,site:x.site,...l}))).sort((a,b)=>b.date-a.date);U.maintenanceLog.innerHTML=logs.map(x=>`<tr><td>${fmtDateTime(x.date)}</td><td>${esc(x.task)}</td><td>${esc(state.sites[x.site]?.name||'—')}</td><td>${esc(x.notes||'—')}</td></tr>`).join('')||`<tr><td colspan="4" class="empty">${ui('Aucune intervention enregistrée.','لم يتم تسجيل أي تدخل.')}</td></tr>`;}
  function renderSettings(v){const s=state.sites[route.id]||state.sites[state.lastSite]||sites()[0];if(!s)return;state.lastSite=s.id;const c=s.cfg,th=c.thr;v.innerHTML=`<div class="page-head"><div><h2>${ui('Paramètres','الإعدادات')}</h2><p class="muted">${ui('Configuration du site, des réservoirs et des équipements.','إعداد الموقع والخزانات والأجهزة.')}</p></div></div><label class="site-setting-select">${ui('Site','الموقع')}<select id="settingSite">${sites().map(x=>`<option value="${x.id}" ${x.id===s.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label><form id="settingsForm"><section class="card"><h3>${ui('Informations du site','معلومات الموقع')}</h3><div class="form-grid"><label>${ui('Nom du site','اسم الموقع')}<input name="name" required value="${esc(s.name)}"></label><label>${ui('Ville','المدينة')}<input name="city" value="${esc(s.city)}"></label><label>${ui('Adresse / contact','العنوان / جهة الاتصال')}<input name="address" value="${esc(s.address||'')}"></label><label>${ui('Module laboratoire','وحدة المختبر')}<select name="labModule"><option value="false" ${!c.labModule?'selected':''}>Non</option><option value="true" ${c.labModule?'selected':''}>Oui</option></select></label></div></section><section class="card"><h3>${ui('Dimensions des réservoirs','أبعاد الخزانات')}</h3><div class="form-grid"><label>${ui('Capacité premier réservoir (L)','سعة الخزان الأول (لتر)')}<input name="firstCapL" type="number" min="1" required value="${c.firstCapL||2000}"></label><label>${ui('Capacité réservoir filtré (L)','سعة الخزان المصفّى (لتر)')}<input name="filteredCapL" type="number" min="1" required value="${c.filteredCapL}"></label><label>${ui('Capacité bâche à eau (L)','سعة حوض المياه (لتر)')}<input name="bacheCapL" type="number" min="1" required value="${c.bacheCapL}"></label><label>${ui('Délai de déconnexion (secondes)','مهلة انقطاع الاتصال (ثانية)')}<input name="disconnectTimeoutSec" type="number" min="10" required value="${c.disconnectTimeoutSec}"></label></div></section><section class="card"><h3>${ui('Capteurs et appareil','المستشعرات والجهاز')}</h3><div class="form-grid"><label>${ui('Identifiant ESP32','معرّف ESP32')}<input name="deviceId" value="${esc(c.deviceId||'ESP32-'+s.id.toUpperCase())}"></label><label>${ui('Mode de connexion','وضع الاتصال')}<select name="connectionMode"><option value="simulation" ${(c.connectionMode||'simulation')==='simulation'?'selected':''}>Simulation</option><option value="bluetooth" ${c.connectionMode==='bluetooth'?'selected':''}>Bluetooth</option></select></label><div class="pairing-box"><span class="muted">Bluetooth Low Energy</span><strong data-k="btStatus">${c.paired?ui('Appareil associé','الجهاز مقترن'):ui('Non associé','غير مقترن')}</strong><button type="button" class="btn sm" data-act="pair-bluetooth">${ui('Associer un appareil','إقران جهاز')}</button></div></div></section><section class="card"><h3>${ui('Limites de référence du décret (lecture seule)','حدود المرسوم المرجعية (للقراءة فقط)')}</h3><p class="muted small">Turbidité ≤ 5 NTU · Conductivité ≤ 2 800 µS/cm · Température ≤ 25 °C · Décret exécutif 11-125 / 14-96 — valeurs transcrites du brouillon, à vérifier sur le texte officiel.</p></section><section class="card"><h3>${ui('Seuils d’alerte','حدود التنبيه')}</h3><div class="form-grid"><label>Conductivité · ${ui('avertissement (µS/cm)','تحذير (µS/cm)')}<input name="conductivityWarn" type="number" min="1" value="${th.conductivityWarn}"></label><label>Conductivité · ${ui('critique (µS/cm)','حرج (µS/cm)')}<input name="conductivityCrit" type="number" min="1" value="${th.conductivityCrit}"></label><label>${ui('Turbidité · avertissement (NTU)','العكارة · تحذير (NTU)')}<input name="turbWarn" type="number" min="0" step="0.1" value="${th.turbWarn}"></label><label>${ui('Turbidité · critique (NTU)','العكارة · حرج (NTU)')}<input name="turbCrit" type="number" min="0" step="0.1" value="${th.turbCrit}"></label><label>${ui('Batterie faible (%)','انخفاض البطارية (%)')}<input name="battLow" type="number" min="1" max="100" value="${th.battLow}"></label><label>${ui('Niveau bas (%)','المستوى المنخفض (%)')}<input name="low" type="number" min="0" max="100" value="${th.low}"></label><label>${ui('Niveau plein (%)','مستوى الامتلاء (%)')}<input name="full" type="number" min="1" max="100" value="${th.full}"></label></div><p class="muted small">${ui('Les seuils sont des paramètres opérationnels provisoires ; ils ne constituent pas des limites réglementaires de potabilité.','حدود التشغيل مؤقتة ولا تمثل معايير تنظيمية لصلاحية مياه الشرب.')}</p></section><section class="card"><h3>${ui('Paramètres opérationnels (valeurs simulées)','إعدادات التشغيل (قيم محاكاة)')}</h3><div class="form-grid"><label>${ui('Volume par lot (L)','حجم الدفعة (لتر)')}<input name="batchVolumeL" type="number" min="1" value="${c.batchVolumeL||MOCK_CONFIG.batchVolumeL}"></label><label>${ui('Limite de rejets consécutifs','حد الرفض المتتالي')}<input name="retryLimit" type="number" min="1" value="${c.retryLimit||MOCK_CONFIG.retryLimit}"></label><label>${ui('Lectures consécutives de rejet','قراءات الرفض المتتالية')}<input name="rejectConsecutiveReadings" type="number" min="1" value="${c.rejectConsecutiveReadings||MOCK_CONFIG.rejectConsecutiveReadings}"></label><label>${ui('Facteur TDS / conductivité','عامل TDS / الموصلية')}<input name="tdsFactor" type="number" min="0.01" step="0.01" value="${c.tdsFactor||MOCK_CONFIG.tdsFactor}"></label><label>${ui('Validité laboratoire (jours)','صلاحية المختبر (أيام)')}<input name="labValidityDays" type="number" min="1" value="${c.labValidityDays||MOCK_CONFIG.labValidityDays}"></label><label>${ui('Seuil de réveil premier réservoir (%)','حد إيقاظ الخزان الأول (%)')}<input name="wakeLevelPct" type="number" min="1" max="100" value="${c.wakeLevelPct||MOCK_CONFIG.wakeLevelPct}"></label></div></section><section class="card"><h3>${ui('Langue de l’application','لغة التطبيق')}</h3><div class="lang-setting">${langSwitch()}</div><div class="form-actions"><button class="btn primary" type="submit">${ui('Enregistrer les paramètres','حفظ الإعدادات')}</button></div></section></form>`;}
  function exportHistory(){const s=state.sites[histSite],from=new Date(histFrom+'T00:00:00').getTime(),to=new Date(histTo+'T23:59:59').getTime();const rows=[['Type','Site','Date','Paramètre','Valeur','Unité']];Sim.series(s).filter(x=>x.t>=from&&x.t<=to).forEach(x=>[['TDS',x.tds,'mg/L'],['Turbidity',x.turb,'NTU'],['Filtered tank',x.filtered,'%'],['Water tank',x.bache,'%'],['Flow',x.flow,'L/min']].forEach(a=>rows.push(['Sensor',s.name,new Date(x.t).toISOString(),a[0],a[1],a[2]])));batchRows().filter(x=>x.site===s.id&&x.start>=from&&x.start<=to).forEach(x=>rows.push(['Batch',s.name,new Date(x.start).toISOString(),x.id,x.volume,'L '+x.outcome]));labRows().filter(x=>x.site===s.id&&x.date>=from&&x.date<=to).forEach(x=>(Array.isArray(x.results)?x.results:Object.entries(x.results||{}).map(([k,v])=>[paramLabel(k),v,''])).forEach(a=>rows.push(['Laboratory',s.name,new Date(x.date).toISOString(),a[0],a[1],a[2]])));s.alerts.filter(x=>x.at>=from&&x.at<=to).forEach(x=>rows.push(['Alert',s.name,new Date(x.at).toISOString(),x.type,x.value??x.detail??'',x.unit??x.status]));s.commands.filter(x=>x.sentAt>=from&&x.sentAt<=to).forEach(x=>rows.push(['Command',s.name,new Date(x.sentAt).toISOString(),x.type,x.status,'']));(s.cfg.filterHistory||[]).filter(x=>x.date>=from&&x.date<=to).forEach(x=>rows.push(['Filter lifecycle',s.name,new Date(x.date).toISOString(),x.name,x.detail||'','']));(state.maintenance||[]).filter(x=>x.site===s.id).forEach(x=>(x.logs||[]).filter(l=>l.date>=from&&l.date<=to).forEach(l=>rows.push(['Maintenance',s.name,new Date(l.date).toISOString(),x.task,l.notes||'',''])));const csv='\ufeff'+rows.map(r=>r.map(x=>'"'+String(x??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`rewater-history-${histSite}-${histFrom}-${histTo}.csv`;a.click();URL.revokeObjectURL(url);toast(ui('Export CSV téléchargé.','تم تنزيل ملف CSV.'),'good');}

  /* ───────────── actions (délégation d'événements) ───────────── */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el || el.tagName === 'SELECT') return;
    const act = el.dataset.act;
    const site = state.sites[route.id];
    switch (act) {
      case 'lang':
        state.lang = el.dataset.lang; I18N.setLang(state.lang); save();
        shellBuilt = false; render(); break;
      case 'fill-demo': {
        const f = document.getElementById('loginForm');
        f.email.value = API.DEMO_ACCOUNT.email; f.password.value = API.DEMO_ACCOUNT.password; f.password.focus(); break; }
      case 'logout':
        state.session = null; save(); shellBuilt = false; location.hash = '#/login'; render(); break;
      case 'sound': state.sound = !state.sound; save(); updateShell(); if (state.sound) beep('warning'); break;
      case 'notif': Notification.requestPermission().then(updateShell); break;
      case 'tab': chartTab = el.dataset.tab; document.querySelectorAll('[data-act="tab"]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === chartTab))); updateDashboard(); break;
      case 'stop': {
        const dlg = document.getElementById('dlg');
        dlg.returnValue = ''; dlg.showModal();
        dlg.addEventListener('close', function h() {
          dlg.removeEventListener('close', h);
          if (dlg.returnValue === 'ok') sendCommand(site, 'STOP');
        });
        break; }
      case 'resume': if (controls(site).resume) sendCommand(site, 'RESUME'); break;
      case 'ack': {
        const s = state.sites[el.dataset.site];
        if (Alerts.acknowledge(s, el.dataset.id, state.session.name, Date.now())) { toast(t('toast.acked'), 'good', 2500); save(); updateAll(); }
        break; }
      case 'sim': Sim.toggle(site, el.dataset.key); save(); updateAll(); break;
      case 'simcmd': site.sim.mode.cmd = el.dataset.val; save(); updateAll(); break;
      case 'skip': Sim.rt(site.id).skew += 120000; updateAll(); break;
      case 'reset':
        if (confirm(t('sim.reset.confirm'))) { API.reset(state); location.reload(); }
        break;
      case 'export-history': exportHistory(); break;
      case 'add-lab': { const s=state.sites[histSite]; const code=prompt(ui('Code de l’échantillon :','رمز العينة:')); if(code){const val=prompt(ui('Résultat TDS (mg/L) :','نتيجة TDS (mg/L):'),'180'); if(val!==null&&val.trim()!=='' ){labRows().unshift({code,site:s.id,point:ui('Point de prélèvement','نقطة أخذ العينة'),date:Date.now(),lab:ui('Saisie manuelle','إدخال يدوي'),batch:'',results:[['TDS',val,'mg/L']]});save();updateHistory();}} break;}
      case 'filter-replace': { const s=state.sites[histSite]; const name=prompt(ui('Nom / référence du nouveau filtre :','اسم / مرجع المرشح الجديد:')); if(name){s.cfg.filterHistory=s.cfg.filterHistory||[];s.cfg.filterHistory.unshift({name,date:Date.now(),detail:ui('Remplacement enregistré — ancien historique conservé.','تم تسجيل الاستبدال مع الاحتفاظ بالسجل السابق.')});save();updateHistory();} break;}
      case 'add-maintenance': { const task=prompt(ui('Nom de la tâche :','اسم المهمة:')); if(task){const site=prompt(ui('ID du site (s1, s2, s3, s4) :','معرّف الموقع (s1, s2, s3, s4):'),'s1');const days=Number(prompt(ui('Échéance dans combien de jours ? (négatif = retard)','بعد كم يوم موعد الاستحقاق؟ (السالب = متأخرة)'),'7'));if(state.sites[site]){state.maintenance=state.maintenance||[];state.maintenance.push({id:'M-'+Date.now(),site,task,due:Date.now()+days*86400000,frequency:30,logs:[]});save();renderMaintenance(document.getElementById('view'));}} break;}
      case 'complete-maintenance': { const task=(state.maintenance||[]).find(x=>x.id===el.dataset.id);if(task){const notes=prompt(ui('Notes sur l’intervention :','ملاحظات حول التدخل:'),'');if(notes!==null){const now=Date.now();task.logs=task.logs||[];task.logs.unshift({date:now,notes});task.due=now+task.frequency*86400000;if(/remplacement|replacement/i.test(task.task)){const site=state.sites[task.site];site.filters=site.filters||[];site.filters.unshift({stage:task.task,installedAt:now,remainingLife:100});site.events.unshift({kind:'filter_replacement',at:now,detail:task.task});}save();updateMaintenance();toast(ui('Intervention enregistrée.','تم تسجيل التدخل.'),'good');}} break;}
      case 'pair-bluetooth': { const s=state.sites[route.id]||state.sites[state.lastSite];if(!navigator.bluetooth){toast(ui('Web Bluetooth indisponible dans ce navigateur ou contexte. Utilisez Chrome sur HTTPS ou localhost.','Web Bluetooth غير متاح في هذا المتصفح. استخدم Chrome عبر HTTPS أو localhost.'),'warn',7000);break;}navigator.bluetooth.requestDevice({acceptAllDevices:true}).then(d=>{s.cfg.paired=true;s.cfg.deviceId=d.id||d.name||s.cfg.deviceId;save();renderSettings(document.getElementById('view'));toast(ui('Appareil sélectionné. La liaison GATT doit encore être configurée.','تم اختيار الجهاز. لا يزال إعداد اتصال GATT مطلوبًا.'),'good');}).catch(()=>toast(ui('Association annulée ou impossible.','تم إلغاء الاقتران أو تعذر إتمامه.'),'warn'));break;}
      case 'alf': alF.status = el.dataset.f; document.querySelectorAll('[data-act="alf"]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.f === alF.status))); updateAlerts(); break;
    }
  });
  document.addEventListener('change', e => {
    if (e.target.matches('[data-act="alsite"]')) { alF.site = e.target.value; updateAlerts(); }
  });

  document.addEventListener('change', e => {
    if(e.target.id==='siteTypeFilter'){updateSites();}
    if(e.target.id==='settingSite'){state.lastSite=e.target.value;save();renderSettings(document.getElementById('view'));}
    if(e.target.id==='histSite'){histSite=e.target.value;updateHistory();}
    if(e.target.id==='histFrom'){histFrom=e.target.value;updateHistory();}
    if(e.target.id==='histTo'){histTo=e.target.value;updateHistory();}
    if(e.target.id==='histMetric'){histMetric=e.target.value;updateHistory();}
  });
  document.addEventListener('submit', e=>{
    if(e.target.id==='addSiteForm'){
      e.preventDefault();const d=new FormData(e.target),id='s'+(Math.max(0,...Object.keys(state.sites).map(x=>Number(x.slice(1))||0))+1),now=Date.now();
      const firstCap=Number(d.get('firstCapL')),filteredCap=Number(d.get('filteredCapL')),bacheCap=Number(d.get('bacheCapL')),lab=d.get('labModule')==='yes';
      const mk=API.load().sites.s1;const fresh=JSON.parse(JSON.stringify(mk));fresh.id=id;fresh.name=d.get('name').trim();fresh.city=d.get('city').trim();fresh.address=d.get('address');fresh.type=d.get('type');fresh.active=true;fresh.cfg.firstCapL=firstCap;fresh.cfg.filteredCapL=filteredCap;fresh.cfg.bacheCapL=bacheCap;fresh.cfg.labModule=lab;fresh.cfg.deviceId=d.get('deviceId')||'ESP32-'+id.toUpperCase();fresh.view.lastReadingAt=0;fresh.view.deviceState='awake';fresh.batches=[];fresh.labSamples=[];fresh.alerts=[];fresh.commands=[];fresh.events=[];fresh.seq=0;state.sites[id]=fresh;state.lastSite=id;save();toast(ui('Site créé.','تم إنشاء الموقع.'),'good');renderSites(document.getElementById('view'));updateSites();
    }
  });
  document.addEventListener('submit',e=>{
    if(e.target.id!=='labSampleForm')return;e.preventDefault();const f=e.target,d=new FormData(f),results={};
    LIMITS_CATALOGUE.lab.forEach(x=>{const v=d.get('param_'+x.id);if(v!==null&&String(v).trim()!=='')results[x.id]=Number(v);});
    const verdict=Quality.labVerdict(results),sample={code:d.get('code'),site:histSite,point:d.get('point'),lab:d.get('lab'),accredited:d.get('accredited')==='yes',date:new Date(d.get('sampleDate')+'T12:00:00').getTime(),batch:d.get('batch'),results,verdict:verdict.verdict,entered:verdict.entered,failed:verdict.failed};
    const site=state.sites[histSite];labRows().unshift(sample);
    if(verdict.failed.length){const a=Alerts.raise(site,'lab_noncompliant',null,Date.now(),{detail:sample.code,batchId:sample.batch});notifyNew(site,[a]);}
    save();toast(ui(`Échantillon enregistré · ${verdict.entered} paramètres saisis · ${verdict.verdict}`,'تم حفظ العينة'),'good');renderHistory(document.getElementById('view'));
  });
  document.addEventListener('submit', e=>{if(e.target.id!=='settingsForm')return;e.preventDefault();const f=e.target,s=state.sites[route.id]||state.sites[state.lastSite],d=new FormData(f),n=k=>Number(d.get(k));if(n('conductivityWarn')>=n('conductivityCrit')||n('turbWarn')>=n('turbCrit')||n('low')>=n('full')){toast(ui('Valeurs incohérentes : vérifiez l’ordre des seuils.','قيم غير متناسقة: تحقق من ترتيب الحدود.'),'bad');return;}s.name=d.get('name').trim();s.city=d.get('city').trim();s.address=d.get('address').trim();s.cfg.firstCapL=n('firstCapL');s.cfg.filteredCapL=n('filteredCapL');s.cfg.bacheCapL=n('bacheCapL');s.cfg.disconnectTimeoutSec=n('disconnectTimeoutSec');s.cfg.batchVolumeL=n('batchVolumeL');s.cfg.retryLimit=n('retryLimit');s.cfg.rejectConsecutiveReadings=n('rejectConsecutiveReadings');s.cfg.tdsFactor=n('tdsFactor');s.cfg.labValidityDays=n('labValidityDays');s.cfg.wakeLevelPct=n('wakeLevelPct');s.cfg.labModule=d.get('labModule')==='true';s.cfg.deviceId=d.get('deviceId').trim();s.cfg.connectionMode=d.get('connectionMode');Object.assign(s.cfg.thr,{conductivityWarn:n('conductivityWarn'),conductivityCrit:n('conductivityCrit'),turbWarn:n('turbWarn'),turbCrit:n('turbCrit'),battLow:n('battLow'),low:n('low'),full:n('full')});save();toast(ui('Paramètres enregistrés.','تم حفظ الإعدادات.'),'good');renderSettings(document.getElementById('view'));});
  window.addEventListener('online', updateShell);
  window.addEventListener('offline', updateShell);
  window.addEventListener('beforeunload', save);

  /* ───────────── démarrage ───────────── */
  sites().forEach(s => Sim.seedHistory(s, Date.now()));
  if (!location.hash) location.hash = state.session ? '#/sites' : '#/login';
  render();
  tick();
  setInterval(tick, 1000);

  /* ───────────── hors ligne : service worker ───────────── */
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* l'app reste utilisable sans SW */ });
  }
  window.__REWATER = { state }; // aide au débogage / tests
})();
