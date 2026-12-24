/* REWATER — jauges et courbes en SVG pur (aucune dépendance : fonctionne hors ligne). */
const Charts = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const CX = 120, CY = 118, R = 96;

  function polar(pct, r) {
    const a = Math.PI * (1 - pct / 100);
    return [CX + r * Math.cos(a), CY - r * Math.sin(a)];
  }
  /* Jauge semi-circulaire. thresholds = repères (bas / plein). */
  function gaugeSVG(thresholds) {
    const arc = `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`;
    const ticks = thresholds.map(p => {
      const [x1, y1] = polar(p, R - 11), [x2, y2] = polar(p, R + 11), [lx, ly] = polar(p, R + 21);
      return `<line class="g-tick" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>
              <text class="g-tick-l" x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle">${p}</text>`;
    }).join('');
    return `<svg class="gauge-svg" viewBox="0 0 240 146" aria-hidden="true">
      <path class="g-track" d="${arc}" pathLength="100"/>
      <path class="g-fill" data-k="arc" d="${arc}" pathLength="100" stroke-dasharray="0 100"/>
      ${ticks}</svg>`;
  }
  function setGauge(root, pct) {
    const el = root.querySelector('[data-k="arc"]');
    if (el) el.setAttribute('stroke-dasharray', `${Math.max(0, Math.min(100, pct)).toFixed(2)} 100`);
  }

  /* Courbe : series [{name, cls, data:[{t,v}]}], opts {yMin,yMax,thr:[{v,label}],tEnd,windowMs,unit,fmt,labels} */
  function line(svg, series, o) {
    const W = 640, H = 210, L = 46, Rr = 16, T = 14, B = 30;
    const w = W - L - Rr, h = H - T - B;
    const t1 = o.tEnd, t0 = t1 - o.windowMs;
    const all = series.flatMap(s => s.data.filter(d => d.t >= t0).map(d => d.v));
    const mn = all.length ? Math.min(...all) : 0, mx = all.length ? Math.max(...all) : 1;
    const pad = (mx - mn) * 0.2 || 1;
    let lo = o.yMin !== undefined ? o.yMin : Math.max(0, mn - pad);
    let hi = o.yMax !== undefined ? o.yMax : mx + pad;
    if (o.minSpan && hi - lo < o.minSpan) {
      if (o.yMin !== undefined) hi = lo + o.minSpan;
      else { const c = (hi + lo) / 2; lo = Math.max(0, c - o.minSpan / 2); hi = lo + o.minSpan; }
    }
    (o.thr || []).forEach(x => { if (x.v > hi && x.v < hi * 1.6) hi = x.v * 1.08; });
    const X = t => L + ((t - t0) / o.windowMs) * w;
    const Y = v => T + h - ((v - lo) / (hi - lo || 1)) * h;
    let out = '';
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4, y = Y(v);
      out += `<line class="c-grid" x1="${L}" x2="${W - Rr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>
              <text class="c-ylab" x="${L - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${o.fmt ? o.fmt(v) : Math.round(v)}</text>`;
    }
    for (let m = 5; m >= 0; m--) {
      const x = X(t1 - m * 60000);
      out += `<text class="c-xlab" x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${m === 5 ? 'start' : m === 0 ? 'end' : 'middle'}">${m === 0 ? o.labels.now : o.labels.min(m)}</text>`;
    }
    (o.thr || []).forEach(x => {
      if (x.v < lo || x.v > hi) return;
      const y = Y(x.v);
      out += `<line class="c-thr" x1="${L}" x2="${W - Rr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>
              <text class="c-thr-l" x="${W - Rr - 4}" y="${(y - 5).toFixed(1)}" text-anchor="end">${x.label}</text>`;
    });
    let any = false;
    series.forEach(s => {
      let d = '', prev = null, last = null;
      s.data.forEach(p => {
        if (p.t < t0) return;
        d += (prev === null || p.t - prev > 9000 ? 'M' : 'L') + X(p.t).toFixed(1) + ' ' + Y(p.v).toFixed(1) + ' ';
        prev = p.t; last = p;
      });
      if (d) {
        any = true;
        out += `<path class="c-line ${s.cls}" d="${d}"/>`;
        if (last) out += `<circle class="c-dot ${s.cls}" cx="${X(last.t).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="3.5"/>`;
      }
    });
    if (!any) out += `<text class="c-empty" x="${W / 2}" y="${H / 2}" text-anchor="middle">${o.labels.none}</text>`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = out;
  }
  return { gaugeSVG, setGauge, line };
})();
