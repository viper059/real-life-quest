/* Real-life Quest — guilds (insurance fund, claims, votes) and family (parents give quests, verify kids' personal goals). */
(() => {
  const { sb, S, $, esc, num, ago, toast, rpc, loaders, renderers } = App;
  const CLAIM = { voting: 'กำลังโหวต', approved: 'โหวตผ่าน · รอทีมงานจ่าย', rejected: 'ไม่ผ่าน', paid: 'จ่ายแล้ว' };

  loaders.guild = async function () {
    const uid = S.user.id;
    const [g, m] = await Promise.all([
      sb.from('guilds').select('*').is('closed_at', null).order('fund_gold', { ascending: false }).limit(50),
      sb.from('guild_members').select('user_id,guild_id,role,joined_at,p:profiles!guild_members_user_id_fkey(username,display_name,base_level)').is('left_at', null)
    ]);
    S.guilds = g.data || []; S.memberCount = {};
    (m.data || []).forEach((r) => { S.memberCount[r.guild_id] = (S.memberCount[r.guild_id] || 0) + 1; });
    const me = (m.data || []).find((r) => r.user_id === uid);
    S.myGuild = me ? S.guilds.find((x) => x.id === me.guild_id) || null : null; S.myGuildRole = me ? me.role : null;
    S.gMembers = S.myGuild ? (m.data || []).filter((r) => r.guild_id === S.myGuild.id) : [];
    S.claims = []; S.myVotes = {};
    if (S.myGuild) {
      const [cl, v] = await Promise.all([
        sb.from('guild_claims').select('*, claimant:profiles!guild_claims_claimant_id_fkey(username,display_name)').eq('guild_id', S.myGuild.id).order('created_at', { ascending: false }).limit(20),
        sb.from('guild_votes').select('claim_id,approve').eq('user_id', uid)
      ]);
      S.claims = cl.data || []; (v.data || []).forEach((x) => { S.myVotes[x.claim_id] = x.approve; });
    }
  };
  loaders.birthdays = async function () {
    const { data } = await sb.rpc('guild_birthdays');
    S.birthdays = data || [];
  };
  loaders.family = async function () {
    const uid = S.user.id;
    const { data: me } = await sb.from('family_members').select('family_id, role').eq('user_id', uid).is('left_at', null).maybeSingle();
    S.family = null; S.famRole = null; S.famMembers = []; S.famQuests = []; S.famPending = [];
    if (!me) { famLoaded = true; return; }
    const [f, mem, q, pend, ph] = await Promise.all([
      sb.from('families').select('*').eq('id', me.family_id).single(),
      sb.from('family_members').select('user_id, role, p:profiles!family_members_user_id_fkey(username,display_name,base_level)').eq('family_id', me.family_id).is('left_at', null),
      sb.from('quests').select(App.QSEL).eq('family_id', me.family_id).in('status', ['open', 'in_progress', 'submitted']).order('created_at', { ascending: false }),
      me.role === 'parent' ? sb.rpc('family_pending_verifications') : Promise.resolve({ data: [] }),
      me.role === 'parent' ? sb.rpc('family_pending_habits') : Promise.resolve({ data: [] })
    ]);
    S.family = f.data; S.famRole = me.role; S.famMembers = mem.data || []; S.famQuests = q.data || []; S.famPending = Array.isArray(pend.data) ? pend.data : []; S.famHabits = Array.isArray(ph.data) ? ph.data : [];
    famLoaded = true;
  };

  /* ---------- small shared helpers (Builder D) ---------- */
  const ask = (o) => (App.ask ? App.ask(o) : Promise.resolve(window.confirm([o.title, o.body].filter(Boolean).join('\n'))));
  async function busy(b, fn) {
    if (b) { b.disabled = true; b.classList.add('busy'); b.setAttribute('aria-busy', 'true'); }
    try { return await fn(); } finally { if (b && b.isConnected) { b.disabled = false; b.classList.remove('busy'); b.removeAttribute('aria-busy'); } }
  }
  function keepForms(root, paint) {
    const snap = {}; let focus = null;
    root.querySelectorAll('form[id]').forEach((f) => {
      const v = {}; [...f.elements].forEach((e) => { if (e.name && e.type !== 'file' && e.value !== e.defaultValue) v[e.name] = e.value; }); snap[f.id] = v;
    });
    const a = document.activeElement;
    if (a && root.contains(a) && a.form && a.form.id && a.name) focus = [a.form.id, a.name, a.selectionStart, a.selectionEnd];
    const open = [...root.querySelectorAll('details[data-keep]')].filter((d) => d.open).map((d) => d.dataset.keep);
    paint();
    open.forEach((k) => { const d = root.querySelector(`details[data-keep="${k}"]`); if (d) d.open = true; });
    Object.entries(snap).forEach(([id, v]) => { const f = document.getElementById(id); if (f) Object.entries(v).forEach(([n, val]) => { if (f.elements[n]) f.elements[n].value = val; }); });
    if (focus) {
      const f = document.getElementById(focus[0]), e = f && f.elements[focus[1]];
      if (e) { e.focus({ preventScroll: true }); try { e.setSelectionRange(focus[2], focus[3]); } catch (_) { /* number inputs */ } }
    }
  }
  // P3 Builder M: shared icon set for chrome; emoji are only fallbacks if core's icons are missing
  const ic = (name, size, fb) => (App.icon && App.icon(name, size || 20)) || fb || '';
  // heraldic crest (original SVG): shield with brass rim; guild = crossed blades, family = house
  const crest = (kind, cls) => {
    const fam = kind === 'home', f = fam ? '#1f6f6b' : '#8f2e1f', f2 = fam ? '#14504d' : '#5e1a10';
    const emblem = fam ? '<path d="M20 31 32 21l12 10v13H20z" fill="#ffe9a8" stroke="#6b4500" stroke-width="2" stroke-linejoin="round"/><path d="M29 44v-7h6v7" fill="none" stroke="#6b4500" stroke-width="2"/><path d="M17 32 32 19l15 13" fill="none" stroke="#ffe9a8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
      : '<path d="M21 20l22 24M43 20 21 44" stroke="#ffe9a8" stroke-width="4" stroke-linecap="round"/><path d="M18 40l6 6M46 40l-6 6" stroke="#e8b13a" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="32" r="5" fill="#e8b13a" stroke="#6b4500" stroke-width="2"/>';
    return `<svg class="dg-crest ${cls || ''}" viewBox="0 0 64 76" aria-hidden="true" focusable="false">
      <path d="M32 3 59 11v24c0 19-12 32-27 38C17 67 5 54 5 35V11z" fill="#e8b13a" stroke="#6b4500" stroke-width="2"/>
      <path d="M32 9 53 15v20c0 15-9 26-21 31C20 61 11 50 11 35V15z" fill="${f}" stroke="${f2}" stroke-width="2"/>
      <path d="M32 9 53 15v6H11v-6z" fill="rgba(255,255,255,.12)"/>${emblem}</svg>`;
  };
  const nameOf = (m) => (m.p ? (m.p.display_name || m.p.username) : '') || 'นักผจญภัย';
  const initial = (s) => (String(s || '?').trim()[0] || '?').toUpperCase();
  // [icon, fallback emoji, label, chip class, seal colour]
  const GROLE = { leader: ['star', '👑', 'หัวกิลด์', 'lead', 'gold'], officer: ['shield', '🛡️', 'เจ้าหน้าที่', 'off', 'teal'], member: ['sword', '⚔️', 'สมาชิก', 'mem', 'brown'] };
  const FROLE = { parent: ['home', '🏡', 'ผู้ปกครอง', 'lead', 'gold'], child: ['vit', '🌱', 'ลูก', 'mem', 'teal'] };
  const roleOf = (r, map) => map[r] || map.member || map.child;
  const roleChip = (r, map) => { const x = roleOf(r, map); return `<span class="dg-role ${x[3]}"><span aria-hidden="true">${ic(x[0], 20, x[1])}</span>${x[2]}</span>`; };
  const gold = () => Number(S.wallet ? S.wallet.gold : 0);
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // long lists: show the first few, fold the rest into a <details> that survives re-renders
  const fold = (items, keep, n, label, ul) => {
    if (items.length <= n + 1) return items.join('');
    const more = `<details class="dg-fold" data-keep="${keep}"><summary>${label} (${items.length - n})</summary>${ul ? `<ul class="dg-list">${items.slice(n).join('')}</ul>` : items.slice(n).join('')}</details>`;
    return items.slice(0, n).join('') + (ul ? `<li class="dg-fold-li">${more}</li>` : more);
  };

  /* ---------- one page, two panes: [กิลด์ | ครอบครัว] (P2 Builder G) ---------- */
  const PANE_KEY = 'rlq.gfpane';
  let pane = null, wantPending = false, famLoaded = false;
  const famWaiting = () => (S.famRole === 'parent' ? (S.famPending || []).length + (S.famHabits || []).length : 0);
  function currentPane() {
    if (pane) return pane;
    try { const v = sessionStorage.getItem(PANE_KEY); if (v === 'guild' || v === 'family') return v; } catch (_) { /* private mode */ }
    return S.myGuild ? 'guild' : S.family ? 'family' : 'guild';
  }
  function setPane(p, remember) {
    pane = p;
    if (remember) { try { sessionStorage.setItem(PANE_KEY, p); } catch (_) { /* private mode */ } }
    applyPane();
  }
  function mountPane() {
    if ($('gfSeg')) return;
    const view = $('view-guild'), h1 = view && view.querySelector('.page-title'); if (!h1) return;
    h1.insertAdjacentHTML('afterend', `<div class="seg dg-seg" id="gfSeg" role="group" aria-label="เลือกดูกิลด์หรือครอบครัว">
      <button type="button" data-gfseg="guild" aria-controls="guildPanel">${ic('shield', 20, '🛡️')} กิลด์</button>
      <button type="button" data-gfseg="family" aria-controls="familyPanel">${ic('home', 20, '🏡')} ครอบครัว<span class="nav-dot hidden" id="gfDot"></span></button></div>`);
    const bd = $('guildBirthdays'); if (bd) $('guildPanel').after(bd); // birthdays sit under the guild, not above its banner
    const famSec = $('familyPanel').closest('.section'); if (famSec) { famSec.classList.add('dg-pane-fam'); const t = famSec.querySelector('.sec-title'); if (t) t.classList.add('hidden'); }
    $('gfSeg').addEventListener('click', (ev) => { const b = ev.target.closest('[data-gfseg]'); if (b) setPane(b.dataset.gfseg, true); });
  }
  function applyPane() {
    mountPane();
    const p = currentPane(), fam = p === 'family';
    document.querySelectorAll('[data-gfseg]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.gfseg === p)));
    $('view-guild').classList.toggle('gf-fam', fam);
    const h1 = $('view-guild').querySelector('.page-title'); if (h1) h1.textContent = fam ? 'ครอบครัว' : 'กิลด์';
    $('guildPanel').classList.toggle('hidden', fam);
    const famSec = $('familyPanel').closest('.section'); if (famSec) famSec.classList.toggle('hidden', !fam);
    const a = $('famAlert'); if (a) a.classList.toggle('hidden', fam);
    const bd = $('guildBirthdays'); if (bd) bd.classList.toggle('hidden', fam || !S.myGuild || !(S.birthdays || []).length);
  }
  function goPending() {
    setPane('family', false);
    requestAnimationFrame(() => {
      const t = $('famPendingCard') || $('familyPanel');
      if (t && t.scrollIntoView) t.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
    });
  }
  // deep links: #family always opens the family pane; #guild (the parents' "waiting for you" notification) does too when something is waiting
  function onHash() {
    const h = (location.hash || '').replace(/^#/, '');
    if (h !== 'family' && h !== 'guild') return;
    if (!famLoaded || !S.profile) { wantPending = h; return; }
    resolveHash(h);
  }
  function resolveHash(h) {
    if (h === 'family' && S.tab !== 'guild' && App.setTab) App.setTab('guild');
    if (h === 'family' || famWaiting()) goPending();
  }
  window.addEventListener('hashchange', () => setTimeout(onHash, 0));
  setTimeout(onHash, 0);

  function health(g) {
    const n = S.memberCount[g.id] || 1, pct = Math.min(100, Math.round((Number(g.fund_gold) / (n * 500)) * 100));
    return pct >= 50 ? { pct, hp: 'high', label: 'มั่นคง', color: 'var(--teal-600)', bg: 'var(--teal-tint)', fg: 'var(--teal-ink)' }
      : pct >= 20 ? { pct, hp: 'mid', label: 'ระวัง', color: 'var(--exp)', bg: '#f6e8cf', fg: '#7a4a06' }
      : { pct, hp: 'low', label: 'เสี่ยง', color: 'var(--danger)', bg: 'var(--danger-tint)', fg: 'var(--danger-ink)' };
  }
  function memberRow(m, roleMap, actions) {
    const me = m.user_id === S.user.id;
    return `<li class="dg-mem${me ? ' me' : ''}"><span class="seal ${roleOf(m.role, roleMap)[4]} dg-face" aria-hidden="true">${esc(initial(nameOf(m)))}</span>
      <div class="dg-mem-txt"><b>${esc(nameOf(m))}${me ? ' <span class="dg-you">คุณ</span>' : ''}</b><span class="small muted">Lv.${m.p ? m.p.base_level : 1}</span></div>
      ${roleChip(m.role, roleMap)}${actions ? `<div class="dg-mem-act">${actions}</div>` : ''}</li>`;
  }

  function renderGuild() { keepForms($('guildPanel'), paintGuild); applyPane(); }
  function paintGuild() {
    const el = $('guildPanel');
    if (!S.myGuild) {
      el.innerHTML = `<div class="card hello stack" style="margin-bottom:12px"><b class="dg-ihead">${ic('shield', 20, '🛡️')} กิลด์คืออะไร?</b><span class="small">กลุ่มเพื่อนที่ช่วยกันสมทบกองทุนกลาง ถ้าสมาชิกคนไหนเจอเหตุจำเป็น กิลด์โหวตจ่ายช่วยได้ · เข้ากิลด์ที่เปิดรับก่อน หรือตั้งกิลด์ของตัวเอง</span></div>
      <div class="grid" style="align-items:start">
        <div class="card stack" style="gap:4px"><h2 class="dg-h ribbon-h">กิลด์ที่เปิดรับ</h2>
          ${S.guilds.length ? `<ul class="dg-list">${fold(S.guilds.map((g) => { const n = S.memberCount[g.id] || 0, h = health(g); return `<li class="dg-mem">${crest('guild', 'sm')}
            <div class="dg-mem-txt"><b>${esc(g.name)}</b><span class="small muted">${n}/${g.member_cap} คน · ${ic('coin', 20, '💰')} ${num(g.fund_gold)} G · <span style="color:${h.fg}">${h.label}</span></span></div>
            ${n < g.member_cap ? `<button class="btn action" data-gjoin="${g.id}">เข้าร่วม</button>` : '<span class="dg-role mem">เต็มแล้ว</span>'}</li>`; }), 'glist', 5, 'ดูกิลด์อื่น', true)}</ul>` : '<div class="empty">ยังไม่มีกิลด์ — ตั้งกิลด์แรกเลย</div>'}
        </div>
        <form id="guildCreate" class="card stack"><h2 class="dg-h ribbon-h">ตั้งกิลด์ใหม่</h2>
          <label class="f">ชื่อกิลด์<input name="n" required minlength="3" maxlength="40" placeholder="เช่น อัศวินริมน้ำ"></label>
          <label class="f">คำขวัญ (ไม่บังคับ)<input name="m" maxlength="120"></label>
          <button class="btn primary" type="submit">ตั้งกิลด์</button>
          <span class="small muted">คุณจะเป็นหัวกิลด์ · กิลด์มีกองทุนประกันร่วม สมาชิกช่วยกันสมทบ และโหวตจ่ายเมื่อมีคนเดือดร้อนจากงาน</span></form>
      </div>`;
      return;
    }
    const g = S.myGuild, h = health(g), n = S.gMembers.length, leader = S.myGuildRole === 'leader';
    const myRole = GROLE[S.myGuildRole] || GROLE.member;
    const openClaims = S.claims.filter((c) => c.status === 'voting' && new Date(c.closes_at) > Date.now() && c.claimant_id !== S.user.id && !(c.id in S.myVotes)).length;
    el.innerHTML = `
      <div class="dg-banner frame">
        <div class="dg-banner-top">${crest('guild')}
          <div style="min-width:0"><h2 class="dg-name">${esc(g.name)}</h2>${g.motto ? `<div class="dg-motto">“${esc(g.motto)}”</div>` : ''}</div></div>
        <div class="dg-stats">
          <div class="dg-stat"><span class="k">สมาชิก</span><b class="num">${n}/${g.member_cap}</b></div>
          <div class="dg-stat"><span class="k">${ic('coin', 20, '💰')} กองทุน</span><b class="g">${num(g.fund_gold)} G</b></div>
          <div class="dg-stat"><span class="k">บทบาทฉัน</span><b>${ic(myRole[0], 20, myRole[1])}<span class="nw">${myRole[2]}</span></b></div>
        </div>
      </div>
      <div class="dg-actions">
        <button class="btn primary" type="button" data-gact="give" ${gold() > 0 ? '' : 'disabled'}>${ic('coin', 20, '🪙')} สมทบกองทุน</button>
        <button class="btn sec" type="button" data-gact="claim" ${Number(g.fund_gold) > 0 ? '' : 'disabled'}>${ic('health', 20, '🩹')} ขอเคลม</button>
      </div>
      ${gold() > 0 && Number(g.fund_gold) > 0 ? '' : `<p class="dg-why">${gold() > 0 ? '' : 'สมทบได้เมื่อมี Gold — ทำกิจวัตรเพื่อรับ Gold · '}${Number(g.fund_gold) > 0 ? '' : 'กองทุนยังว่าง ยังขอเคลมไม่ได้'}</p>`}
      <div class="grid" style="align-items:start;margin-top:12px">
        <div class="frame light stack dg-fund hp-${h.hp}">
          <div class="row between"><h2 class="dg-h ribbon-h">กองทุนประกันกิลด์</h2><span class="tag dg-hp" style="background:${h.bg};color:${h.fg}">${h.label} · ${h.pct}%</span></div>
          <div class="meter hp lg" data-hp="${h.hp}" style="--pct:${h.pct}" role="progressbar" aria-label="สุขภาพกองทุน ${h.label}" aria-valuenow="${h.pct}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="${num(g.fund_gold)} จากเป้า ${num(n * 500)} G (${h.pct}%)"><i></i><b class="meter-l" aria-hidden="true">${num(g.fund_gold)} / ${num(n * 500)} G</b></div>
          <span class="small muted">เป้าหมาย 500 G ต่อสมาชิก · เสี่ยง &lt; 20% · ระวัง 20–50% · มั่นคง ≥ 50%</span></div>
        <div class="card stack" style="gap:4px"><div class="row dg-hrow"><h2 class="dg-h ribbon-h">เคลมของกิลด์</h2>${openClaims ? `<span class="dg-role lead">รอคุณโหวต ${openClaims}</span>` : ''}</div>
          ${S.claims.length ? fold(S.claims.map((c) => {
            const mine = c.claimant_id === S.user.id, voted = c.id in S.myVotes, open = c.status === 'voting' && new Date(c.closes_at) > Date.now();
            return `<div class="tx dg-claim st-${esc(c.status)}" style="flex-wrap:wrap"><div style="flex:1 1 200px;min-width:0"><b class="dg-camt">${ic('coin', 20, '')} ${num(c.amount)} G</b> · ${esc(c.claimant ? (c.claimant.display_name || c.claimant.username) : '')}
              <div class="small" style="color:var(--ink-soft)">${esc(c.reason)}</div>
              <div class="small muted"><span class="dg-cst">${CLAIM[c.status]}</span>${c.status === 'voting' ? ` · เห็นด้วย ${c.yes_votes} / ไม่เห็นด้วย ${c.no_votes}${voted ? ' · คุณโหวต' + (S.myVotes[c.id] ? 'เห็นด้วย' : 'ไม่เห็นด้วย') : ''}` : ''}${mine && open ? ' · เคลมของคุณ โหวตเองไม่ได้' : ''}</div></div>
              ${open && !mine ? `<div class="row" style="width:100%"><button class="btn action dg-vote" style="flex:1" data-vote="${c.id}" data-yes="1">${ic('check', 20, '👍')} เห็นด้วย</button><button class="btn sec dg-vote" style="flex:1" data-vote="${c.id}" data-yes="0"><span class="dg-x" aria-hidden="true">✕</span> ไม่เห็นด้วย</button></div>` : ''}</div>`;
          }), 'gclaims', Math.max(3, openClaims), 'ดูเคลมก่อนหน้า') : '<div class="empty">ยังไม่มีเคลม · ถ้าเจอเหตุจำเป็นจากงาน กด “ขอเคลม” ด้านบน</div>'}</div>
        <div class="card stack" style="gap:4px"><h2 class="dg-h ribbon-h">สมาชิก (${n})</h2>
          <ul class="dg-list">${fold(S.gMembers.slice().sort((a, b) => (a.role === 'leader' ? -1 : b.role === 'leader' ? 1 : a.user_id === S.user.id ? -1 : b.user_id === S.user.id ? 1 : 0)).map((m) => memberRow(m, GROLE,
            leader && m.user_id !== S.user.id ? `<button class="btn sec sm" data-glead="${m.user_id}">ให้เป็นหัวกิลด์</button>` : '')), 'gmem', 5, 'ดูสมาชิกทั้งหมด', true)}</ul></div>
      </div>
      <div class="dg-leave-row"><button class="dg-leave-link" id="gLeave" type="button">${n === 1 ? 'ออกและปิดกิลด์ (คืนเงินกองทุนให้คุณ)' : leader ? 'ออกจากกิลด์ (โอนหัวกิลด์ก่อน)' : 'ออกจากกิลด์'}</button></div>`;
  }

  /* guild money: contribute (sheet with presets, balance after, confirm) and claim */
  function openContribute(pre) {
    const have = gold(), g = S.myGuild; if (!g) return;
    App.openSheet('สมทบกองทุนกิลด์', `<form id="gContribute" class="stack dsheet" novalidate>
      <div class="dw-have"><span aria-hidden="true">${ic('coin', 20, '🪙')}</span> คุณมี <b>${num(have)} G</b> · กองทุนตอนนี้ <b>${num(g.fund_gold)} G</b></div>
      <div class="row">${[10, 50, 100, 500].map((v) => `<button type="button" class="pill" data-amt="${v}" ${v > have ? 'disabled' : ''}>${num(v)} G</button>`).join('')}</div>
      <label class="f">จำนวนที่สมทบ (G)<input name="a" type="number" min="1" step="1" required inputmode="numeric" value="${esc(pre || '')}"></label>
      <div class="dw-after" id="gAfter" aria-live="polite"></div>
      <span class="small muted">เงินสมทบเป็นของกองทุนกลาง ใช้ช่วยสมาชิกที่เดือดร้อนตามผลโหวต · ถอนคืนไม่ได้ (ยกเว้นตอนปิดกิลด์)</span>
      <button class="btn primary" type="submit" id="gGiveBtn">สมทบ</button></form>`);
    const f = $('gContribute');
    const check = () => {
      const a = Math.floor(Number(f.elements.a.value || 0));
      const bad = !a || a < 1 ? 'เลือกหรือพิมพ์จำนวน Gold' : a > have ? `Gold ไม่พอ — ขาดอีก ${num(a - have)} G` : '';
      $('gAfter').innerHTML = bad ? `<span class="dw-warn">${bad}</span>` : `หลังสมทบคุณเหลือ <b>${num(have - a)} G</b> · กองทุนจะเป็น <b>${num(Number(g.fund_gold) + a)} G</b>`;
      $('gGiveBtn').disabled = !!bad; return !bad;
    };
    f.addEventListener('input', check);
    f.addEventListener('click', (e) => { const b = e.target.closest('[data-amt]'); if (b) { f.elements.a.value = b.dataset.amt; check(); } });
    check();
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (!check()) return;
      const a = Math.floor(Number(f.elements.a.value)), btn = ev.submitter || $('gGiveBtn');
      const yes = await ask({ title: `สมทบ ${num(a)} G เข้ากองทุน “${g.name}”?`, body: `หลังสมทบคุณเหลือ ${num(have - a)} G · เงินเข้ากองทุนกลางแล้วถอนคืนไม่ได้`, cost: { gold: a }, ok: 'สมทบเลย' });
      if (!yes) { if (!$('gContribute')) openContribute(a); return; }
      const ok = await busy(btn, () => rpc('contribute_guild', { p_amount: a }, `สมทบ ${num(a)} G แล้ว ขอบคุณที่ช่วยกิลด์!`));
      if (ok) { if ($('gContribute')) App.closeSheet(); } else if (!$('gContribute')) openContribute(a);
    };
  }
  function openClaim() {
    const g = S.myGuild; if (!g) return;
    App.openSheet('ขอเคลมจากกองทุน', `<form id="gClaim" class="stack dsheet">
      <div class="dw-have"><span aria-hidden="true">${ic('coin', 20, '💰')}</span> กองทุนมี <b>${num(g.fund_gold)} G</b></div>
      <label class="f">จำนวน (G) — ไม่เกินเงินในกองทุน<input name="a" type="number" min="1" max="${Number(g.fund_gold)}" step="1" required inputmode="numeric"></label>
      <label class="f">เหตุผล<textarea name="r" required minlength="5" maxlength="500" rows="3" placeholder="เช่น เครื่องมือเสียหายระหว่างเควสต์"></textarea></label>
      <span class="small muted">สมาชิกคนอื่นจะโหวต ถ้าผ่าน ทีมงานจ่ายจากกองทุนให้คุณ · มีเคลมค้างได้ครั้งละ 1 รายการ</span>
      <button class="btn primary" type="submit">ส่งให้สมาชิกโหวต</button></form>`);
    $('gClaim').onsubmit = async (ev) => {
      ev.preventDefault(); const f = ev.target;
      const ok = await busy(ev.submitter, () => rpc('file_guild_claim', { p_amount: Number(f.elements.a.value), p_reason: f.elements.r.value.trim() }, 'ส่งเคลมให้สมาชิกโหวตแล้ว'));
      if (ok && $('gClaim')) App.closeSheet();
    };
  }

  function famBadge() {
    const n = S.famRole === 'parent' ? (S.famPending || []).length + (S.famHabits || []).length : 0;
    const b = $('guildBadge'); if (b) { b.textContent = n > 9 ? '9+' : n; b.classList.toggle('hidden', !n); b.setAttribute('aria-label', n + ' รายการรอรับรอง'); }
    const a = $('famAlert'); if (a) a.innerHTML = n ? `<button type="button" class="card hello row between dg-alert" data-gfgo="pending"><span><b>มี ${n} รายการรอคุณรับรอง</b><br><span class="small">ลูกส่งกิจวัตร/เป้าหมายมา · แตะเพื่อเปิดหน้าครอบครัว</span></span><span aria-hidden="true">→</span></button>` : '';
    mountPane();
    const d = $('gfDot'); if (d) { d.classList.toggle('hidden', !n); d.setAttribute('aria-label', n ? n + ' รายการรอรับรอง' : ''); }
  }
  function renderFamily() {
    famBadge(); keepForms($('familyPanel'), paintFamily); applyPane();
    if (wantPending && famLoaded && S.profile) { const h = wantPending; wantPending = false; setTimeout(() => resolveHash(h), 0); }
  }
  function paintFamily() {
    const el = $('familyPanel');
    if (!S.family) {
      el.innerHTML = `<div class="grid" style="align-items:start">
        <form id="famJoin" class="card stack"><h3 class="dg-h ribbon-h">เข้าบ้านด้วยรหัส</h3>
          <label class="f">รหัสบ้าน (ขอจากผู้ปกครอง)<input name="c" required maxlength="12" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase;font-family:var(--font-num);letter-spacing:.08em"></label>
          <span class="small muted">เข้าบ้านในฐานะลูกก่อน — ถ้าคุณเป็นผู้ปกครองอีกคน ให้ผู้ปกครองในบ้านกด “ตั้งเป็นผู้ปกครอง” ให้</span>
          <button class="btn action" type="submit">เข้าบ้าน</button></form>
        <form id="famCreate" class="card stack"><h3 class="dg-h ribbon-h">สร้างบ้านของฉัน (ผู้ปกครอง)</h3>
          <label class="f">ชื่อบ้าน<input name="n" required minlength="2" maxlength="40" placeholder="เช่น บ้านริมน้ำ"></label><button class="btn primary" type="submit">สร้างบ้าน</button>
          <span class="small muted">ผู้ปกครองมอบเควสต์ให้ลูกโดยใช้ Gold ของตัวเอง ส่ง Crystal ให้ลูกได้ และรับรองเป้าหมายส่วนตัวของลูก (ได้ EXP 2 เท่า)</span></form></div>`;
      return;
    }
    const parent = S.famRole === 'parent';
    const kids = S.famMembers.filter((m) => m.role === 'child');
    const waiting = S.famPending.length + (S.famHabits || []).length;
    el.innerHTML = `
      <div class="dg-banner home frame">
        <div class="dg-banner-top">${crest('home')}
          <div style="min-width:0"><h2 class="dg-name">${esc(S.family.name)}</h2>
          ${parent ? `<div class="dg-code">รหัสเชิญ <b>${esc(S.family.join_code)}</b> <button class="btn sec sm" type="button" data-famcopy="1">คัดลอก</button></div>` : '<div class="dg-motto">ผู้ปกครองมอบเควสต์และรับรองเป้าหมายให้คุณ</div>'}</div></div>
        <div class="dg-stats">
          <div class="dg-stat"><span class="k">สมาชิก</span><b class="num">${S.famMembers.length}</b></div>
          <div class="dg-stat"><span class="k">${ic('scroll', 20, '📜')} เควสต์</span><b class="num">${S.famQuests.length}</b></div>
          <div class="dg-stat"><span class="k">บทบาทฉัน</span><b>${parent ? ic('home', 20, '🏡') + '<span class="nw">ผู้ปกครอง</span>' : ic('vit', 20, '🌱') + '<span class="nw">ลูก</span>'}</b></div>
        </div>
      </div>
      ${parent ? `<div class="dg-actions">
        <button class="btn primary" type="button" data-fact="post" ${kids.length && gold() > 0 ? '' : 'disabled'}>${ic('scroll', 20, '📜')} มอบเควสต์ให้ลูก</button>
        <button class="btn sec" type="button" data-fact="gift" ${kids.length && Number(S.wallet.crystal) > 0 ? '' : 'disabled'}>${ic('chest', 20, '🎁')} ส่ง Crystal</button></div>
        ${!kids.length ? '<p class="dg-why">ยังไม่มีลูกในบ้าน — ส่งรหัสเชิญด้านบนให้ลูกกรอกในแอปของเขา</p>' : gold() > 0 && Number(S.wallet.crystal) > 0 ? '' : `<p class="dg-why">${gold() > 0 ? '' : 'มอบเควสต์ต้องมี Gold เป็นรางวัล · '}${Number(S.wallet.crystal) > 0 ? '' : 'ส่ง Crystal ได้เมื่อมี Crystal'}</p>`}` : ''}
      <div class="grid" style="align-items:start;margin-top:12px">
      ${parent && waiting ? `<div class="card stack dg-pending" id="famPendingCard" style="gap:4px"><h3 class="dg-h ribbon-h">รอคุณรับรอง (${waiting})</h3>
        ${(S.famHabits || []).map((v) => `<div class="tx" style="flex-wrap:wrap"><span aria-hidden="true" style="font-size:22px">${v.icon}</span><div style="flex:1 1 160px;min-width:0"><b style="font-weight:600">${esc(v.user)}</b> · ${esc(v.title)}<div class="small muted">${ago(v.logged_at)} · กิจวัตร +${v.exp} EXP</div></div>
          <div class="row"><button class="btn action sm" data-hverify="${v.id}" data-ok="1">${ic('check', 20, '✓')} รับรอง</button><button class="btn sec sm" data-hverify="${v.id}" data-ok="0">ไม่ใช่</button></div></div>`).join('')}
        ${S.famPending.map((v) => `<div class="tx" style="flex-wrap:wrap"><div style="flex:1 1 160px;min-width:0"><b style="font-weight:600">${esc(v.user)}</b> · ${esc(v.title)}<div class="small muted">${ago(v.done_at)} · ได้ ${v.exp} EXP ถ้ารับรอง</div></div>
          <button class="btn action sm" data-verify="${v.pq_id}" data-period="${esc(v.period)}">${ic('check', 20, '✓')} รับรอง</button></div>`).join('')}
        </div>` : ''}
      <div class="card stack" style="gap:4px"><h3 class="dg-h ribbon-h">สมาชิกในบ้าน</h3>
        <ul class="dg-list">${S.famMembers.slice().sort((a, b) => (a.role === b.role ? 0 : a.role === 'parent' ? -1 : 1)).map((m) => memberRow(m, FROLE,
          parent && m.role === 'child' && m.p ? `<button class="btn sec sm" data-gift="${esc(m.p.username)}">${ic('chest', 20, '🎁')} ส่ง Crystal</button><button class="btn sec sm" data-famrole="${esc(m.user_id)}" data-to="parent" data-name="${esc(nameOf(m))}">ตั้งเป็นผู้ปกครอง</button>` : '')).join('')}</ul></div>
      </div>
    <h3 class="dg-h ribbon-h" style="margin-top:14px;margin-bottom:8px">เควสต์ในบ้าน${S.famQuests.length ? ` (${S.famQuests.length})` : ''}</h3>
    ${S.famQuests.length ? `<div class="grid">${S.famQuests.slice(0, 3).map((q) => App.questCard(q, 'family')).join('')}</div>
      ${S.famQuests.length > 4 ? `<details class="dg-fold" data-keep="fquests"><summary>ดูเควสต์ในบ้านทั้งหมด (${S.famQuests.length - 3})</summary><div class="grid">${S.famQuests.slice(3).map((q) => App.questCard(q, 'family')).join('')}</div></details>`
        : S.famQuests.length === 4 ? `<div class="grid" style="margin-top:12px">${App.questCard(S.famQuests[3], 'family')}</div>` : ''}`
      : `<div class="empty">ยังไม่มีเควสต์ในบ้าน${parent ? ' · กด “มอบเควสต์ให้ลูก” ด้านบน' : ''}</div>`}
    <div class="dg-leave-row"><button class="dg-leave-link" id="famLeave" type="button">ออกจากบ้าน</button></div>`;
  }

  /* family quest: reward Gold is locked from the parent's wallet */
  function openFamPost(pre) {
    pre = pre || {}; const have = gold();
    App.openSheet('มอบเควสต์ให้ลูก', `<form id="famPost" class="stack dsheet" novalidate>
      <label class="f">งาน<input name="t" required minlength="4" maxlength="120" placeholder="เช่น จัดโต๊ะหนังสือให้เรียบร้อย" value="${esc(pre.t || '')}"></label>
      <label class="f">รายละเอียด (ไม่บังคับ)<textarea name="d" maxlength="2000" rows="2">${esc(pre.d || '')}</textarea></label>
      <div class="dw-have"><span aria-hidden="true">${ic('coin', 20, '🪙')}</span> คุณมี <b>${num(have)} G</b></div>
      <div class="row">${[10, 20, 50, 100].map((v) => `<button type="button" class="pill" data-amt="${v}" ${v > have ? 'disabled' : ''}>${num(v)} G</button>`).join('')}</div>
      <label class="f">รางวัล (G)<input name="g" type="number" min="1" step="1" required inputmode="numeric" value="${esc(pre.g || '')}"></label>
      <div class="dw-after" id="famAfter" aria-live="polite"></div>
      <span class="small muted">Gold รางวัลจะถูกล็อกจากกระเป๋าคุณทันที และจ่ายให้ลูกเมื่อคุณยืนยันว่างานเสร็จ · ยกเลิกเควสต์แล้วได้คืน</span>
      <button class="btn primary" type="submit" id="famPostBtn">มอบเควสต์</button></form>`);
    const f = $('famPost');
    const check = () => {
      const a = Math.floor(Number(f.elements.g.value || 0)), t = f.elements.t.value.trim();
      const bad = t.length < 4 ? 'ตั้งชื่องานอย่างน้อย 4 ตัวอักษร' : !a || a < 1 ? 'ใส่รางวัลเป็น Gold' : a > have ? `Gold ไม่พอ — ขาดอีก ${num(a - have)} G` : '';
      $('famAfter').innerHTML = bad ? `<span class="dw-warn">${bad}</span>` : `ล็อก ${num(a)} G · คุณจะเหลือใช้ <b>${num(have - a)} G</b>`;
      $('famPostBtn').disabled = !!bad; return !bad;
    };
    f.addEventListener('input', check);
    f.addEventListener('click', (e) => { const b = e.target.closest('[data-amt]'); if (b) { f.elements.g.value = b.dataset.amt; check(); } });
    check();
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (!check()) return;
      const v = { t: f.elements.t.value.trim(), d: f.elements.d.value.trim(), g: Math.floor(Number(f.elements.g.value)) }, btn = ev.submitter || $('famPostBtn');
      const yes = await ask({ title: `มอบเควสต์ “${v.t}”?`, body: `ล็อกรางวัล ${num(v.g)} G จากกระเป๋าคุณ จ่ายให้ลูกเมื่องานเสร็จ · คุณจะเหลือใช้ ${num(have - v.g)} G`, cost: { gold: v.g }, ok: 'มอบเควสต์' });
      if (!yes) { if (!$('famPost')) openFamPost(v); return; }
      const ok = await busy(btn, () => rpc('post_family_quest', { p_title: v.t, p_description: v.d || null, p_reward_gold: v.g, p_urgent_minutes: null }, 'มอบเควสต์แล้ว'));
      if (ok) { if ($('famPost')) App.closeSheet(); } else if (!$('famPost')) openFamPost(v);
    };
  }

  function birthdayRow(b) {
    const d = new Date(b.next_birthday);
    const when = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
    const label = b.is_today ? 'วันนี้! 🎂' : b.days_until === 1 ? 'พรุ่งนี้' : `อีก ${b.days_until} วัน`;
    return `<div class="tx"><span aria-hidden="true" style="font-size:18px">${b.is_today ? '🎉' : '🎂'}</span>
      <div style="flex:1;min-width:0">${esc(b.display_name || b.username)}</div>
      <span class="small ${b.is_today ? '' : 'muted'}" style="${b.is_today ? 'color:var(--teal-ink);font-weight:600' : ''}">${when} · ${label}</span></div>`;
  }
  function renderBirthdays() {
    const list = S.birthdays || [];
    const html = list.length ? list.map(birthdayRow).join('') : '<div class="small muted">ยังไม่มีข้อมูลวันเกิดในกิลด์ — ตั้งวันเกิดของคุณได้ที่แท็บตัวละคร</div>';
    const side = $('birthdayList'); if (side) side.innerHTML = html;
    const sp = $('sidePanel'); if (sp) sp.classList.toggle('empty', !list.length);
    const inline = $('guildBirthdays');
    if (inline) { if (S.myGuild && list.length) inline.innerHTML = `<h3 class="dg-h ribbon-h">วันเกิดเพื่อนกิลด์</h3>${html}`; applyPane(); }
  }
  renderers.push(renderGuild, renderFamily, renderBirthdays);

  $('famAlert').addEventListener('click', (ev) => { if (ev.target.closest('[data-gfgo="pending"]')) goPending(); });
  $('guildPanel').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target;
    if (f.id === 'guildCreate') { if (await busy(ev.submitter, () => rpc('create_guild', { p_name: f.elements.n.value.trim(), p_motto: f.elements.m.value.trim() || null }, 'ตั้งกิลด์แล้ว — คุณเป็นหัวกิลด์!')) && $('guildCreate')) $('guildCreate').reset(); }
  });
  $('guildPanel').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b || b.type === 'submit') return;
    if (b.dataset.gact === 'give') return openContribute();
    if (b.dataset.gact === 'claim') return openClaim();
    if (b.dataset.gjoin) { const g = S.guilds.find((x) => x.id === b.dataset.gjoin); await busy(b, () => rpc('join_guild', { p_guild: b.dataset.gjoin }, `เข้ากิลด์ ${g ? g.name : ''} แล้ว`)); }
    if (b.dataset.vote) { await busy(b, () => rpc('vote_guild_claim', { p_claim: b.dataset.vote, p_approve: b.dataset.yes === '1' },
      (s) => s === 'approved' ? 'โหวตผ่านแล้ว รอทีมงานจ่าย' : s === 'rejected' ? 'เคลมไม่ผ่าน' : 'บันทึกโหวตแล้ว')); }
    if (b.dataset.glead && await ask({ title: 'โอนตำแหน่งหัวกิลด์?', body: 'สมาชิกคนนี้จะเป็นหัวกิลด์แทนคุณ และคุณจะเป็นสมาชิกธรรมดา', ok: 'โอนตำแหน่ง', danger: true })) await busy(b, () => rpc('transfer_leader', { p_user: b.dataset.glead }, 'โอนตำแหน่งแล้ว'));
    if (b.id === 'gLeave') {
      const last = S.gMembers.length === 1;
      if (await ask(last ? { title: 'ออกและปิดกิลด์?', body: `คุณเป็นคนสุดท้าย กิลด์จะปิด และเงินกองทุน ${num(S.myGuild.fund_gold)} G คืนให้คุณ`, ok: 'ปิดกิลด์', danger: true }
        : { title: 'ออกจากกิลด์นี้?', body: 'เงินที่สมทบไปแล้วอยู่กับกองทุน ไม่ได้คืน', ok: 'ออกจากกิลด์', danger: true })) await busy(b, () => rpc('leave_guild', {}, 'ออกจากกิลด์แล้ว'));
    }
  });
  $('familyPanel').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target;
    if (f.id === 'famCreate') await busy(ev.submitter, () => rpc('create_family', { p_name: f.elements.n.value.trim() }, 'สร้างบ้านแล้ว — ส่งรหัสเชิญให้ลูกได้เลย'));
    if (f.id === 'famJoin') await busy(ev.submitter, () => rpc('join_family', { p_code: f.elements.c.value.trim().toUpperCase(), p_role: 'child' }, 'เข้าบ้านแล้ว'));
  });
  $('familyPanel').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.fact === 'post') return openFamPost();
    if (b.dataset.fact === 'gift') { const k = S.famMembers.filter((m) => m.role === 'child' && m.p); return App.openSendCrystal(k.length === 1 ? k[0].p.username : ''); }
    if (b.dataset.famcopy) { if (navigator.clipboard) navigator.clipboard.writeText(S.family.join_code).then(() => toast('คัดลอกรหัสเชิญแล้ว'), () => toast('คัดลอกไม่ได้ — จดรหัสไว้แทน', true)); return; }
    if (b.id === 'famLeave' && await ask({ title: 'ออกจากบ้านนี้?', body: S.famRole === 'parent' ? 'เควสต์ที่คุณมอบไว้และยังไม่เสร็จอาจถูกยกเลิก' : 'ต้องขอรหัสใหม่ถ้าจะกลับเข้าบ้าน', ok: 'ออกจากบ้าน', danger: true })) await busy(b, () => rpc('leave_family', {}, 'ออกจากบ้านแล้ว'));
    if (b.dataset.verify) await busy(b, () => rpc('verify_personal', { p_pq: b.dataset.verify, p_period: b.dataset.period }, 'รับรองแล้ว ลูกได้ EXP 2 เท่า'));
    if (b.dataset.gift) App.openSendCrystal(b.dataset.gift);
    if (b.dataset.famrole && await ask({ title: `ตั้ง ${b.dataset.name || 'สมาชิกคนนี้'} เป็นผู้ปกครอง?`, body: 'ผู้ปกครองมอบเควสต์ด้วย Gold ของตัวเอง ส่ง Crystal และรับรองงานของลูกได้', ok: 'ตั้งเป็นผู้ปกครอง' })) await busy(b, () => rpc('set_family_role', { p_user: b.dataset.famrole, p_role: b.dataset.to }, 'ตั้งเป็นผู้ปกครองแล้ว'));
    if (b.dataset.hverify) await busy(b, () => rpc('verify_habit', { p_log: Number(b.dataset.hverify), p_approve: b.dataset.ok === '1' }, b.dataset.ok === '1' ? 'รับรองแล้ว' : 'แจ้งลูกแล้ว'));
  });
})();
