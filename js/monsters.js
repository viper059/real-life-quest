/* Real-life Quest — monsters at real places: map of nearby monsters, walk there, fight in a 3D scene, earn EXP.
   Safety first: fighting is a stand-still scene, blocked while you are moving, and starts with a warning. */
(() => {
  const { sb, S, $, esc, num, toast, rpc, openSheet, closeSheet } = App;
  const KIND = { slime: ['🟢', 'สไลม์'], goblin: ['👺', 'ก็อบลิน'], bat: ['🦇', 'ค้างคาว'], golem: ['🗿', 'โกเลม'], dragon: ['🐲', 'มังกร'] };
  const MOVING_MS = 2.5; // m/s — faster than a brisk walk means "on the move"
  // portrait tint per monster type (radial glow behind the emoji)
  const TINT = { slime: '#5fc46f', goblin: '#9ab84a', bat: '#9a74d8', golem: '#9fb0bf', dragon: '#e0573e' };
  // battle backdrop picked from words in the monster's name (staff name monsters after the place they stand at)
  const SCENES = [
    ['market', /ตลาด|ร้าน|แผง|พลาซ่า|ห้าง|market|mall|shop/i, 'ย่านตลาด'],
    ['water', /สะพาน|แม่น้ำ|คลอง|ริมน้ำ|ท่าน้ำ|ท่าเรือ|บึง|ทะเล|หาด|เขื่อน|bridge|river|lake|canal|beach/i, 'ริมน้ำ'],
    ['forest', /สวน|ป่า|อุทยาน|ดอย|เขา|ภู|park|forest|garden|tree/i, 'สวนและป่า'],
    ['city', /ถนน|ซอย|แยก|สถานี|ตึก|อาคาร|เมือง|วงเวียน|ลานจอด|street|road|city|station|bts|mrt/i, 'ในเมือง']
  ];
  const sceneOf = (m) => { const s = SCENES.find((x) => x[1].test((m && m.name) || '')); return s ? { id: s[0], label: s[2] } : { id: 'plain', label: '' }; };
  // P3 cleanup: UI chrome glyphs from App.icon (monster portraits stay emoji — they are the art)
  const ci = (n, sz, f) => (App.icon && App.icon(n, sz)) || f;
  const kindOf = (m) => KIND[m.kind] || ['👾', 'มอนสเตอร์'];
  const portrait = (m, sz) => `<span class="mon-portrait mp-port${sz ? ' ' + sz : ''}" style="--mt:${TINT[m.kind] || '#c9a86a'}" aria-hidden="true"><span class="mp-em">${kindOf(m)[0]}</span></span>`;
  // difficulty 1–5 shields from level 1–10 (screen readers get the words)
  const diff = (m) => {
    const n = Math.max(1, Math.min(5, Math.ceil((Number(m.level) || 1) / 2))), sh = (App.icon && App.icon('shield', 14)) || '🛡';
    return `<span class="mp-diff" role="img" aria-label="ความยาก ${n} จาก 5">${[1, 2, 3, 4, 5].map((i) => `<span class="${i <= n ? 'on' : ''}" aria-hidden="true">${sh}</span>`).join('')}</span>`;
  };
  let L = null, map = null, layer = null, M = null, timer = null;

  const loadScript = (src, test) => new Promise((res, rej) => {
    if (test()) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('โหลดไลบรารีไม่ได้')); document.head.appendChild(s);
  });
  function loadLeaflet() {
    if (!document.querySelector('link[href*="leaflet.min.css"]')) {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
    }
    return loadScript('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js', () => window.L).then(() => { L = window.L; });
  }
  // share avatar.js's loader so three.js is never downloaded twice
  const loadThree = () => (App.loadThree ? App.loadThree() : loadScript('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', () => window.THREE).then(() => window.THREE));

  // Thai reason + fix for every way getting the position can fail
  function posError(code) {
    const e = new Error(code === 1 ? 'ยังไม่ได้อนุญาตให้ใช้ตำแหน่ง' : code === 3 ? 'หาตำแหน่งนานเกินไป' : code === 'none' ? 'อุปกรณ์นี้หาตำแหน่งไม่ได้' : 'หาตำแหน่งไม่เจอ');
    e.geo = code; return e;
  }
  function getPos() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(posError('none'));
      navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed }),
        (er) => rej(posError(er && er.code)), { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
    });
  }

  let busy = false, failed = null;
  async function load() {
    const el = $('qsub-monster'); if (!el || busy) return;
    busy = true;
    if (!M) el.innerHTML = '<div class="mon-wait" role="status"><span class="mon-spin" aria-hidden="true"></span>กำลังหาตำแหน่งของคุณ…</div>';
    else { const b = $('monRetry'); if (b) { b.disabled = true; b.classList.add('busy'); } }
    try {
      const pos = await getPos();
      const { data, error } = await sb.rpc('nearby_monsters', { p_lat: pos.lat, p_lng: pos.lng });
      if (error) throw error;
      M = { pos, ...data }; failed = null;
      if (S.monSel && !M.monsters.some((m) => m.id === S.monSel)) S.monSel = null;
      render();
    } catch (e) { failed = e; M = M && !e.geo ? M : null; renderError(e); }
    busy = false;
  }
  function renderError(e) {
    const el = $('qsub-monster'); if (!el) return;
    const g = e.geo, help = g === 1 ? 'แตะปุ่มด้านล่าง แล้วเลือก “อนุญาต” · ถ้าเคยกดไม่อนุญาต ให้แตะไอคอนแม่กุญแจข้างช่องที่อยู่เว็บ → ตำแหน่ง → อนุญาต แล้วลองใหม่'
      : g === 3 || g === 2 ? 'ออกไปที่โล่งหรือใกล้หน้าต่าง เปิด GPS ในเครื่อง แล้วลองใหม่' : g === 'none' ? 'ลองเปิดแอปด้วยมือถือที่มี GPS' : '';
    el.innerHTML = `<div class="row between mon-head"><h1 style="font-size:24px">มอนสเตอร์</h1></div>
      <div class="card stack mon-fail" role="alert"><div class="mon-fail-ico" aria-hidden="true">${g ? ci('pin', 40, '📍') : ci('warn', 40, '⚠️')}</div>
        <b>${esc(g ? e.message : App.errText(e))}</b>${help ? `<span class="small muted">${help}</span>` : ''}
        ${g === 'none' ? '' : `<button class="btn primary mon-big" id="monRetry" type="button">${g === 1 ? 'อนุญาตตำแหน่ง แล้วลองใหม่' : 'ลองใหม่'}</button>`}</div>`;
  }
  App.loadMonsters = () => { load(); clearInterval(timer); timer = setInterval(() => { if (S.qsub === 'monster' && S.tab === 'board' && !document.hidden && $('sheet').classList.contains('hidden') && !document.querySelector('.battle')) load(); }, 30000); };

  const moving = () => M && M.pos.speed != null && M.pos.speed > MOVING_MS;
  const hhmm = (d) => new Date(d).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';
  // what the big button does for one monster: fight, walk closer, or a plain reason + a fix
  function status(m) {
    if (M.kills_today >= M.daily_max) return { st: 'done', ok: false, text: `วันนี้สู้ครบ ${M.daily_max} ตัวแล้ว — มาใหม่พรุ่งนี้`, btn: 'ครบโควตาวันนี้' };
    if (m.rest_until && new Date(m.rest_until) > Date.now()) return { st: 'rest', ok: false, text: `ตัวนี้กำลังพัก กลับมาได้ ${hhmm(m.rest_until)}`, btn: 'รอให้ฟื้นตัว', fix: 'other' };
    if (!m.in_range) return { st: 'far', ok: false, text: `ห่าง ${num(m.distance_m)} ม. — ต้องเข้าใกล้ให้เหลือไม่เกิน ${M.radius_m} ม.`, btn: 'เข้าใกล้', go: true };
    if (moving()) return { st: 'moving', ok: false, text: 'คุณกำลังเคลื่อนที่ — หยุดยืนในที่ปลอดภัยก่อนจึงสู้ได้', btn: 'หยุดแล้ว ตรวจใหม่', fix: 'refresh' };
    return { st: 'ok', ok: true, text: 'อยู่ในระยะแล้ว — สู้ได้เลย!', btn: 'สู้' };
  }
  function pick() {
    const list = M.monsters; if (!list.length) return null;
    const sel = list.find((m) => m.id === S.monSel); if (sel) return sel;
    return list.slice().sort((a, b) => (status(b).ok - status(a).ok) || (a.distance_m - b.distance_m))[0];
  }

  async function render() {
    const el = $('qsub-monster'); if (!el || !M) return;
    const t = pick(), s = t && status(t), k = t && (KIND[t.kind] || ['👾', 'มอนสเตอร์']);
    const others = t ? M.monsters.filter((m) => m.id !== t.id) : [];
    el.innerHTML = `<div class="row between mon-head"><h1 style="font-size:24px">มอนสเตอร์</h1>
        <button class="btn sec" id="monRetry" type="button" aria-label="หาตำแหน่งใหม่">${ci('pin', 18, '📍')} ตำแหน่งใหม่</button></div>
      <div class="mon-quota small"><span>สู้แล้ววันนี้ <b>${M.kills_today}/${M.daily_max}</b> ตัว</span><div class="bar"><div style="width:${Math.min(100, Math.round(M.kills_today / M.daily_max * 100))}%;background:var(--exp)"></div></div></div>
      ${t ? `<div class="card wood mon-hero st-${s.st}">
        ${portrait(t)}
        <div class="frame mp-plate"><div class="mp-l1"><b class="mon-name">${esc(t.name)}</b> <span class="rank">Lv.${t.level}</span></div>
          <div class="mp-l2"><span class="small muted">${sceneOf(t).label ? esc(sceneOf(t).label) + ' · ' : ''}ห่าง ${num(t.distance_m)} ม.</span>${diff(t)}</div></div>
        <div class="mon-info small mp-reward">${k[1]} · รางวัล +${num(t.exp)} EXP${t.gold ? ` · +${num(t.gold)} G` : ''}</div>
        <p class="mon-why" role="status">${esc(s.text)}</p>
        ${s.go ? `<div class="mon-dist" aria-hidden="true"><span>${num(t.distance_m)} ม.</span><div class="bar dark"><div style="width:${Math.max(4, Math.min(100, Math.round(M.radius_m / Math.max(t.distance_m, 1) * 100)))}%;background:var(--gold-500)"></div></div><span>${M.radius_m} ม.</span></div>` : ''}
        ${s.ok ? `<button class="btn action mon-big" data-fight="${esc(t.id)}" type="button">${ci('sword', 22, '⚔️')} สู้</button>`
          : s.go ? `<a class="btn primary mon-big" href="${App.navUrl(t.lat, t.lng)}" target="_blank" rel="noopener">${ci('map', 20, '🚶')} เข้าใกล้ (เปิดเส้นทางเดิน)</a>
            <button class="btn sec" id="monRetry2" type="button">ถึงแล้ว — ตรวจตำแหน่งใหม่</button>`
          : s.fix === 'refresh' ? `<button class="btn primary mon-big" id="monRetry2" type="button">${s.btn}</button>`
          : `<button class="btn mon-big" type="button" disabled>${s.btn}</button>${s.fix === 'other' && others.length ? '<span class="small" style="color:var(--on-wood-muted);text-align:center">เลือกตัวอื่นด้านล่างได้</span>' : ''}`}
        <span class="small mon-safe">${ci('warn', 16, '⚠️')} ห้ามเล่นขณะเดินข้ามถนน ขี่ หรือขับรถ</span>
      </div>` : `<div class="empty">ยังไม่มีมอนสเตอร์ในรัศมี 5 กม. จากคุณ<br><span class="small muted">ทีมงานจะวางมอนสเตอร์ตามสถานที่ต่าง ๆ เรื่อย ๆ — แวะมาดูใหม่นะ</span></div>`}
      ${others.length ? `<h2 class="mon-sub">ตัวอื่นใกล้ ๆ</h2><div class="stack" style="gap:8px">${others.map((m) => { const x = status(m); return `<button type="button" class="mon-row st-${x.st}" data-monsel="${esc(m.id)}">
          ${portrait(m, 'sm')}<span class="mon-row-main"><b>${esc(m.name)}</b> <span class="small">Lv.${m.level}</span>${diff(m)}<span class="small mon-row-st">${x.ok ? '✓ สู้ได้เลย' : esc(x.text)}</span></span><span class="mon-row-go" aria-hidden="true">›</span></button>`; }).join('')}</div>` : ''}
      ${M.monsters.length ? '<details class="mon-mapbox" id="monMapBox"' + (S.monMap ? ' open' : '') + '><summary class="btn sec mon-mapbtn"><span class="mm-show">' + ci('map', 18, '🗺️') + ' ดูแผนที่</span><span class="mm-hide">ซ่อนแผนที่</span></summary><div id="monMap" class="radar" aria-label="แผนที่มอนสเตอร์"></div></details>' : ''}`;
    if (S.monMap) drawMap();
  }
  async function drawMap() {
    const box = $('monMap'); if (!box || !M) return;
    try { await loadLeaflet(); } catch (e) { box.innerHTML = '<div class="empty">โหลดแผนที่ไม่ได้ — ใช้รายการด้านบนแทนได้</div>'; return; }
    if (!$('monMap')) return;
    if (map) { map.remove(); map = null; }
    map = L.map('monMap', { zoomControl: true }).setView([M.pos.lat, M.pos.lng], 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    layer = L.layerGroup().addTo(map);
    L.circleMarker([M.pos.lat, M.pos.lng], { radius: 8, color: '#1f6f6b', fillColor: '#1f6f6b', fillOpacity: 0.9 }).addTo(layer).bindTooltip('คุณอยู่ที่นี่');
    M.monsters.forEach((m) => {
      L.circle([m.lat, m.lng], { radius: M.radius_m, color: '#b3261e', fillColor: '#b3261e', fillOpacity: 0.12, weight: 1 }).addTo(layer);
      L.marker([m.lat, m.lng], { icon: L.divIcon({ className: 'mon-pin', html: (KIND[m.kind] || ['👾'])[0], iconSize: [34, 34], iconAnchor: [17, 17] }) }).addTo(layer)
        .bindPopup(`<b>${esc(m.name)}</b> Lv.${m.level}<br>ห่าง ${num(m.distance_m)} ม.`);
    });
    setTimeout(() => map && map.invalidateSize(), 50);
  }

  /* ---------- monster models ---------- */
  function buildMonster(T, kind, level) {
    const g = new T.Group(), mat = (c) => new T.MeshStandardMaterial({ color: c, roughness: 0.7 });
    const add = (w, h, d, c, x, y, z) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y, z); g.add(m); return m; };
    const eyes = (y, z, s) => { add(s, s, 0.05, 0xffffff, -0.3, y, z); add(s, s, 0.05, 0xffffff, 0.3, y, z); add(s * 0.4, s * 0.4, 0.06, 0x111111, -0.3, y, z + 0.02); add(s * 0.4, s * 0.4, 0.06, 0x111111, 0.3, y, z + 0.02); };
    if (kind === 'slime') { add(1.8, 1.2, 1.6, 0x58c46a, 0, 0.6, 0); eyes(0.85, 0.82, 0.3); }
    else if (kind === 'goblin') { add(1.1, 1.3, 0.8, 0x6a9a3a, 0, 1.0, 0); add(1.0, 0.9, 0.9, 0x7bb049, 0, 2.0, 0); add(0.5, 0.2, 0.1, 0x6a9a3a, -0.75, 2.15, 0); add(0.5, 0.2, 0.1, 0x6a9a3a, 0.75, 2.15, 0); eyes(2.05, 0.46, 0.22); add(0.3, 1.0, 0.3, 0x6a9a3a, -0.75, 1.0, 0); add(0.3, 1.0, 0.3, 0x6a9a3a, 0.75, 1.0, 0); }
    else if (kind === 'bat') { add(0.9, 0.9, 0.7, 0x3a2f4a, 0, 1.4, 0); add(1.6, 0.12, 0.8, 0x2a2238, -1.3, 1.6, 0).rotation.z = 0.35; add(1.6, 0.12, 0.8, 0x2a2238, 1.3, 1.6, 0).rotation.z = -0.35; eyes(1.5, 0.37, 0.18); add(0.12, 0.3, 0.1, 0x3a2f4a, -0.25, 2.0, 0); add(0.12, 0.3, 0.1, 0x3a2f4a, 0.25, 2.0, 0); }
    else if (kind === 'golem') { add(1.8, 1.8, 1.2, 0x8a8a8a, 0, 1.3, 0); add(1.0, 0.9, 0.9, 0x9a9a9a, 0, 2.7, 0); add(0.7, 1.6, 0.7, 0x7a7a7a, -1.35, 1.3, 0); add(0.7, 1.6, 0.7, 0x7a7a7a, 1.35, 1.3, 0); eyes(2.75, 0.47, 0.2); }
    else { add(1.6, 1.3, 2.4, 0xb3261e, 0, 1.3, 0); add(0.9, 0.9, 1.0, 0xc4372f, 0, 2.1, 1.4); add(0.15, 0.5, 0.15, 0xf3e6c8, -0.3, 2.7, 1.3); add(0.15, 0.5, 0.15, 0xf3e6c8, 0.3, 2.7, 1.3);
      add(2.0, 0.12, 1.2, 0x8a1a14, -1.7, 2.0, 0).rotation.z = 0.5; add(2.0, 0.12, 1.2, 0x8a1a14, 1.7, 2.0, 0).rotation.z = -0.5; add(0.2, 0.2, 0.05, 0xffd24a, -0.25, 2.25, 1.92); add(0.2, 0.2, 0.05, 0xffd24a, 0.25, 2.25, 1.92); }
    const s = 0.9 + level * 0.05; g.scale.set(s, s, s);
    return g;
  }

  /* ---------- battle backdrop: painted scene behind the 3D canvas (original silhouettes, CSS sky + ground) ---------- */
  const GROUND = { plain: 0x6f7a3e, market: 0x8a6a4a, water: 0x7f7468, forest: 0x4f6a35, city: 0x5c5866 };
  function sceneArt(id) {
    const P = [], r = (x, y, w, h, f, o) => P.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${o != null ? ` opacity="${o}"` : ''}/>`);
    const hills = (y, f, o) => P.push(`<path d="M0 ${y} Q50 ${y - 34} 110 ${y - 12} T230 ${y - 18} T340 ${y - 8} T400 ${y - 20} V260 H0Z" fill="${f}" opacity="${o}"/>`);
    const cloud = (x, y, s) => P.push(`<g fill="#fff6e0" opacity=".45"><ellipse cx="${x}" cy="${y}" rx="${26 * s}" ry="${9 * s}"/><ellipse cx="${x + 14 * s}" cy="${y - 6 * s}" rx="${15 * s}" ry="${9 * s}"/></g>`);
    if (id === 'market') {
      P.push('<circle cx="300" cy="70" r="30" fill="#ffe6a8" opacity=".55"/><circle cx="300" cy="70" r="20" fill="#fff0c8" opacity=".8"/>'); cloud(90, 50, 1.1);
      for (let i = 0; i < 7; i++) r(i * 62 - 8, 150 - (i % 3) * 22, 52, 140, '#6e4a3c', 0.55);
      for (let i = 0; i < 5; i++) {
        const x = i * 90 - 20;
        r(x + 4, 196, 5, 64, '#3a2416'); r(x + 77, 196, 5, 64, '#3a2416'); r(x, 226, 86, 34, '#5a3a26');
        P.push(`<path d="M${x - 6} 200 L${x + 6} 176 H${x + 80} L${x + 92} 200Z" fill="#f3e2bd"/>`);
        for (let k = 0; k < 4; k++) P.push(`<path d="M${x + 6 + k * 19} 176 h9.5 l-3 24 h-12.5z" fill="${i % 2 ? '#2f6f6a' : '#b3392a'}"/>`);
        P.push(`<path d="M${x - 6} 200 q8 7 16 0 q8 7 16 0 q8 7 16 0 q8 7 16 0 q8 7 16 0 q8 7 16 0" fill="none" stroke="${i % 2 ? '#2f6f6a' : '#b3392a'}" stroke-width="3"/>`);
      }
      P.push('<path d="M0 140 Q100 162 200 146 T400 150" fill="none" stroke="#3a2416" stroke-width="1.2" opacity=".7"/>');
      [30, 90, 150, 210, 270, 330, 390].forEach((x, i) => P.push(`<circle cx="${x}" cy="${148 + (i % 2) * 5}" r="11" fill="#ffd27a" opacity=".22"/><circle cx="${x}" cy="${148 + (i % 2) * 5}" r="5" fill="#ffb84a"/>`));
    } else if (id === 'water') {
      hills(190, '#6f8aa0', 0.55); hills(212, '#55707a', 0.7); cloud(70, 60, 1.2); cloud(300, 40, 1);
      P.push('<path d="M-10 168 H410 V184 H-10Z" fill="#5e4a3e"/>');
      P.push('<path d="M-10 184 H410 V214 H352 A42 30 0 0 0 268 214 H242 A42 30 0 0 0 158 214 H132 A42 30 0 0 0 48 214 H-10Z" fill="#6e5848"/>');
      for (let x = -4; x < 410; x += 14) r(x, 154, 3, 14, '#5e4a3e');
      r(-10, 152, 420, 4, '#5e4a3e');
      [0, 120, 230, 336].forEach((x) => r(x - 6, 214, 22, 46, '#57463a'));
      P.push('<g stroke="#e6f4f6" stroke-width="2" stroke-linecap="round" opacity=".5"><path d="M30 238h40M150 246h28M260 236h46M340 250h30M90 254h22"/></g>');
    } else if (id === 'forest') {
      hills(178, '#7fa07a', 0.45);
      for (let i = 0; i < 12; i++) { const x = i * 36 - 6, h = 60 + (i * 37) % 34; P.push(`<path d="M${x} ${214 - h} L${x + 22} 214 H${x - 22}Z" fill="#3f5f3a" opacity=".7"/>`); }
      P.push('<g fill="#fff6c8" opacity=".09"><path d="M120 0 L170 0 L230 260 L150 260Z"/><path d="M260 0 L290 0 L330 260 L280 260Z"/></g>');
      for (let i = 0; i < 6; i++) {
        const x = i * 78 - 10 + (i % 2) * 10, y = 196 - (i % 3) * 8;
        r(x - 5, y, 10, 64, '#3a2a1c');
        P.push(`<g fill="${i % 2 ? '#2f4b2a' : '#35552e'}"><circle cx="${x}" cy="${y - 10}" r="30"/><circle cx="${x - 22}" cy="${y + 6}" r="20"/><circle cx="${x + 22}" cy="${y + 4}" r="22"/></g>`);
      }
    } else if (id === 'city') {
      for (let i = 0; i < 9; i++) r(i * 46 - 8, 120 - (i * 53) % 60, 40, 160, '#4b3f63', 0.65);
      for (let i = 0; i < 7; i++) {
        const x = i * 60 - 4, h = 70 + (i * 41) % 70, y = 230 - h;
        r(x, y, 52, h + 30, '#2e2740');
        for (let wy = y + 10; wy < 222; wy += 16) for (let wx = x + 8; wx < x + 46; wx += 14) if ((wx * 7 + wy * 3 + i) % 5) r(wx, wy, 6, 8, '#ffd27a', 0.75);
      }
      P.push('<circle cx="330" cy="34" r="14" fill="#fff0d0" opacity=".8"/><circle cx="336" cy="30" r="12" fill="#5a4778"/>');
    } else {
      cloud(80, 50, 1.3); cloud(290, 70, 1); cloud(200, 30, 0.8);
      hills(176, '#8a6f8a', 0.45);
      P.push('<g fill="#5a4a5a" opacity=".55"><rect x="300" y="122" width="12" height="40"/><rect x="316" y="132" width="22" height="30"/><path d="M298 124 l8 -14 l8 14z M314 134 l13 -16 l13 16z"/></g>');
      hills(206, '#5e6e3c', 0.9);
      [[40, 222], [130, 230], [360, 226]].forEach(([x, y]) => P.push(`<path d="M${x - 14} ${y} q4 -14 14 -12 q12 -2 14 12z" fill="#4a4636"/>`));
    }
    return `<svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">${P.join('')}</svg>`;
  }

  /* ---------- battle scene (Ragnarok-style: click the monster, auto-attack, skills, HP/SP, damage numbers) ---------- */
  function buildHero(T) {
    const g = new T.Group(), mat = (c) => new T.MeshStandardMaterial({ color: c, roughness: 0.7 });
    const part = (w, h, d, c, x, y, z, parent) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y, z); (parent || g).add(m); return m; };
    part(0.45, 0.9, 0.5, 0x3a2f4a, -0.25, 0.45, 0); part(0.45, 0.9, 0.5, 0x3a2f4a, 0.25, 0.45, 0);          // legs
    part(1.1, 1.1, 0.7, 0x1f6f6b, 0, 1.45, 0);                                                                // torso
    part(1.14, 0.18, 0.74, 0xc9a86a, 0, 1.0, 0);                                                               // belt
    part(0.8, 0.8, 0.8, 0xf1c9a0, 0, 2.4, 0); part(0.86, 0.3, 0.86, 0x5a3d27, 0, 2.8, 0);                    // head + hair
    part(0.12, 0.12, 0.05, 0x111111, -0.18, 2.42, 0.41); part(0.12, 0.12, 0.05, 0x111111, 0.18, 2.42, 0.41); // eyes
    part(0.35, 1.0, 0.35, 0xf1c9a0, -0.75, 1.45, 0);                                                           // off arm
    const arm = new T.Group(); arm.position.set(0.75, 1.9, 0); g.add(arm);                                     // sword arm (pivot at shoulder)
    part(0.35, 1.0, 0.35, 0xf1c9a0, 0, -0.45, 0, arm);
    part(0.12, 1.5, 0.3, 0xdfe6ee, 0, -0.45, 0.45, arm).rotation.x = 0.1; part(0.5, 0.12, 0.2, 0xc9a86a, 0, -0.95, 0.4, arm);
    g.userData.arm = arm; return g;
  }

  async function startFight(id) {
    const m = M.monsters.find((x) => x.id === id); if (!m) return;
    let T; try { T = await loadThree(); } catch (e) { return toast('โหลดฉากต่อสู้ไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่', true); }
    let sp; try { sp = await getPos(); } catch (e) { return toast((e && e.message) || 'หาตำแหน่งไม่ได้', true); }
    if (!(await rpc('start_fight', { p_monster: m.id, p_lat: sp.lat, p_lng: sp.lng, p_acc: sp.acc }))) return;   // the server starts the clock
    const P = S.profile || {}, lv = P.base_level || 1, st = { str: P.str || 1, agi: P.agi || 1, vit: P.vit || 1, int: P.int || 1, dex: P.dex || 1, luk: P.luk || 1 };
    if (S.cards && S.deck) ['main_card', 'support1', 'support2', 'support3'].forEach((k) => { const c = S.cards.find((x) => x.id === S.deck[k]); if (c) Object.entries(c.stats || {}).forEach(([s, v]) => { if (s in st) st[s] += v; }); });
    const maxHp = 100 + st.vit * 20 + lv * 10, maxSp = 30 + st.int * 3, atk = 8 + st.str * 2 + lv;
    const aInt = Math.max(0.55, 1.5 - st.agi * 0.04), mMax = m.hp * 12, mAtk = 3 + m.level * 2.5, mInt = { bat: 1.4, golem: 2.2, dragon: 2.0 }[m.kind] || 1.8;
    const hitCh = Math.min(0.98, Math.max(0.5, 0.75 + (st.dex - m.level) * 0.03)), critCh = Math.min(0.4, 0.02 + st.luk * 0.01), fleeCh = Math.min(0.5, 0.03 + st.agi * 0.01);
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const BASH = { sp: 10, cd: 4 }, HEAL = { sp: 15, cd: 8 };
    let pHp = maxHp, pSp = maxSp, mHp = mMax, engaged = false, over = false, done = false, ended = false, celebrated = false, attacks = 0, t0 = null, last = null, aT = 0, mT = 0, spT = 0, bashCd = 0, healCd = 0, swing = -9, lunge = -9, mShake = -9, mFlash = -9, hFlash = -9, deadAt = -9, raf = 0;
    const sc = sceneOf(m), ic = (n, f) => (App.icon && App.icon(n, 26)) || f;
    const pname = (P.display_name || P.username) || 'นักผจญภัย';
    const meter = (idv, cls, label, now, max, txt) => `<div class="meter lg ${cls}" id="${idv}" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${now}" style="--pct:100"><i></i><b class="meter-l">${txt}</b></div>`;
    const skill = (idv, ico, name, cost, aria) => `<button class="b-sk" id="${idv}" type="button" aria-label="${aria}"><span class="b-ic" aria-hidden="true">${ico}</span><small>${name}</small>${cost ? `<span class="b-cost" aria-hidden="true">${cost} SP</span>` : ''}<span class="b-cdt" aria-hidden="true"></span></button>`;

    const ov = document.createElement('div'); ov.className = 'battle b3 sc-' + sc.id;
    ov.innerHTML = `<div class="b-top"><div class="frame b-plate b-mon">${portrait(m, 'xs')}<div class="b-pm"><div class="b-pl1"><b>${esc(m.name)}</b><span class="rank">Lv.${m.level}</span></div>
        ${meter('bMHp', 'hp', 'HP มอนสเตอร์', mMax, mMax, `HP ${mMax}/${mMax}`)}</div></div>
        <button class="btn sec b-flee" id="bFlee" type="button">${ci('exit', 20, '🏃')} หนี</button></div>
      <div class="b-stage" id="bStage"><div class="b-scene" aria-hidden="true">${sceneArt(sc.id)}</div><div class="b-flash" id="bFlash" aria-hidden="true"></div>
        ${sc.label ? `<div class="b-place small" aria-hidden="true">${esc(sc.label)}</div>` : ''}<div class="b-hint small" id="bHint">แตะมอนสเตอร์เพื่อเริ่มโจมตี</div></div>
      <div class="b-hud"><div class="frame b-plate b-me"><div class="b-pl1"><b>${esc(pname)}</b><span class="rank">Lv.${lv}</span></div>
          ${meter('bHp', 'hp', 'HP ของคุณ', maxHp, maxHp, `HP ${maxHp}/${maxHp}`)}
          ${meter('bSp', 'b-spm', 'SP ของคุณ', maxSp, maxSp, `SP ${maxSp}/${maxSp}`)}</div>
        <div class="b-skills">${skill('bAtk', ic('sword', '⚔️'), 'โจมตี', 0, 'โจมตีอัตโนมัติ')}${skill('bBash', ic('bolt', '💥'), 'Bash', BASH.sp, `Bash โจมตีแรง ใช้ ${BASH.sp} SP`)}${skill('bHeal', ic('vit', '✨'), 'ฮีล', HEAL.sp, `ฮีล ฟื้น HP ใช้ ${HEAL.sp} SP`)}</div></div>`;
    document.body.appendChild(ov); document.body.style.overflow = 'hidden';
    const $b = (x) => ov.querySelector('#' + x), stage = $b('bStage');

    let renderer;
    try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); }
    catch (e) { ov.remove(); document.body.style.overflow = ''; return toast('เครื่องนี้ยังเปิดฉากต่อสู้ 3 มิติไม่ได้', true); }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setClearColor(0x000000, 0); stage.prepend(renderer.domElement);
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(42, 1, 0.1, 80);
    scene.add(new T.HemisphereLight(0xfff3d6, 0x3a2618, 1.0)); const dl = new T.DirectionalLight(0xffffff, 0.8); dl.position.set(4, 8, 6); scene.add(dl);
    const gcol = GROUND[sc.id] || GROUND.plain;
    const ground = new T.Mesh(new T.CylinderGeometry(4.1, 4.3, 0.24, 48), new T.MeshStandardMaterial({ color: gcol, roughness: 0.95 })); ground.position.y = -0.12; scene.add(ground);
    const ring = new T.Mesh(new T.RingGeometry(3.8, 3.98, 48), new T.MeshBasicMaterial({ color: 0xe8b13a, side: T.DoubleSide, transparent: true, opacity: 0.75 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; scene.add(ring);
    const shadowMat = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
    const blob = (r) => { const s = new T.Mesh(new T.CircleGeometry(r, 24), shadowMat); s.rotation.x = -Math.PI / 2; s.position.y = 0.02; scene.add(s); return s; };
    const HX = -1.75, MX = 1.85, hero = buildHero(T), mon = buildMonster(T, m.kind, m.level); hero.position.set(HX, 0, 0); hero.rotation.y = Math.PI / 2 - 0.45; mon.position.set(MX, 0, 0); mon.rotation.y = -Math.PI / 2 + 0.45; scene.add(hero, mon);
    const hShadow = blob(0.75), mShadow = blob(0.95 + m.level * 0.06); hShadow.position.x = HX; mShadow.position.x = MX;
    const matsOf = (g) => { const a = []; g.traverse((o) => { if (o.material && o.material.emissive) a.push(o.material); }); return a; };
    const monMats = matsOf(mon), heroMats = matsOf(hero); let monLit = false, heroLit = false;
    // frame both fighters (a level-10 dragon is much wider than a slime)
    scene.updateMatrixWorld(true);
    const bb = new T.Box3().setFromObject(hero).union(new T.Box3().setFromObject(mon)), cx = (bb.min.x + bb.max.x) / 2, halfW = Math.max(3.2, (bb.max.x - bb.min.x) / 2) + 1.1;
    const fit = () => {
      const w = stage.clientWidth || 320, h = stage.clientHeight || 400; renderer.setSize(w, h); cam.aspect = w / h;
      const d = Math.max(8.5, Math.min(24, halfW / (Math.tan(cam.fov * Math.PI / 360) * cam.aspect) + 1.5));
      cam.position.set(cx, d * 0.3, d); cam.lookAt(cx, 1.45, 0); cam.updateProjectionMatrix();
      // line the painted horizon up with where the 3D ground meets the sky
      const v = new T.Vector3(cx, 0, -60).project(cam); stage.style.setProperty('--hz', Math.max(18, Math.min(62, (-v.y * 0.5 + 0.5) * 100)).toFixed(1) + '%');
    };
    fit(); window.addEventListener('resize', fit);

    const screenOf = (obj, dy) => { const v = new T.Vector3(); obj.getWorldPosition(v); v.y += dy; v.project(cam); return [(v.x * 0.5 + 0.5) * stage.clientWidth, (-v.y * 0.5 + 0.5) * stage.clientHeight]; };
    const float = (obj, dy, text, cls) => {
      const [x, y] = screenOf(obj, dy), n = document.createElement('div'); n.className = 'b-num ' + (cls || ''); n.setAttribute('aria-hidden', 'true'); n.textContent = text;
      n.style.left = (x + (Math.random() - 0.5) * 28) + 'px'; n.style.top = y + 'px'; stage.appendChild(n); setTimeout(() => n.remove(), cls === 'crit' ? 1150 : 950);
    };
    const shake = () => { if (reduced) return; stage.classList.remove('b-shake'); void stage.offsetWidth; stage.classList.add('b-shake'); };
    const flashRed = () => { if (reduced) return; const f = $b('bFlash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); };
    // meters + skill buttons: only touch the DOM when a shown value changes
    const seen = {};
    const setMeter = (idv, val, max, label) => {
      const v = Math.max(0, Math.round(val)), k = v + '/' + max; if (seen[idv] === k) return; seen[idv] = k;
      const el = $b(idv); el.style.setProperty('--pct', (v / max * 100).toFixed(1)); el.setAttribute('aria-valuenow', v); el.querySelector('.meter-l').textContent = `${label} ${v}/${max}`;
    };
    const setSkill = (idv, cd, cdMax, cost) => {
      const b = $b(idv), lack = pSp < cost, dis = lack || cd > 0 || over, sec = cd > 0 ? Math.ceil(cd) : 0, p = cd > 0 ? (cd / cdMax).toFixed(3) : '0';
      const k = `${dis}|${lack}|${sec}|${p}`; if (seen[idv] === k) return; seen[idv] = k;
      b.disabled = dis; b.classList.toggle('nosp', lack && !over); b.classList.toggle('cooling', cd > 0);
      b.style.setProperty('--cd', p); b.querySelector('.b-cdt').textContent = sec ? sec + 's' : '';
    };
    const bars = () => { setMeter('bMHp', mHp, mMax, 'HP'); setMeter('bHp', pHp, maxHp, 'HP'); setMeter('bSp', Math.floor(pSp), maxSp, 'SP'); setSkill('bBash', bashCd, BASH.cd, BASH.sp); setSkill('bHeal', healCd, HEAL.cd, HEAL.sp); };
    const rnd = () => 0.9 + Math.random() * 0.2;
    const engage = () => { if (over) return; engaged = true; $b('bHint').style.display = 'none'; $b('bAtk').classList.add('on'); };
    const heroHit = (mult, sure) => {
      attacks += 1; swing = lunge = performance.now() / 1000;
      if (!sure && Math.random() > hitCh) return float(mon, 2.6, 'MISS', 'miss');
      const crit = Math.random() < critCh, dmg = Math.max(1, Math.round(atk * mult * rnd() * (crit ? 1.6 : 1)));
      mHp -= dmg; mShake = mFlash = performance.now() / 1000; float(mon, 2.6, String(dmg), crit ? 'crit' : mult > 1 ? 'hit big' : 'hit');
      if (crit || mult > 1) shake();
    };
    const monHit = () => {
      if (Math.random() < fleeCh) return float(hero, 3.2, 'MISS', 'miss');
      const dmg = Math.max(1, Math.round((mAtk * rnd()) - st.vit * 0.4)); pHp -= dmg; hFlash = performance.now() / 1000; float(hero, 3.2, '-' + dmg, 'hurt');
      shake(); flashRed();
    };
    const finish = async (won) => {
      if (ended) return; ended = true; over = true; engaged = false; bars(); $b('bAtk').classList.remove('on');
      const box = document.createElement('div'); box.className = 'mon-win b-end frame light'; box.setAttribute('role', 'status');
      if (!won) {
        box.classList.add('b-lose');
        box.innerHTML = `<span class="seal teal" aria-hidden="true">${(App.icon && App.icon('shield', 24)) || '🛡'}</span><b class="b-endt">เกือบแล้ว!</b>
          <p class="b-endp">${esc(m.name)} ยังรออยู่ที่เดิม — พักหายใจสักครู่ แล้วลองอีกครั้งได้เลย</p>
          <p class="b-endp muted small">เคล็ดลับ: กด ฮีล ตอน HP เหลือน้อย · ใส่การ์ดในเด็คเพื่อเพิ่มค่าสถานะ</p>
          <div class="b-endb"><button class="btn action" id="bRetry" type="button">สู้อีกครั้ง</button><button class="btn sec" id="bClose" type="button">กลับ</button></div>`;
        stage.appendChild(box); $b('bClose').onclick = close; $b('bRetry').onclick = () => { close(); startFight(m.id); }; $b('bRetry').focus({ preventScroll: true }); return;
      }
      deadAt = performance.now() / 1000; if (reduced) mon.visible = false;
      box.innerHTML = `<span class="seal gold" aria-hidden="true">${(App.icon && App.icon('sword', 24)) || '🏆'}</span><b class="b-endt">ชนะแล้ว!</b><p class="b-endp small">กำลังบันทึกรางวัล…</p>`; stage.appendChild(box);
      const dur = Math.max(0.1, (performance.now() - t0) / 1000);
      let p = M.pos; try { p = await getPos(); } catch (_) { /* keep the position the fight started at */ }
      const r = await rpc('defeat_monster', { p_monster: m.id, p_lat: p.lat, p_lng: p.lng, p_taps: attacks, p_duration_s: dur, p_acc: p.acc });
      const okR = r && r !== true;
      box.innerHTML = okR ? `<span class="seal gold" aria-hidden="true">${(App.icon && App.icon('sword', 24)) || '🏆'}</span><b class="b-endt">ชนะแล้ว!</b><p class="b-endp">+${num(r.exp)} EXP${r.gold ? ` · +${num(r.gold)} G` : ''}</p><div class="b-endb"><button class="btn primary" id="bClose" type="button">เสร็จสิ้น</button></div>`
        : `<span class="seal" aria-hidden="true">!</span><b class="b-endt">บันทึกชัยชนะไม่ได้</b><p class="b-endp small">ดูข้อความแจ้งเตือนด้านบน</p><div class="b-endb"><button class="btn sec" id="bClose" type="button">ปิด</button></div>`;
      $b('bClose').onclick = close;
      // the victory moment: one banner per fight, then back to the monster list
      if (okR && App.celebrate && !celebrated) {
        celebrated = true;
        App.celebrate({ kind: 'win', title: 'ชนะแล้ว!', sub: m.name + (sc.label ? ' · ' + sc.label : ''), exp: r.exp, gold: r.gold }).then(() => close());
      }
    };
    const frame = (ts) => {
      if (done) return;
      const now = ts / 1000, dt = last == null ? 0 : Math.min(0.1, now - last); last = now;
      if (!over && engaged) {
        if (t0 == null) t0 = performance.now();
        aT += dt; mT += dt;
        if (aT >= aInt) { aT = 0; heroHit(1); }
        if (mT >= mInt) { mT = 0; monHit(); }
        if (mHp <= 0) finish(true); else if (pHp <= 0) finish(false);
      }
      if (!over) { spT += dt; if (spT >= 2 && pSp < maxSp) { spT = 0; pSp = Math.min(maxSp, pSp + 1); } bashCd = Math.max(0, bashCd - dt); healCd = Math.max(0, healCd - dt); }
      bars();
      const t = performance.now() / 1000, sw = t - swing, lg = t - lunge, sh = t - mShake;
      hero.userData.arm.rotation.x = sw < 0.3 && !reduced ? -Math.sin(sw / 0.3 * Math.PI) * 2.2 : 0;
      hero.position.x = HX + (lg < 0.3 && !reduced ? Math.sin(lg / 0.3 * Math.PI) * 0.9 : 0);
      mon.position.x = MX + (sh < 0.2 && !reduced ? Math.sin(sh * 50) * 0.15 : 0);
      if (!reduced) { hero.position.y = Math.abs(Math.sin(now * 2)) * 0.05; if (!over) mon.position.y = Math.abs(Math.sin(now * 2 + 1)) * 0.1; }
      hShadow.position.x = hero.position.x; mShadow.position.x = mon.position.x;
      // hit flash: the struck model glows for a blink
      const mOn = !reduced && t - mFlash < 0.1, hOn = !reduced && t - hFlash < 0.12;
      if (mOn !== monLit) { monLit = mOn; monMats.forEach((x) => x.emissive.setHex(mOn ? 0x7a5a3a : 0x000000)); }
      if (hOn !== heroLit) { heroLit = hOn; heroMats.forEach((x) => x.emissive.setHex(hOn ? 0x8a1a10 : 0x000000)); }
      if (over && mHp <= 0 && mon.visible) {
        const k = t - deadAt; mon.rotation.z = Math.min(Math.PI / 2, k * 4); mon.position.y = -Math.max(0, k - 0.35) * 1.5;
        if (k > 0.9) { mon.visible = false; mShadow.visible = false; }
      }
      renderer.render(scene, cam); raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const ray = new T.Raycaster();
    renderer.domElement.addEventListener('pointerdown', (ev) => { const r = renderer.domElement.getBoundingClientRect(); ray.setFromCamera({ x: ((ev.clientX - r.left) / r.width) * 2 - 1, y: -((ev.clientY - r.top) / r.height) * 2 + 1 }, cam); if (ray.intersectObject(mon, true).length) engage(); });
    $b('bAtk').onclick = engage;
    $b('bBash').onclick = () => { if (over || pSp < BASH.sp || bashCd > 0) return; engage(); pSp -= BASH.sp; bashCd = BASH.cd; heroHit(2.5, true); };
    $b('bHeal').onclick = () => { if (over || pSp < HEAL.sp || healCd > 0) return; engage(); pSp -= HEAL.sp; healCd = HEAL.cd; const h = Math.round(maxHp * 0.25); pHp = Math.min(maxHp, pHp + h); float(hero, 3.2, '+' + h, 'heal'); };
    // leaving the fight frees everything: animation loop, listeners, geometries, materials, GPU context
    function close() {
      if (done) return; done = true; cancelAnimationFrame(raf);
      window.removeEventListener('resize', fit); window.removeEventListener('popstate', close); window.removeEventListener('hashchange', close);
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const mm = o.material; if (mm) (Array.isArray(mm) ? mm : [mm]).forEach((x) => x.dispose()); });
      renderer.dispose(); if (renderer.forceContextLoss) renderer.forceContextLoss();
      ov.remove(); document.body.style.overflow = ''; load();
    }
    $b('bFlee').onclick = close;
    // phone Back / tab change leaves the fight (popstate is armed late: closing the safety sheet itself goes Back once)
    window.addEventListener('hashchange', close); setTimeout(() => { if (!done) window.addEventListener('popstate', close); }, 800);
  }

  // leaving the monster screen drops the Leaflet map (rebuilt when the map is opened again)
  new MutationObserver(() => { if ($('qsub-monster').classList.contains('hidden') && map) { map.remove(); map = null; } })
    .observe($('qsub-monster'), { attributes: true, attributeFilter: ['class'] });
  $('qsub-monster').addEventListener('toggle', (ev) => {
    if (ev.target.id !== 'monMapBox') return;
    S.monMap = ev.target.open; if (S.monMap) drawMap(); else if (map) { map.remove(); map = null; }
  }, true);
  $('qsub-monster').addEventListener('click', (ev) => {
    if (ev.target.closest('#monRetry,#monRetry2')) { load(); return; }
    const sel = ev.target.closest('[data-monsel]');
    if (sel) { S.monSel = sel.dataset.monsel; render(); const h = document.querySelector('.mon-hero'); if (h && h.scrollIntoView) h.scrollIntoView({ block: 'center' }); return; }
    const b = ev.target.closest('[data-fight]'); if (!b || b.disabled) return;
    const id = b.dataset.fight;
    openSheet('ก่อนสู้มอนสเตอร์', `<div class="stack"><div class="card" style="border-color:var(--gold-500)"><b>${ci('warn', 18, '⚠️')} ความปลอดภัยก่อน</b>
        <ul class="small" style="margin:6px 0 0;padding-left:18px"><li>หยุดยืนในที่ปลอดภัย ห่างจากถนนและรถวิ่ง</li><li>ห้ามเล่นขณะเดิน ขี่ หรือขับรถ</li><li>มองรอบตัวก่อนก้มดูจอ</li></ul></div>
        <button class="btn action" id="monGo" type="button">ฉันหยุดอยู่ในที่ปลอดภัยแล้ว — เริ่มสู้</button></div>`);
    $('monGo').onclick = async () => { const g = $('monGo'); g.disabled = true; g.classList.add('busy'); g.setAttribute('aria-busy', 'true'); if (!window.THREE) { try { await loadThree(); } catch (_) { /* startFight shows the error */ } } closeSheet(); startFight(id); };
  });
})();
