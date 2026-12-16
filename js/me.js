/* Real-life Quest — character (level, stats, equipment), identity check, career ranks, job-card deck. */
(() => {
  const { sb, S, CATS, tier, tierTag, RANKS, RANK_LABEL, $, esc, num, when, hours, rating, toast, rpc, refresh, loaders, renderers, openSheet, closeSheet, upload } = App;
  const STATS = [['str', 'STR', 'แรง'], ['agi', 'AGI', 'คล่องตัว'], ['vit', 'VIT', 'ทนทาน'], ['int', 'INT', 'ปัญญา'], ['dex', 'DEX', 'ฝีมือ'], ['luk', 'LUK', 'โชค']];
  // per-stat accent (3px top border) and a darker ink of the same hue for glyph + label (≥4.6:1 on parchment)
  const STAT_C = { str: ['#c0533a', '#a84933'], agi: ['#3a9a6a', '#2a714e'], vit: ['#d08a1c', '#895b12'], int: ['#5a6fc0', '#4f61a8'], dex: ['#1f8fb3', '#186f8b'], luk: ['#c2185b', '#c2185b'] };
  const SLOTS = [['head', 'หมวก'], ['body', 'เสื้อ'], ['feet', 'รองเท้า'], ['tool', 'เครื่องมือ'], ['acc', 'เครื่องประดับ'], ['frame', 'กรอบโปรไฟล์']];

  function levelInfo(exp) {
    const lv = Math.floor(Math.sqrt(exp / 550)) + 1, from = 550 * (lv - 1) ** 2, to = 550 * lv ** 2;
    return { lv, cur: exp - from, need: to - from, pct: Math.round(((exp - from) / (to - from)) * 100) };
  }

  loaders.careers = async function () {
    const [c, pr, im, lt, ul, la] = await Promise.all([
      sb.rpc('my_careers'),
      sb.from('promotion_requests').select('*').eq('user_id', S.user.id).order('created_at', { ascending: false }).limit(10),
      sb.from('career_imports').select('*').eq('user_id', S.user.id).order('created_at', { ascending: false }).limit(10),
      sb.from('license_titles').select('*').eq('active', true),
      sb.from('user_licenses').select('*').eq('user_id', S.user.id).is('revoked_at', null),
      sb.from('license_applications').select('*').eq('user_id', S.user.id).order('created_at', { ascending: false }).limit(10)
    ]);
    S.careers = c.data || []; S.promos = pr.data || []; S.imports = im.data || [];
    S.licenseTitles = lt.data || []; S.myLicenses = new Set((ul.data || []).map((r) => r.occupation_id)); S.licenseApps = la.data || [];
  };
  loaders.cards = async function () {
    const uid = S.user.id;
    const [c, mine, d, done, pk, ac] = await Promise.all([
      sb.from('job_cards').select('*').order('sort'),
      sb.from('user_cards').select('card_id').eq('user_id', uid),
      sb.from('decks').select('*').eq('user_id', uid).maybeSingle(),
      sb.from('quests').select('category').eq('worker_id', uid).eq('status', 'completed'),
      sb.rpc('card_pack_info'),
      sb.from('association_cards').select('card_id,qty').eq('user_id', uid)
    ]);
    S.pack = pk.data || null;
    S.assocStock = Object.fromEntries((ac.data || []).map((r) => [r.card_id, r.qty]));
    S.cards = c.data || []; S.myCards = new Set((mine.data || []).map((r) => r.card_id)); S.deck = d.data;
    S.doneByCat = {}; (done.data || []).forEach((q) => { S.doneByCat[q.category] = (S.doneByCat[q.category] || 0) + 1; });
  };

  const cardById = (id) => S.cards.find((c) => c.id === id);
  function deckBonus() {
    const b = {}; if (!S.deck) return b;
    ['main_card', 'support1', 'support2', 'support3'].forEach((k) => { const c = cardById(S.deck[k]); if (c) Object.entries(c.stats || {}).forEach(([s, v]) => { b[s] = (b[s] || 0) + v; }); });
    return b;
  }
  function radarSvg(vals) {
    const n = 6, R = 80, cx = 100, cy = 100, max = Math.max(10, ...vals);
    const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
    const ring = (f) => Array.from({ length: n }, (_, i) => pt(i, R * f).join(',')).join(' ');
    const poly = vals.map((v, i) => pt(i, R * v / max).join(',')).join(' ');
    return `<svg viewBox="0 0 200 200" width="200" height="200" role="img" aria-label="กราฟค่าสถานะ">
      ${[0.33, 0.66, 1].map((f) => `<polygon points="${ring(f)}" fill="none" stroke="#d8c39a" stroke-width="1"/>`).join('')}
      <polygon points="${poly}" fill="rgba(31,111,107,.35)" stroke="#1f6f6b" stroke-width="2"/>
      ${STATS.map(([, L], i) => { const [x, y] = pt(i, R + 14); return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-size="10" font-weight="700" fill="#6b5540" font-family="Cinzel,serif">${L}</text>`; }).join('')}
    </svg>`;
  }

  /* ---------- careers ---------- */
  const _rankOrd = (r) => 'FEDCBAS'.indexOf(r);
  const gate = (ok, label) => `<li style="display:flex;gap:6px;align-items:flex-start"><span aria-hidden="true" style="color:${ok ? 'var(--teal-600)' : 'var(--ink-muted)'};font-weight:600">${ok ? '✓' : '○'}</span><span>${label}</span></li>`;
  function licenseSection(c) {
    const lt = (S.licenseTitles || []).find((l) => l.occupation_id === c.occupation);
    if (!lt) return '';
    if ((S.myLicenses || new Set()).has(c.occupation)) {
      return `<div class="card wood stack" style="margin-top:8px"><b>${esc(lt.label)}</b><span class="small">สมาคมวิชาชีพรับรองแล้ว — มีตำแหน่งนี้</span></div>`;
    }
    const pending = (S.licenseApps || []).find((a) => a.occupation_id === c.occupation && a.status === 'pending');
    const approved = (S.licenseApps || []).find((a) => a.occupation_id === c.occupation && a.status === 'approved');
    const rejected = (S.licenseApps || []).filter((a) => a.occupation_id === c.occupation && a.status === 'rejected').slice(0, 1);
    const okRank = _rankOrd(c.rank) >= _rankOrd(lt.min_rank);
    let body;
    if (pending) body = '<span class="small" style="color:var(--teal-ink)">ส่งคำขอขึ้นทะเบียนแล้ว · รอสมาคมวิชาชีพตรวจ</span>';
    else if (approved) body = `<span class="small" style="color:var(--teal-ink)">สมาคมอนุมัติแล้ว — ซื้อตำแหน่งได้</span>
      <button class="btn primary" type="button" data-license-buy="${approved.id}">ซื้อตำแหน่ง (${num(lt.price_gold)} G)</button>`;
    else if (!okRank) body = `<span class="small muted">ต้องถึงขั้น ${esc(lt.min_rank)} (${esc(RANK_LABEL[lt.min_rank] || '')}) ก่อนขอขึ้นทะเบียน</span>`;
    else body = `<form class="stack" data-license-apply="${c.occupation}">
        <label class="f">หลักฐานเพิ่มเติม (ไม่บังคับ — รูปหรือ PDF)<input type="file" name="file" accept="image/*,application/pdf"></label>
        <button class="btn sec" type="submit">ขอขึ้นทะเบียนกับสมาคมวิชาชีพ</button></form>`;
    return `<div class="card stack" style="margin-top:8px"><b>${esc(lt.label)}</b><span class="small muted">ราคา ${num(lt.price_gold)} G · ต้องขั้น ${esc(lt.min_rank)} ขึ้นไป</span>${body}
      ${rejected.map((r) => `<span class="small" style="color:var(--danger-ink)">คำขอล่าสุดไม่ผ่าน: ${esc(r.note || '')}</span>`).join('')}</div>`;
  }
  function careerCard(c) {
    const occ = S.occupations.find((o) => o.id === c.occupation) || { label: c.occupation };
    if (!c.next) return `<div class="card stack"><div class="row between"><b>${esc(occ.label)}</b><span class="rank">ขั้น ${c.rank}</span></div><span class="small">${esc(c.rank_label)} — ขั้นสูงสุดแล้ว</span>${licenseSection(c)}</div>`;
    const pct = (a, b) => b ? Math.min(100, Math.round(a / b * 100)) : 100;
    const timeOk = c.months_in_rank >= c.min_months;
    return `<div class="card stack">
      <div class="row between"><b style="font-size:16px">${esc(occ.label)}</b><span class="rank">ขั้น ${c.rank} · ${esc(c.rank_label)}</span></div>
      <span class="small muted">อยู่ขั้นนี้ ${c.months_in_rank} เดือน · ขั้นต่อไป ${c.next} (${esc(c.next_label)})${c.imported ? ' · เทียบโอนประสบการณ์แล้ว' : ''}</span>
      <div class="bar" role="progressbar" aria-label="ความคืบหน้าเลื่อนขั้น" aria-valuenow="${pct(c.jobs, c.jobs_needed)}" aria-valuemax="100"><div style="width:${pct(c.jobs, c.jobs_needed)}%;background:var(--teal-600)"></div></div>
      <ul class="small" style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px">
        ${gate(timeOk, `อยู่ในขั้นนี้ครบ ${c.min_months} เดือน${timeOk ? '' : ' · เร็วสุด ' + new Date(c.earliest).toLocaleDateString('th-TH', { month: 'short', year: 'numeric' })}`)}
        ${gate(c.jobs >= c.jobs_needed, `งานสำเร็จ ${num(c.jobs)} / ${num(c.jobs_needed)} งาน`)}
        ${gate(c.minutes >= c.minutes_needed, `ชั่วโมงทำงานที่เช็กอินจริง ${num(Math.floor(c.minutes / 60))} / ${num(Math.floor(c.minutes_needed / 60))} ชม.`)}
        ${gate(c.rating_count && c.rating >= c.min_rating, `คะแนนเฉลี่ย ${c.rating_count ? Number(c.rating).toFixed(2) : '—'} / ต้อง ${c.min_rating} ขึ้นไป`)}
        ${c.endorsements_needed ? gate(c.endorsements >= c.endorsements_needed, `คำรับรองจากขั้น ${c.endorser_min_rank}+ ${c.endorsements} / ${c.endorsements_needed} คน`) : ''}
        ${c.committee ? gate(false, 'ส่งผลงานให้คณะกรรมการพิจารณา') : ''}
      </ul>
      ${c.pending_request ? '<span class="small" style="font-weight:600;color:var(--teal-ink)">ส่งคำขอเลื่อนขั้นแล้ว · รอพิจารณา</span>'
        : c.ok ? `<form class="stack" data-promo="${c.occupation}">${c.committee ? '<label class="f">แฟ้มผลงาน (รูปหรือ PDF)<input type="file" name="file" accept="image/*,application/pdf" required></label>' : ''}
          <button class="btn primary" type="submit">${c.committee ? 'ส่งผลงานขอเลื่อนขั้น' : 'เลื่อนขั้นเป็น ' + c.next}</button></form>`
        : '<span class="small muted">ยังไม่ผ่านทุกเงื่อนไข — เลื่อนขั้นจริงใช้เวลาหลายปีเหมือนงานจริง</span>'}
      ${licenseSection(c)}
    </div>`;
  }
  function renderCareers() {
    const started = new Set(S.careers.map((c) => c.occupation));
    const avail = S.occupations.filter((o) => !started.has(o.id));
    const pendingImports = (S.imports || []).filter((i) => i.status === 'pending');
    return `<div class="section" id="careerSection"><div class="row between"><h2 class="sec-title ribbon-h">อาชีพและขั้น</h2></div>
      <details class="dash" data-k="crules"><summary class="small" style="cursor:pointer;font-weight:600;min-height:48px;display:flex;align-items:center;gap:6px">${ico('scroll', 18) || 'ℹ️'} กติกาขั้นอาชีพ</summary><p class="small muted" style="margin:0">ผู้รับงานต้องตรงกับอาชีพและถึงขั้นที่งานกำหนด · งานทั่วไปและขั้น F ใครก็รับได้หลังยืนยันตัวตน · F→E ≥ 3 เดือน, E→D ≥ 2 ปี, เอ็กซ์เพิร์ต→มาสเตอร์ ≥ 5 ปี</p></details>
      <div class="grid" style="align-items:start">${S.careers.map(careerCard).join('') || '<div class="empty"><b>สถานะปัจจุบัน: โนวิส</b><br><span class="small muted">ยังไม่มีอาชีพ — เลือกอาชีพแรกด้านล่างเพื่อเริ่มเส้นทางอาชีพ</span></div>'}</div>
      <details class="dash" data-k="cmore" style="margin-top:8px"><summary class="small" style="cursor:pointer;font-weight:600;min-height:48px;display:flex;align-items:center;gap:6px">${ico('plus', 18) || '➕'} เริ่มอาชีพใหม่ · เทียบโอนประสบการณ์ · รับรองเพื่อนร่วมงาน</summary>
      <div class="grid" style="align-items:start">
        ${avail.length ? `<form class="card stack" id="startCareer"><b>เริ่มอาชีพใหม่ (ขั้น F)</b>
          <label class="f">อาชีพ<select name="occ">${avail.filter((o) => !o.license_required).map((o) => `<option value="${o.id}">${esc(o.label)}</option>`).join('')}</select></label>
          <button class="btn action" type="submit">เริ่มอาชีพ</button>
          ${avail.some((o) => o.license_required) ? '<span class="small muted">อาชีพที่ต้องมีใบอนุญาต (เช่น ช่างไฟฟ้า) ต้องเทียบโอนพร้อมใบอนุญาต</span>' : ''}</form>` : ''}
        <form class="card stack" id="importCareer"><b>เทียบโอนประสบการณ์เดิม</b>
          <span class="small muted">มีประสบการณ์จริงอยู่แล้ว? ส่งหลักฐาน (ใบอนุญาต, หนังสือรับรองการทำงาน) ขอเริ่มที่ขั้นสูงสุด C</span>
          <label class="f">อาชีพ<select name="occ">${S.occupations.map((o) => `<option value="${o.id}">${esc(o.label)}${o.license_required ? ' (ใบอนุญาต)' : ''}</option>`).join('')}</select></label>
          <div class="row"><label class="f" style="flex:1">ขอขั้น<select name="rank">${['F', 'E', 'D', 'C'].map((r) => `<option value="${r}">${r} · ${RANK_LABEL[r]}</option>`).join('')}</select></label>
          <label class="f" style="flex:1">ประสบการณ์ (ปี)<input name="years" type="number" min="0" max="60" step="0.5" required inputmode="decimal"></label></div>
          <label class="f">หลักฐาน (รูปหรือ PDF)<input type="file" name="file" accept="image/*,application/pdf" required></label>
          <label class="f">หมายเหตุ (ไม่บังคับ)<input name="note" maxlength="500"></label>
          <button class="btn sec" type="submit">ส่งเทียบโอน</button>
          ${pendingImports.length ? `<span class="small" style="color:var(--teal-ink)">มีคำขอรอตรวจ ${pendingImports.length} รายการ</span>` : ''}
          ${(S.imports || []).filter((i) => i.status === 'rejected').slice(0, 1).map((i) => `<span class="small" style="color:var(--danger-ink)">คำขอล่าสุดไม่ผ่าน: ${esc(i.review_note || '')}</span>`).join('')}</form>
        <form class="card stack" id="endorseForm"><b>รับรองเพื่อนร่วมงาน</b>
          <span class="small muted">เอ็กซ์เพิร์ต (C) ขึ้นไปรับรองคนที่เคยทำงานด้วยกันได้ ใช้ประกอบการเลื่อนขั้น</span>
          <label class="f">ชื่อผู้ใช้<input name="u" required pattern="[A-Za-z0-9_]{3,20}" autocomplete="off"></label>
          <label class="f">อาชีพ<select name="occ">${S.occupations.map((o) => `<option value="${o.id}">${esc(o.label)}</option>`).join('')}</select></label>
          <label class="f">คำรับรองสั้น ๆ (ไม่บังคับ)<input name="note" maxlength="300"></label>
          <button class="btn sec" type="submit">รับรอง</button></form>
      </div></details></div>`;
  }

  /* ---------- shared helpers: rarity tiers, confirm, keep typed text over re-renders ---------- */
  // 8 rarity tiers, always shown with Thai names. Accepts the Thai label (job cards) or the tier id (items).
  const RAR = [['ธรรมดา', 'common'], ['ไม่ธรรมดา', 'uncommon'], ['อีปิก', 'epic'], ['เลเจนด์', 'legend'], ['มิสติก', 'mythic'], ['ซูเปอร์มิสติก', 'super_mythic'], ['ดิไวน์', 'divine'], ['สวรรค์', 'heaven']];
  const RAR_ALIAS = { 'รีเจน': 3, 'ดีวาย': 6, rare: 1, legendary: 3, mystic: 4, super: 5, heavenly: 7 };
  function rar(x) {
    let i = RAR.findIndex(([th, id]) => th === x || id === x);
    if (i < 0) i = RAR_ALIAS[x] != null ? RAR_ALIAS[x] : 0;
    return { n: i + 1, th: RAR[i][0], cls: 'rc-' + (i + 1) };
  }
  const rarChip = (x) => { const r = rar(x); return `<span class="rchip ${r.cls}">${esc(r.th)}</span>`; };
  // card art: the job category glyph on a tier-coloured radial (all CSS/SVG, see .jx-art in app.css)
  const TIER_EN = ['COMMON', 'UNCOMMON', 'EPIC', 'LEGEND', 'MYTHIC', 'SUPER MYTHIC', 'DIVINE', 'HEAVEN'];
  const ico = (name, size) => (App.icon && App.icon(name, size)) || '';
  const catIco = (cat, size) => ico(cat, size) || ico('scroll', size) || '🎴';
  const artBand = (c, size, cls) => `<div class="jx-art${cls ? ' ' + cls : ''}" aria-hidden="true"><span class="jx-disc">${catIco(c.category, size)}</span></div>`;
  const catLabel = (c) => c.category === 'general' ? 'ทุกเควสต์' : 'เควสต์' + ((CATS[c.category] || {}).label || c.category || '');
  const ask = (o) => (App.ask ? App.ask(o) : Promise.resolve(window.confirm(o.title + (o.body ? '\n' + o.body : ''))));
  const reducedMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // Re-rendering replaces innerHTML. Keep what the player typed, which <details> are open, focus and scroll.
  const fkey = (f) => (f.form ? (f.form.id || Object.entries(f.form.dataset).map(([a, b]) => a + '=' + b).join('&')) : '') + ':' + (f.id || f.name);
  function keepState(el, paint) {
    const vals = {}, open = new Set(), y = window.scrollY;
    let focus = null, sel = null;
    el.querySelectorAll('input,select,textarea').forEach((f) => { if (f.dataset.dirty && f.type !== 'file' && f.type !== 'color') vals[fkey(f)] = f.value; });
    el.querySelectorAll('details[data-k]').forEach((d) => { if (d.open) open.add(d.dataset.k); });
    const a = document.activeElement;
    if (a && el.contains(a) && (a.id || a.name)) { focus = fkey(a); try { sel = [a.selectionStart, a.selectionEnd]; } catch (_) { sel = null; } }
    paint();
    el.querySelectorAll('input,select,textarea').forEach((f) => { const k = fkey(f); if (k in vals && f.type !== 'file') { f.value = vals[k]; f.dataset.dirty = '1'; } });
    el.querySelectorAll('details[data-k]').forEach((d) => { if (open.has(d.dataset.k)) d.open = true; });
    if (focus) { const f = [...el.querySelectorAll('input,select,textarea,button')].find((x) => fkey(x) === focus); if (f) { try { f.focus({ preventScroll: true }); if (sel && sel[0] != null) f.setSelectionRange(sel[0], sel[1]); } catch (_) { /* not a text field */ } } }
    if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
  }
  ['view-char', 'view-deck'].forEach((id) => $(id).addEventListener('input', (ev) => { if (ev.target.matches('input,select,textarea')) ev.target.dataset.dirty = '1'; }, true));

  /* ---------- character tab ---------- */
  // one friendly line per stat, matching how the monster fight uses them
  const STAT_HELP = {
    str: 'ตีแรงขึ้น — เพิ่มพลังโจมตีตอนสู้มอนสเตอร์',
    agi: 'ตีเร็วขึ้น และหลบการโจมตีของมอนสเตอร์ได้บ่อยขึ้น',
    vit: 'HP มากขึ้น และเจ็บน้อยลงเวลาโดนตี',
    int: 'SP มากขึ้น ใช้สกิลอย่าง Bash และฮีลได้บ่อยขึ้น',
    dex: 'ตีโดนแม่นขึ้น พลาด (MISS) น้อยลง',
    luk: 'มีโอกาสตีคริติคอล (แรงพิเศษ) มากขึ้น'
  };
  const CSUBS = [['stats', 'ค่าสถานะ'], ['look', 'ชุดและสี'], ['career', 'อาชีพ'], ['profile', 'โปรไฟล์']];

  function nextAction(p, pts) {
    if (pts > 0) return { k: 'stats', label: `แจกแต้มสถานะ · ${pts} แต้ม`, hint: '🎉 เลเวลอัปแล้ว! เลือกค่าที่อยากให้เก่งขึ้น' };
    if (p.kyc_status === 'none' || p.kyc_status === 'rejected') return { k: 'kyc', label: 'ยืนยันตัวตน', hint: p.kyc_status === 'rejected' ? 'เอกสารรอบก่อนไม่ผ่าน — ส่งใหม่ได้เลย' : 'ยืนยันครั้งเดียว แล้วรับเควสต์งานจริงได้' };
    const P = S.pack, cry = Number(S.wallet ? S.wallet.crystal : 0);
    if (P && cry >= P.price && P.drawn_today < P.daily_max) return { k: 'draw', label: `จั่วการ์ดอาชีพ · ${num(P.price)} C`, hint: 'มี Crystal พอจั่วการ์ดใบใหม่แล้ว' };
    if ((S.careers || []).some((c) => c.ok && !c.pending_request)) return { k: 'career', label: 'เลื่อนขั้นอาชีพ', hint: 'ผ่านเงื่อนไขเลื่อนขั้นครบแล้ว' };
    return { k: 'board', label: 'ไปหาเควสต์', hint: 'ทำเควสต์เก็บ EXP เพื่อเลเวลอัป', cls: 'action' };
  }

  // the radar repeats the list as a picture: folded on phones (<400px), open on wider screens, and the player's choice sticks
  const radarOpen = () => (S.charRadar != null ? S.charRadar : !!(window.matchMedia && matchMedia('(min-width:400px)').matches));
  function statsPanel(p, b, pts) {
    const dr = S.statDraft || {}, used = Object.values(dr).reduce((a, v) => a + v, 0), left = pts - used, open = S.statInfo;
    const fl = S.statFlash && Date.now() < S.statFlash.until ? S.statFlash.gain : {};
    return `<div class="card stack" id="statPanel">
      <div class="row between"><h2 class="ribbon-h">ค่าสถานะ</h2>
        <span class="pts-chip${pts ? ' on' : ''}">แต้มเหลือ <b>${left}</b></span></div>
      <p class="small muted" style="margin:0">แตะชื่อค่าสถานะเพื่อดูว่าช่วยอะไร</p>
      <ul class="stat-list">${STATS.map(([k, Lb, Th]) => `<li class="stat-row jx-st${open === k ? ' open' : ''}${fl[k] ? ' jx-flash' : ''}" style="--sc:${STAT_C[k][0]};--si:${STAT_C[k][1]}">
        <button type="button" class="stat-name" data-statinfo="${k}" aria-expanded="${open === k}" aria-controls="sh-${k}"><span class="jx-sico" aria-hidden="true">${ico(k, 22)}</span><b>${Lb}</b><span>${Th}</span><span class="stat-q" aria-hidden="true">?</span></button>
        <span class="stat-val"><span class="jx-sv" data-sv="${k}">${p[k] + (dr[k] || 0)}</span>${b[k] ? `<small class="stat-bonus" title="จากการ์ดในเด็ค">+${b[k]}</small>` : ''}${fl[k] ? `<small class="jx-up" aria-hidden="true">+${fl[k]}</small>` : ''}</span>
        ${pts ? `<span class="stat-step"><button type="button" class="step jx-minus" data-statdec="${k}" aria-label="ลด ${Th}" ${dr[k] ? '' : 'disabled'}>−</button><button type="button" class="gem-btn" data-statinc="${k}" aria-label="เพิ่ม ${Th}" ${left > 0 ? '' : 'disabled'}></button></span>` : ''}
        <p class="stat-help small" id="sh-${k}" ${open === k ? '' : 'hidden'}>${STAT_HELP[k]}</p></li>`).join('')}</ul>
      ${pts ? `<div class="row" style="gap:8px"><button type="button" class="btn primary grow" data-statsave="1" ${used ? '' : 'disabled'}>${used ? `ยืนยันแจก ${used} แต้ม` : 'กด + เพื่อเลือกค่าสถานะ'}</button>${used ? '<button type="button" class="btn sec" data-statreset="1">ล้าง</button>' : ''}</div>` : ''}
      <span class="small muted">ได้ 3 แต้มทุกเลเวลอัป · ตัวเลขสีเขียวคือโบนัสจากการ์ดในเด็ค</span>
      <details class="f-radar" id="statRadar"${radarOpen() ? ' open' : ''}><summary class="sum-row small">ดูกราฟค่าสถานะ</summary>
        <div class="row" style="justify-content:center">${radarSvg(STATS.map(([k]) => p[k] + (b[k] || 0) + (dr[k] || 0)))}</div></details></div>`;
  }

  function profilePanel(p, kyc) {
    return `<div class="card stack">
        <dl class="kv">
          <div><dt>งานสำเร็จ</dt><dd>${num(p.quests_done)}</dd></div>
          <div><dt>คะแนนผู้รับงาน</dt><dd>${rating(p.rating_sum, p.rating_count)}</dd></div>
          <div><dt>คะแนนผู้โพสต์</dt><dd>${rating(p.poster_rating_sum, p.poster_rating_count)}</dd></div>
          <div><dt>ตัวตน</dt><dd style="color:${kyc[1]}">${kyc[0]}</dd></div>
        </dl>
        ${p.kyc_status !== 'verified' && p.kyc_status !== 'pending' ? '<button class="btn primary" type="button" data-next="kyc">ยืนยันตัวตน</button>' : ''}
        ${p.no_show_count ? `<span class="small" style="color:var(--danger-ink)">ไม่มาทำงานตามนัด ${p.no_show_count} ครั้ง</span>` : ''}</div>
      <form class="card stack" id="nameForm"><label class="f">ชื่อที่แสดง<input id="nameInput" maxlength="40" value="${esc(p.display_name || '')}" placeholder="${esc(p.username)}"></label><button class="btn sec" type="submit">บันทึกชื่อ</button></form>
      <form class="card stack" id="birthdateForm"><label class="f">วันเกิด<input id="birthdateInput" type="date" max="${new Date().toISOString().slice(0, 10)}" value="${esc((S.priv && S.priv.birthdate) || '')}"></label>
        <span class="small muted">สมาชิกกิลด์เห็นแค่วันและเดือน (ไม่โชว์ปีเกิด) เพื่อฉลองกัน</span><button class="btn sec" type="submit">บันทึกวันเกิด</button></form>
      <div class="f-signout"><button type="button" class="f-link" data-signout="1">ออกจากระบบ</button></div>`;
  }

  function renderChar() {
    const p = S.profile; if (!p) return;
    const L = levelInfo(Number(p.base_exp)), b = deckBonus(), pts = Number(p.stat_points) || 0;
    if (!S.statSaving && S.statDraft && Object.values(S.statDraft).reduce((a, v) => a + v, 0) > pts) S.statDraft = null;
    const equipped = {}; Object.entries(S.myItems || {}).forEach(([id, it]) => { const s = (S.shop || []).find((x) => x.id === id); if (s && it.equipped) equipped[s.kind === 'frame' ? 'frame' : s.slot] = s; });
    const kyc = { none: ['ยังไม่ยืนยัน', 'var(--danger-ink)'], pending: ['รอตรวจเอกสาร', 'var(--gold-ink)'], verified: ['ยืนยันแล้ว ✓', 'var(--teal-ink)'], rejected: ['ยืนยันไม่ผ่าน', 'var(--danger-ink)'] }[p.kyc_status] || ['—', 'inherit'];
    const nx = nextAction(p, pts), sub = S.charSub || 'stats';
    const toNext = Math.max(0, L.need - L.cur);
    const body = sub === 'look' ? `<div class="section">${wardrobe(equipped)}</div>`
      : sub === 'career' ? renderCareers()
      : sub === 'profile' ? `<div class="section">${profilePanel(p, kyc)}</div>`
      : `<div class="section">${statsPanel(p, b, pts)}</div>`;
    keepState($('view-char'), () => {
      $('view-char').innerHTML = `
      <div class="seg ch-tabs" role="tablist" aria-label="ส่วนของตัวละคร">${CSUBS.map(([k, v]) => `<button type="button" role="tab" data-csub="${k}" aria-selected="${sub === k}" aria-pressed="${sub === k}">${v}${k === 'stats' && pts ? ` <span class="dot" aria-label="มีแต้มเหลือ">${pts}</span>` : ''}</button>`).join('')}</div>
      <div class="section"><div class="frame char-hero f-hero jx-hero" style="${p.frame ? `border-color:${esc(p.frame)}` : ''}">
        <div id="avatarSlot" class="ch-portrait"></div>
        <div class="f-side">
          <div class="ch-id"><div class="lv ch-lv" aria-label="เลเวล ${L.lv}"><small>Lv</small>${L.lv}</div>
            <div style="flex:1;min-width:0"><h1 class="ch-name">${esc(p.display_name || p.username)}</h1>
              <span class="small f-handle">@${esc(p.username)}${p.title ? ' · ' + esc(p.title) : ''}</span></div></div>
          <div class="ch-exp"><span class="small f-exp">EXP</span>
            <div class="meter lg jx-exp" style="--pct:${L.pct}" role="progressbar" aria-label="EXP สู่เลเวลถัดไป" aria-valuenow="${L.pct}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="${num(L.cur)} / ${num(L.need)} EXP"><i></i><b class="meter-l" aria-hidden="true">${num(L.cur)} / ${num(L.need)}</b></div>
            <span class="small f-exp">อีก <span class="num">${num(toNext)}</span> ถึง Lv.${L.lv + 1}</span></div>
        </div>
        <div class="ch-next"><span class="small">${nx.hint}</span>
          <button type="button" class="btn ${nx.cls || 'primary'} ch-cta" data-next="${nx.k}">${nx.label}</button></div>
      </div></div>
      <div class="ch-body">${body}</div>`;
    });
    mountAvatar();
  }

  async function saveStats() {
    const dr = S.statDraft || {}, list = Object.entries(dr).filter(([, v]) => v > 0);
    if (!list.length) return;
    const summary = list.map(([k, v]) => { const s = STATS.find((x) => x[0] === k); return `${s[1]} ${s[2]} +${v}`; }).join(' · ');
    if (!await ask({ title: 'แจกแต้มสถานะ?', body: summary + '\nแจกแล้วย้ายคืนไม่ได้', ok: 'แจกแต้ม' })) return;
    const btn = document.querySelector('[data-statsave]'); if (btn) { btn.disabled = true; btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true'); }
    // save stat by stat; only what was saved leaves the draft, so a failure keeps the rest for another try
    let ok = true; S.statSaving = true; S.statDraft = dr;
    const before = Object.fromEntries(list.map(([k]) => [k, Number(S.profile[k]) || 0])), gain = {};
    try {
      for (const [k, v] of list) {
        const r = await rpc('allocate_stat', { p_stat: k, p_points: v });
        if (!r) { ok = false; break; }
        delete dr[k]; gain[k] = v;
      }
    } finally { S.statSaving = false; }
    if (ok) { S.statDraft = null; toast('แจกแต้มแล้ว — ' + summary); }
    else if (!Object.keys(dr).length) S.statDraft = null;
    if (Object.keys(gain).length) S.statFlash = { gain, until: Date.now() + 1600 };
    renderChar();
    if (Object.keys(gain).length) statCountUp(gain, before);
  }
  // after a save: the saved stats glow briefly and their numbers roll up from the old value (static under reduced motion)
  function statCountUp(gain, before) {
    const t0 = performance.now(), dur = 700;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      Object.keys(gain).forEach((k) => {
        const el = document.querySelector(`#statPanel [data-sv="${k}"]`); if (!el || !S.profile) return;
        const to = (Number(S.profile[k]) || 0) + ((S.statDraft || {})[k] || 0), from = Math.min(before[k], to);
        el.textContent = String(Math.round(from + (to - from) * e));
      });
      if (p < 1) requestAnimationFrame(step);
    };
    if (!reducedMotion()) requestAnimationFrame(step);
    setTimeout(() => { if (S.statFlash && Date.now() >= S.statFlash.until) { S.statFlash = null; document.querySelectorAll('#statPanel .jx-flash').forEach((r) => r.classList.remove('jx-flash')); document.querySelectorAll('#statPanel .jx-up').forEach((u) => u.remove()); } }, 1700);
  }

  function doNext(k) {
    if (k === 'stats') { S.charSub = 'stats'; renderChar(); const el = $('statPanel'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); return; }
    if (k === 'kyc') return openKyc();
    if (k === 'draw') { App.setTab('deck'); return drawCard(); }
    if (k === 'career') { S.charSub = 'career'; return renderChar(); }
    App.setTab('board'); if (App.setQsub) App.setQsub('board');
  }
  // #career deep link: open the career sub-tab so core's scroll finds #careerSection
  const careerLink = () => { if (location.hash === '#career' && S.charSub !== 'career') { S.charSub = 'career'; if (S.profile) renderChar(); } };
  window.addEventListener('hashchange', careerLink); careerLink();

  /* ---------- dressing room (3D avatar + wardrobe) ---------- */
  const WSLOTS = [['all', 'ทั้งหมด'], ['head', 'หมวก'], ['body', 'เสื้อ'], ['feet', 'รองเท้า'], ['tool', 'เครื่องมือ'], ['acc', 'เครื่องประดับ'], ['frame', 'กรอบ'], ['title', 'ฉายา']];
  const COLORS = { skin: ['ผิว', ['#f6d7b0', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e']], hair: ['ผม', ['#2a1b11', '#5a3d27', '#a0522d', '#d9b56b', '#b3261e', '#6a3fb5']],
    shirt: ['เสื้อ', ['#1f6f6b', '#b3261e', '#e8b13a', '#2e7d4f', '#6a3fb5', '#f3e6c8']], pants: ['กางเกง', ['#3a2618', '#24486a', '#2a1e14', '#6b5540', '#1f5a45', '#8a6a3a']],
    shoes: ['รองเท้า', ['#2a1b11', '#fbf3df', '#b3261e', '#24486a', '#6b5540', '#e8b13a']] };
  const slotOf = (i) => i.kind === 'frame' ? 'frame' : i.kind === 'title' ? 'title' : i.slot;
  function owned() { return (S.shop || []).filter((i) => S.myItems && S.myItems[i.id] && i.kind !== 'boost'); }
  function wardrobe(equipped) {
    const ws = S.wslot || 'all', list = owned().filter((i) => ws === 'all' || slotOf(i) === ws);
    const av = S.avatarDraft || S.profile.avatar || {};
    return `<div class="card stack dress-side" id="wardrobe">
      <div class="row between"><h2 class="ribbon-h">ตู้เสื้อผ้า</h2><a class="btn sec" href="#wallet">ร้านค้า</a></div>
      <div class="row scroll-x">${WSLOTS.map(([k, v]) => `<button class="pill" data-wslot="${k}" aria-pressed="${ws === k}">${v}</button>`).join('')}</div>
      <div class="ward-grid">${list.length ? list.map((i) => { const on = S.myItems[i.id].equipped, r = rar(i.tier);
        return `<button class="ward-item ${r.cls}${on ? ' on' : ''}" data-wear="${i.id}" data-on="${on ? 0 : 1}" aria-pressed="${on}">
          ${rarChip(i.tier)}<b class="small">${esc(i.name)}</b><span class="small muted">${on ? '✓ ใส่อยู่ · แตะเพื่อถอด' : 'แตะเพื่อใส่'}</span></button>`; }).join('')
        : `<div class="empty" style="grid-column:1/-1">ยังไม่มีของในช่องนี้ — ซื้อได้ที่ร้านค้า Crystal</div>`}</div>
      <details class="dash" data-k="colors"${S.avatarDraft ? ' open' : ''}><summary class="small" style="cursor:pointer;font-weight:600;min-height:48px;display:flex;align-items:center;gap:6px">${ico('palette', 18) || '🎨'} สีตัวละคร (ฟรี)</summary>
        <div class="stack" style="margin-top:8px">${Object.entries(COLORS).map(([k, [lab, sw]]) => `<div class="sw-row"><span class="small sw-lab">${lab}</span>
          ${sw.map((c) => `<button class="swatch${av[k] === c ? ' on' : ''}" data-color="${k}" data-v="${c}" style="background:${c}" aria-label="${lab} ${c}" aria-pressed="${av[k] === c}"></button>`).join('')}
          <input type="color" data-color-input="${k}" value="${esc(av[k] || '#000000')}" aria-label="เลือก${lab}เอง" class="swatch-custom"></div>`).join('')}
          ${S.avatarDraft ? '<div class="row"><button class="btn primary grow" type="button" data-avsave="1">บันทึกสี</button><button class="btn sec" type="button" data-avcancel="1">ยกเลิก</button></div>' : ''}
        </div></details>
    </div>`;
  }
  function avatarSpec() {
    const items = owned().filter((i) => S.myItems[i.id].equipped && i.kind === 'costume').map((i) => Object.assign({}, i, { tierColor: tier(i.tier).color }));
    return { avatar: S.avatarDraft || S.profile.avatar, items, frame: S.profile.frame };
  }
  function mountAvatar() { const slot = $('avatarSlot'); if (slot && App.avatar && !$('view-char').classList.contains('hidden')) App.avatar.show(slot, avatarSpec()); }
  // three.js is only loaded when the character tab is first shown; leaving the tab frees the 3D scene, coming back rebuilds it
  new MutationObserver(() => {
    if ($('view-char').classList.contains('hidden')) { if (App.avatar && App.avatar.dispose) App.avatar.dispose(); }
    else if (S.profile) mountAvatar();
  }).observe($('view-char'), { attributes: true, attributeFilter: ['class'] });
  $('view-char').addEventListener('click', async (ev) => {
    const ws = ev.target.closest('[data-wslot]'); if (ws) { S.wslot = ws.dataset.wslot; return renderChar(); }
    const w = ev.target.closest('[data-wear]');
    if (w) { w.disabled = true; await rpc('equip_item', { p_item: w.dataset.wear, p_on: w.dataset.on === '1' }, w.dataset.on === '1' ? 'ใส่แล้ว' : 'ถอดแล้ว'); return; }
    const sw = ev.target.closest('[data-color]');
    if (sw) { S.avatarDraft = Object.assign({}, S.profile.avatar, S.avatarDraft, { [sw.dataset.color]: sw.dataset.v }); return renderChar(); }
    if (ev.target.closest('[data-avcancel]')) { S.avatarDraft = null; return renderChar(); }
    if (ev.target.closest('[data-avsave]')) {
      const a = S.avatarDraft; const ok = await rpc('set_avatar', { p_skin: a.skin, p_hair: a.hair, p_shirt: a.shirt, p_pants: a.pants, p_shoes: a.shoes }, 'บันทึกสีแล้ว');
      if (ok) { S.avatarDraft = null; renderChar(); }
    }
    const lb = ev.target.closest('[data-license-buy]');
    if (lb && !lb.disabled && !lb.dataset.asking) {
      const appId = lb.dataset.licenseBuy;
      const app = (S.licenseApps || []).find((x) => String(x.id) === appId);
      const lt = app && (S.licenseTitles || []).find((l) => l.occupation_id === app.occupation_id);
      const pr = lt ? Number(lt.price_gold) || 0 : 0;
      lb.dataset.asking = '1'; // a second tap while the dialog is open does nothing
      const yes = await ask({ title: `ซื้อตำแหน่ง “${lt ? lt.label : 'ใบอนุญาต'}”?`, body: 'สมาคมวิชาชีพอนุมัติแล้ว · ซื้อแล้วได้ตำแหน่งนี้ทันที', cost: { gold: pr }, ok: 'ซื้อใบอนุญาต' });
      delete lb.dataset.asking;
      if (!yes) return;
      // a re-render may have replaced the button while the dialog was open — the confirmed purchase still goes through
      if (S.licenseBuying === appId) return;
      S.licenseBuying = appId; if (lb.isConnected) lb.disabled = true;
      const ok = await rpc('buy_license', { p_app: appId }, `ได้ตำแหน่ง${lt ? ' ' + lt.label : ''} แล้ว!`); // rpc toasts the Thai error on failure
      S.licenseBuying = null;
      if (ok) refresh(['careers']); else if (lb.isConnected) lb.disabled = false;
    }
  });
  $('view-char').addEventListener('input', (ev) => {
    const ci = ev.target.closest('[data-color-input]'); if (!ci) return;
    S.avatarDraft = Object.assign({}, S.profile.avatar, S.avatarDraft, { [ci.dataset.colorInput]: ci.value });
    if (App.avatar) App.avatar.show($('avatarSlot'), avatarSpec());
  });
  $('view-char').addEventListener('change', (ev) => { if (ev.target.closest('[data-color-input]')) renderChar(); });

  /* ---------- deck tab ---------- */
  const price = (r) => { const o = ((S.pack || {}).odds || []).find((x) => rar(x.rarity).n === rar(r).n); return o ? o.shop_price : 0; };
  const statLine = (c) => Object.entries(c.stats || {}).filter(([, v]) => Number(v)).map(([s, v]) => { const st = STATS.find((x) => x[0] === s); return (st ? st[2] : s) + ' +' + v; }).join(' · ');
  function cardTile(c) {
    const gold = Number(S.wallet ? S.wallet.gold : 0), r = rar(c.rarity);
    const owned = S.myCards.has(c.id), done = S.doneByCat[c.category] || 0;
    const unlock = !owned && c.source !== 'association' && c.source !== 'boss' && c.source !== 'shop' && c.unlock_count < 9999;
    const how = owned ? '✓ มีแล้ว' : c.source === 'association' ? 'การ์ดสมาคม — ได้จากภารกิจที่สมาคมตั้งรางวัล' : c.source === 'boss' ? 'ได้จากตู้บอสในเกม' : c.source === 'shop' ? 'การ์ดกิลด์ — ซื้อด้วย Gold' : unlock ? `ปลดล็อกจากงานจริง ${Math.min(done, c.unlock_count)}/${c.unlock_count} งาน` : 'ได้จากการจั่วการ์ด';
    const pr = c.shop_price || price(c.rarity);
    return `<article class="jcard jx ${r.cls}${owned ? '' : ' locked'}" aria-label="${esc(c.name)} ระดับ${esc(r.th)}${owned ? '' : ' ยังไม่มี'}">
      ${artBand(c, 36)}
      <div class="jc-head">${rarChip(c.rarity)}${owned ? '' : `<span class="jc-lock" aria-hidden="true">${ico('lock', 18) || '🔒'}</span>`}</div>
      <h3 class="jc-name">${esc(c.name)}</h3>
      <span class="small jc-bonus">EXP +${c.exp_bonus_pct}% ${c.category === 'general' ? 'ทุกเควสต์' : 'เควสต์' + esc((CATS[c.category] || {}).label || c.category)}</span>
      ${statLine(c) ? `<span class="small jc-stats">${esc(statLine(c))}</span>` : ''}
      ${c.description ? `<span class="small muted">${esc(c.description)}</span>` : ''}
      <span class="small jc-how">${how}</span>
      ${unlock ? `<div class="bar" role="progressbar" aria-label="ความคืบหน้าปลดล็อก" aria-valuenow="${Math.min(100, Math.round(done / c.unlock_count * 100))}" aria-valuemax="100"><div style="width:${Math.min(100, Math.round(done / c.unlock_count * 100))}%;background:var(--teal-600)"></div></div>` : ''}
      ${!owned && c.source === 'shop' && pr ? `<button type="button" class="btn sec" data-cardbuy="${esc(c.id)}" ${gold >= pr ? '' : 'disabled'}>${gold >= pr ? `ซื้อ ${num(pr)} G` : `ต้องมี ${num(pr)} G`}</button>` : ''}</article>`;
  }
  const DSLOTS = [['main', 'main_card', 'การ์ดหลัก'], ['s1', 'support1', 'เสริม 1'], ['s2', 'support2', 'เสริม 2'], ['s3', 'support3', 'เสริม 3']];
  const bonusText = (c) => `EXP +${c.exp_bonus_pct}% ${c.category === 'general' ? 'ทุกเควสต์' : 'เควสต์' + ((CATS[c.category] || {}).label || '')}`;
  const statsText = (c) => statLine(c) || 'ไม่มีค่าสถานะเพิ่ม';
  // shop panel: guild cards you can buy with Gold, then the association stock (only for licensed controllers)
  function renderAssoc() {
    const el = $('assocPanel'); if (!el) return;
    const mine = (S.cards || []).filter((c) => c.source === 'association' && (S.myLicenses || new Set()).has(c.assoc_occupation));
    const shop = (S.cards || []).filter((c) => c.source === 'shop' && !S.myCards.has(c.id) && (c.shop_price || price(c.rarity)));
    if (!mine.length && !shop.length) { el.innerHTML = ''; return; }
    const gold = Number(S.wallet ? S.wallet.gold : 0), stock = S.assocStock || {};
    keepState(el, () => { el.innerHTML = `${shop.length ? `<div class="card stack f-shop">
      <h2 class="sub-title">การ์ดกิลด์ · ซื้อด้วย Gold</h2>
      ${shop.map((c) => { const pr = c.shop_price || price(c.rarity); return `<div class="f-shop-row ${rar(c.rarity).cls}"><span class="f-shop-main"><span class="row" style="gap:6px"><b>${esc(c.name)}</b>${rarChip(c.rarity)}</span><span class="small muted">${bonusText(c)}${statLine(c) ? ' · ' + esc(statLine(c)) : ''}</span></span>
        <button type="button" class="btn sec" data-cardbuy="${esc(c.id)}" ${gold >= pr ? '' : 'disabled'}>${gold >= pr ? `ซื้อ <span class="num">${num(pr)}</span> G` : `ต้องมี <span class="num">${num(pr)}</span> G`}</button></div>`; }).join('')}
    </div>` : ''}${mine.length ? `<details class="card wood stack" data-k="assoc"><summary class="sum-row"><b style="font-family:var(--font-display);font-size:17px">${ico('hall', 18) || '🏛️'} คลังการ์ดสมาคม</b><span class="small" style="color:var(--on-wood-muted)">สำหรับคนควบคุม</span></summary>
      <span class="small" style="color:var(--on-wood-muted)">ซื้อการ์ดด้วย Gold แล้วตั้งเป็นรางวัลตอนโพสต์เควสต์ ผู้ทำสำเร็จได้การ์ด ถ้ายกเลิกเควสต์การ์ดคืนสต็อก</span>
      ${mine.map((c) => { const pr = c.shop_price || price(c.rarity); return `<div class="row between" style="gap:8px;flex-wrap:wrap"><span><b>${esc(c.name)}</b> ${rarChip(c.rarity)} <span class="small" style="color:var(--on-wood-muted)">EXP +${c.exp_bonus_pct}% · ในสต็อก ${num(stock[c.id] || 0)}</span></span>
        <button type="button" class="btn sec" data-assocbuy="${esc(c.id)}" ${pr && gold >= pr ? '' : 'disabled'}>ซื้อ ${pr ? num(pr) + ' G' : '—'}</button></div>`; }).join('')}
    </details>` : ''}`; });
  }
  function packState() {
    const P = S.pack; if (!P) return null;
    const cry = Number(S.wallet ? S.wallet.crystal : 0), left = P.daily_max - P.drawn_today;
    const total = (P.odds || []).reduce((a, o) => a + o.weight, 0) || 1;
    const pct = {}; (P.odds || []).forEach((o) => { pct[rar(o.rarity).n] = Math.round(o.weight / total * 1000) / 10; });
    return { P, cry, left, can: cry >= P.price && left > 0, pct };
  }
  function renderPack() {
    const el = $('packPanel'), st = packState(); if (!el) return;
    if (!st) { el.innerHTML = ''; return; }
    const { P, cry, left, can, pct } = st;
    const why = left <= 0 ? 'วันนี้จั่วครบแล้ว — มาใหม่พรุ่งนี้' : cry < P.price ? `Crystal ไม่พอ — มี ${num(cry)} C ต้องใช้ ${num(P.price)} C` : '';
    const best = Object.keys(pct).map(Number).sort((a, b) => b - a)[0];
    keepState(el, () => { el.innerHTML = `<div class="card wood stack pack f-pack">
      <div class="f-pack-row"><span class="f-pack-ico jx-pack" aria-hidden="true"><span class="card-back"></span><span class="card-back"></span></span>
        <div class="f-pack-txt"><b>ตู้จั่วการ์ด</b><span class="small">จั่ววันนี้ <span class="num">${P.drawn_today}/${P.daily_max}</span></span></div>
        <button type="button" class="btn primary f-pack-cta" data-draw="1" ${can ? '' : 'disabled'}>${left <= 0 ? 'ครบแล้ววันนี้' : `จั่ว 1 ใบ · <span class="num">${num(P.price)}</span> C`}</button></div>
      ${why ? `<p class="small pack-why" role="note">${why}${cry < P.price && left > 0 ? ' · ดูยอด Crystal ได้ที่แท็บกระเป๋า' : ''}</p>` : ''}
      <details class="pack-odds" data-k="odds"><summary class="sum-row small">โอกาสได้แต่ละระดับ · การันตีอีปิกขึ้นไปใน ${P.pity} ครั้ง</summary>
        <ul class="tier-ladder">${RAR.map(([th], i) => `<li class="rc-${i + 1}"><span class="rchip rc-${i + 1}">${th}</span><span class="small">${pct[i + 1] != null ? pct[i + 1] + '%' : 'ไม่มีในตู้'}</span></li>`).join('')}</ul>
        <span class="small" style="color:var(--on-wood-muted)">ได้สูงสุดระดับ${esc(RAR[(best || 1) - 1][0])} · นับจากอีปิกล่าสุด ${Math.min(P.since_epic, P.pity)}/${P.pity} ครั้ง · การ์ดซ้ำคืน ${num(P.refund)} C · การ์ดบางใบได้จากงานจริง กิลด์ สมาคม หรือตู้บอส · Gold และ Crystal ใช้ในเกมเท่านั้น</span>
      </details>
    </div>`; });
  }

  async function drawCard() {
    const st = packState(); if (!st) return toast('ตู้การ์ดยังไม่พร้อม ลองใหม่อีกครั้ง', true);
    const { P, left, pct } = st;
    if (left <= 0) return toast('วันนี้จั่วครบแล้ว — มาใหม่พรุ่งนี้', true);
    const odds = Object.keys(pct).map(Number).sort((a, b) => a - b).map((n) => `${RAR[n - 1][0]} ${pct[n]}%`).join(' · ');
    if (!await ask({ title: 'จั่วการ์ดอาชีพ 1 ใบ?', body: `โอกาส: ${odds}\nการ์ดซ้ำคืน ${num(P.refund)} C`, cost: { crystal: P.price }, ok: 'จั่วเลย' })) return;
    const b = document.querySelector('[data-draw]'); if (b) { b.disabled = true; b.classList.add('busy'); b.setAttribute('aria-busy', 'true'); }
    const r = await rpc('draw_card');
    const b2 = document.querySelector('[data-draw]'); if (b2) { b2.classList.remove('busy'); b2.removeAttribute('aria-busy'); }
    if (r && r.card) reveal(r);
  }
  // Full-screen reveal. It lives in the core sheet (so phone Back / Esc / history stay core's job);
  // .jx-rv turns that sheet into a dark full-screen stage while the reveal is in it.
  let rvTimer = 0;
  const sheetEl = $('sheet'), sheetBody = $('sheetBody');
  const rvOff = () => { clearTimeout(rvTimer); rvTimer = 0; if (sheetEl) sheetEl.classList.remove('jx-rv'); };
  // any other sheet content (another openSheet while the reveal was up) drops the stage look
  if (sheetBody) new MutationObserver(() => { if (!sheetBody.querySelector('.rvx')) rvOff(); }).observe(sheetBody, { childList: true });
  function reveal(r) {
    const R = rar(r.rarity), n = R.n, rm = reducedMotion(), st = packState(), again = st && st.can;
    const c = Object.assign({}, r, cardById(r.card) || {});
    const stars = Array.from({ length: n }, (_, i) => `<span class="jx-star" style="--i:${i}">${ico('star', 22) || '★'}</span>`).join('');
    const stl = statLine(c), bonuses = [`EXP +${num(c.exp_bonus_pct)}%`, catLabel(c)].concat(stl ? stl.split(' · ') : []);
    const msg = (n >= 3 ? `ระดับ${R.th}! ` : '') + (r.dupe ? `ซ้ำกับที่มีอยู่ — ได้คืน ${num(r.refund)} C` : 'เพิ่มเข้าคลังแล้ว ใส่ในเด็คได้เลย');
    App.openSheet('ได้การ์ดใหม่!', `<div class="rvx ${R.cls}${rm ? ' still' : ''}" data-tier="${n}">
      <div class="rvx-bg" aria-hidden="true"><div class="rvx-rays"></div></div>
      ${n >= 3 && !rm ? '<div class="rvx-flash" aria-hidden="true"></div>' : ''}
      <div class="rvx-main">
        <div class="rvx-stars" role="img" aria-label="${n} ดาว จาก 8">${stars}</div>
        <div class="rvx-stage"><div class="rvx-flip">
          <div class="rvx-back card-back" aria-hidden="true"></div>
          <div class="rvx-front jx-face ${R.cls}">
            ${artBand(c, 76)}
            <div class="jx-plq"><span class="jx-en" aria-hidden="true">${TIER_EN[n - 1]}</span><b>${esc(R.th)}</b></div>
            <div class="jx-body"><b class="jx-name">${esc(c.name)}</b>
              <div class="jx-bns">${bonuses.map((t) => `<span class="jx-b">${esc(t)}</span>`).join('')}</div></div>
          </div></div></div>
        <p class="rvx-msg" role="status">${esc(msg)}</p>
      </div>
      <div class="rvx-btns">${!r.dupe ? '<button type="button" class="btn primary" id="rvEquip">ใส่ในเด็ค</button>' : ''}
        ${again ? `<button type="button" class="btn ${r.dupe ? 'primary' : 'sec'}" id="rvAgain">จั่วอีกใบ · <span class="num">${num(st.P.price)}</span> C</button>` : ''}
        <button type="button" class="btn sec" id="rvOk">ปิด</button></div></div>`, rvOff);
    if (sheetEl) { sheetEl.classList.add('jx-rv'); const si = sheetEl.querySelector('.sheet-in'); if (si) si.scrollTop = 0; }
    const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = fn; };
    on('rvOk', () => App.closeSheet());
    on('rvAgain', () => { App.closeSheet(); setTimeout(drawCard, 50); });
    on('rvEquip', () => { App.closeSheet(); S.deckSlot = S.deckDraft && !S.deckDraft.main ? 'main' : (S.deckSlot || 'main'); renderDeck(); const d = $('deckPanel'); if (d && d.scrollIntoView) d.scrollIntoView({ block: 'start' }); });
    const first = document.getElementById('rvEquip') || document.getElementById('rvAgain') || document.getElementById('rvOk');
    if (first) try { first.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
    // legend and up: the shared NEW CARD banner once the card has settled
    clearTimeout(rvTimer);
    if (n >= 4 && App.celebrate) rvTimer = setTimeout(() => { rvTimer = 0; if (sheetEl && sheetEl.classList.contains('jx-rv')) App.celebrate({ kind: 'card', title: `การ์ดระดับ${R.th}!`, sub: c.name }); }, rm ? 300 : 2100);
  }
  function renderDeck() {
    if (!S.cards) return;
    const d = S.deck || {}, owned = S.cards.filter((c) => S.myCards.has(c.id));
    const saved = DSLOTS.map(([k, col]) => d[col] || '').join('|');
    if (S.deckSavedKey !== saved) { S.deckSavedKey = saved; S.deckDraft = Object.fromEntries(DSLOTS.map(([k, col]) => [k, d[col] || ''])); }
    const dr = S.deckDraft, cur = S.deckSlot || 'main', dirty = DSLOTS.some(([k, col]) => (dr[k] || '') !== (d[col] || ''));
    // empty slot = socket with '+', filled slot = the card itself in its tier frame (main: wide 5:3, supports: 5:7)
    const slot = ([k, , label]) => { const c = cardById(dr[k]), on = k === cur, big = k === 'main', r = c ? rar(c.rarity) : null;
      const lab = big ? 'อาชีพหลัก' : label, pr = `data-dslot="${k}" aria-pressed="${on}"`;
      const btn = !c ? `<button type="button" class="socket jx-sock${big ? ' jx-wide' : ''}${on ? ' on' : ''}" ${pr} aria-label="ช่อง${lab} ว่าง — แตะเพื่อเลือกการ์ด"><span class="socket-l">${big ? 'แตะเพื่อเลือกการ์ดหลัก' : 'ว่าง'}</span></button>`
        : big ? `<button type="button" class="jx-face jx-main ${r.cls}${on ? ' on' : ''}" ${pr} aria-label="${lab}: ${esc(c.name)} ระดับ${esc(r.th)}">
            ${artBand(c, 52)}<span class="jx-mi"><span class="dslot-lab">${lab}</span>${rarChip(c.rarity)}<b class="dslot-name">${esc(c.name)}</b><span class="jx-b">${esc(bonusText(c))}</span></span></button>`
        : `<button type="button" class="jx-face jx-sup ${r.cls}${on ? ' on' : ''}" ${pr} aria-label="${lab}: ${esc(c.name)} ระดับ${esc(r.th)}">
            ${artBand(c, 26)}<span class="jx-si"><b class="dslot-name">${esc(c.name)}</b><span class="dslot-sub">${esc(statsText(c))}</span></span></button>`;
      return `<div class="jx-cell${big ? ' main' : ''}${on ? ' on' : ''}">${btn}${big ? '' : `<span class="jx-cap">${lab}</span>`}</div>`; };
    const slotLabel = (DSLOTS.find((x) => x[0] === cur) || [])[2];
    $('deckPanel').innerHTML = `<div class="stack">
      <div class="row between"><h2 style="font-size:19px">เด็คของฉัน</h2>${dirty ? '<span class="small" style="color:var(--gold-ink);font-weight:600">ยังไม่บันทึก</span>' : ''}</div>
      <p class="small muted" style="margin:0">การ์ดหลักให้โบนัส EXP ตามหมวดเควสต์ · การ์ดเสริมเพิ่มค่าสถานะ · ขั้นอาชีพได้จากงานจริงเท่านั้น</p>
      <div class="frame jx-board"><div class="dslots jx-slots">${DSLOTS.map(slot).join('')}</div></div>
      <div class="card stack"><b>เลือกการ์ดใส่ช่อง “${esc(slotLabel)}”</b>
        ${owned.length ? `<div class="stack" style="gap:6px">${owned.map((c) => { const used = DSLOTS.find(([k]) => dr[k] === c.id); const here = dr[cur] === c.id;
          return `<button type="button" class="pick ${rar(c.rarity).cls}${here ? ' on' : ''}" data-dpick="${esc(c.id)}" aria-pressed="${here}"><span class="pick-main"><span class="row" style="gap:6px"><b>${esc(c.name)}</b>${rarChip(c.rarity)}</span><span class="small">${bonusText(c)} · ${statsText(c)}</span></span><span class="small pick-state">${here ? '✓ ใช้อยู่' : used ? 'อยู่ช่อง' + used[2] : 'ใส่'}</span></button>`; }).join('')}
          ${cur !== 'main' && dr[cur] ? '<button type="button" class="btn sec" data-dclear="1">เอาการ์ดออกจากช่องนี้</button>' : ''}</div>`
          : '<div class="empty">ยังไม่มีการ์ด — จั่วการ์ด หรือทำเควสต์ตามหมวดเพื่อปลดล็อก</div>'}
      </div>
      <button type="button" class="btn primary" data-dsave="1" ${dirty && dr.main ? '' : 'disabled'}>${dirty ? (dr.main ? 'บันทึกเด็ค' : 'ต้องมีการ์ดหลักก่อนบันทึก') : 'บันทึกแล้ว ✓'}</button>
    </div>`;
    renderPack(); renderAssoc();
    const byRar = (a, b) => rar(b.rarity).n - rar(a.rarity).n;
    const have = owned.slice().sort(byRar);
    // guild cards for sale are listed in the shop panel above, so the locked group skips them
    const locked = S.cards.filter((c) => !S.myCards.has(c.id) && !(c.source === 'shop' && (c.shop_price || price(c.rarity)))).sort(byRar);
    keepState($('cardList'), () => { $('cardList').innerHTML = (have.length ? have.map(cardTile).join('') : '<div class="empty" style="grid-column:1/-1">ยังไม่มีการ์ด — จั่วการ์ด หรือทำเควสต์ตามหมวดเพื่อปลดล็อก</div>')
      + (locked.length ? `<details class="f-locked" data-k="locked"><summary class="sum-row"><span><b>ยังไม่มี <span class="num">${locked.length}</span> ใบ</b><span class="small muted f-locked-sub">แตะเพื่อดูวิธีได้การ์ดแต่ละใบ</span></span></summary>
        <div class="f-locked-grid">${locked.map(cardTile).join('')}</div></details>` : ''); });
  }
  renderers.push(renderChar, renderDeck);
  (() => { const dp = $('deckPanel'), pp = $('packPanel'); if (dp && pp && pp.parentNode === dp.parentNode) pp.parentNode.insertBefore(dp, pp); })();

  /* ---------- identity check ---------- */
  function openKyc() {
    const p = S.profile;
    if (p.kyc_status === 'verified') return toast('ยืนยันตัวตนแล้ว');
    if (p.kyc_status === 'pending') return toast('ส่งเอกสารแล้ว กำลังรอตรวจ');
    openSheet('ยืนยันตัวตน', `<form id="kycForm" class="stack">
      <p class="small muted" style="margin:0">ทุกคนที่รับหรือโพสต์งานต้องยืนยันตัวตน เพื่อความปลอดภัยของทั้งสองฝ่าย เอกสารเก็บในที่เก็บส่วนตัว เห็นเฉพาะคุณและทีมตรวจสอบ — ดู<a href="privacy.html" target="_blank">นโยบายความเป็นส่วนตัว</a></p>
      <label class="f">ชื่อ-นามสกุลตามบัตรประชาชน<input name="name" required minlength="4" maxlength="120" value="${esc((S.priv && S.priv.legal_name) || '')}"></label>
      <label class="f">เบอร์มือถือ<input name="phone" required pattern="0[0-9]{8,9}" inputmode="tel" placeholder="08xxxxxxxx" value="${esc((S.priv && S.priv.phone) || '')}"></label>
      <label class="f">รูปบัตรประชาชนด้านหน้า<input name="card" type="file" accept="image/*" required></label>
      <label class="f">รูปเซลฟีถือบัตร<input name="selfie" type="file" accept="image/*" capture="user" required></label>
      <span class="small muted">ปิดเลขหลังบัตร (Laser ID) ได้ ไม่ต้องใช้ · ทีมงานใช้เวลาตรวจไม่เกิน 1 วันทำการ</span>
      <button class="btn primary" type="submit" id="kycSubmit">ส่งยืนยันตัวตน</button></form>`);
    $('kycForm').onsubmit = async (ev) => {
      ev.preventDefault(); const f = ev.target; $('kycSubmit').disabled = true; toast('กำลังอัปโหลด…', 'info');
      try {
        const [card, selfie] = await Promise.all([upload('private-docs', S.user.id, f.elements.card.files[0], 'idcard'), upload('private-docs', S.user.id, f.elements.selfie.files[0], 'selfie')]);
        const ok = await rpc('submit_kyc', { p_legal_name: f.elements.name.value.trim(), p_phone: f.elements.phone.value.trim(), p_id_card_path: card, p_selfie_path: selfie }, 'ส่งเอกสารแล้ว รอทีมงานตรวจ');
        if (ok) closeSheet();
      } catch (e) { toast(App.errText(e), true); }
      if ($('kycSubmit')) $('kycSubmit').disabled = false;
    };
  }

  /* ---------- events ---------- */
  $('view-char').addEventListener('click', async (ev) => {
    const t = ev.target.closest('button'); if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.csub) { S.charSub = d.csub; renderChar(); return; }
    if (d.next) { doNext(d.next); return; }
    if (d.statinfo) { S.statInfo = S.statInfo === d.statinfo ? null : d.statinfo; renderChar(); return; }
    if (d.statinc || d.statdec) {
      const k = d.statinc || d.statdec, dr = S.statDraft = S.statDraft || {}, pts = Number(S.profile.stat_points) || 0;
      const used = Object.values(dr).reduce((a, v) => a + v, 0);
      if (d.statinc && used < pts) dr[k] = (dr[k] || 0) + 1;
      if (d.statdec && dr[k]) dr[k] -= 1;
      S.statInfo = k; renderChar(); return;
    }
    if (d.statreset) { S.statDraft = null; renderChar(); return; }
    if (d.statsave) { saveStats(); return; }
    if (d.signout) { const so = $('signOut2'); if (so) so.click(); }
  });
  $('view-char').addEventListener('toggle', (ev) => { if (ev.target.id === 'statRadar') S.charRadar = ev.target.open; }, true);
  $('view-char').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target, btn = f.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    try {
      if (f.id === 'nameForm') {
        const { error } = await sb.from('profiles').update({ display_name: $('nameInput').value.trim() || null }).eq('id', S.user.id);
        if (error) toast(App.errText(error), true); else { toast('บันทึกชื่อแล้ว'); refresh(['me']); }
      }
      if (f.id === 'birthdateForm') {
        const v = $('birthdateInput').value;
        if (!v) { toast('เลือกวันเกิดก่อน', true); }
        else await rpc('set_birthdate', { p_birthdate: v }, 'บันทึกวันเกิดแล้ว');
      }
      if (f.id === 'startCareer') await rpc('start_career', { p_occ: f.elements.occ.value }, 'เริ่มอาชีพแล้ว — รับงานขั้น F ในอาชีพนี้ได้เลย');
      if (f.dataset.promo) {
        const file = f.elements.file && f.elements.file.files[0];
        const path = file ? await upload('private-docs', S.user.id, file, 'portfolio') : null;
        await rpc('request_promotion', { p_occ: f.dataset.promo, p_portfolio_path: path }, (r) => r === 'promoted' ? 'เลื่อนขั้นแล้ว!' : 'ส่งคำขอแล้ว รอคณะกรรมการพิจารณา');
      }
      if (f.id === 'importCareer') {
        const path = await upload('private-docs', S.user.id, f.elements.file.files[0], 'career');
        await rpc('request_career_import', { p_occ: f.elements.occ.value, p_rank: f.elements.rank.value, p_years: Number(f.elements.years.value), p_doc_path: path, p_note: f.elements.note.value.trim() || null }, 'ส่งคำขอเทียบโอนแล้ว');
      }
      if (f.id === 'endorseForm') {
        const { data: u } = await sb.from('profiles').select('id').eq('username', f.elements.u.value.trim()).maybeSingle();
        if (!u) toast('ไม่พบชื่อผู้ใช้นี้', true);
        else await rpc('endorse_worker', { p_user: u.id, p_occ: f.elements.occ.value, p_note: f.elements.note.value.trim() || null }, 'รับรองแล้ว');
      }
      if (f.dataset.licenseApply) {
        const file = f.elements.file && f.elements.file.files[0];
        const path = file ? await upload('private-docs', S.user.id, file, 'license') : null;
        const ok = await rpc('apply_license', { p_occ: f.dataset.licenseApply, p_doc_path: path }, 'ส่งคำขอขึ้นทะเบียนแล้ว รอสมาคมวิชาชีพตรวจ');
        if (ok) refresh(['careers']);
      }
    } catch (e) { toast(App.errText(e), true); }
    if (btn && btn.isConnected) btn.disabled = false;
  });
  $('packPanel').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-draw]'); if (!b || b.disabled) return;
    drawCard();
  });
  $('assocPanel').addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-cardbuy]')) return buyCard(ev);
    const b = ev.target.closest('[data-assocbuy]'); if (!b || b.disabled) return;
    const c = S.cards.find((x) => x.id === b.dataset.assocbuy); if (!c) return;
    const pr = c.shop_price || price(c.rarity);
    if (!await ask({ title: `ซื้อการ์ดสมาคม “${c.name}” 1 ใบ?`, body: `ระดับ${rar(c.rarity).th} · เข้าสต็อกไว้ตั้งเป็นรางวัลเควสต์`, cost: { gold: pr }, ok: 'ซื้อ' })) return;
    await rpc('buy_assoc_card', { p_card: c.id, p_qty: 1 }, `ซื้อ ${c.name} เข้าสต็อกแล้ว`);
  });
  async function buyCard(ev) {
    const b = ev.target.closest('[data-cardbuy]'); if (!b || b.disabled) return;
    const c = S.cards.find((x) => x.id === b.dataset.cardbuy); if (!c) return;
    if (!await ask({ title: `ซื้อการ์ด “${c.name}”?`, body: `ระดับ${rar(c.rarity).th} · ${bonusText(c)}`, cost: { gold: c.shop_price || price(c.rarity) }, ok: 'ซื้อการ์ด' })) return;
    await rpc('buy_card', { p_card: c.id }, `ได้การ์ด ${c.name} แล้ว`);
  }
  $('cardList').addEventListener('click', buyCard);
  $('deckPanel').addEventListener('click', async (ev) => {
    const t = ev.target.closest('button'); if (!t) return;
    const dr = S.deckDraft; if (!dr) return;
    if (t.dataset.dslot) { S.deckSlot = t.dataset.dslot; renderDeck(); return; }
    const cur = S.deckSlot || 'main';
    if (t.dataset.dpick) { const id = t.dataset.dpick; const other = DSLOTS.find(([k]) => k !== cur && dr[k] === id); if (other) dr[other[0]] = dr[cur] || ''; dr[cur] = id; renderDeck(); return; }
    if (t.dataset.dclear) { dr[cur] = ''; renderDeck(); return; }
    if (t.dataset.dsave) { t.disabled = true; await rpc('set_deck', { p_main: dr.main || null, p_s1: dr.s1 || null, p_s2: dr.s2 || null, p_s3: dr.s3 || null }, 'บันทึกเด็คแล้ว'); }
  });

  Object.assign(App, { openKyc, levelInfo });
})();
