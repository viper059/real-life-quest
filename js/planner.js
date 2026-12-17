/* Real-life Quest — planner: daily quests + streak chest, monthly quests + reward track, personal goals (family-verified for 2× EXP). */
(() => {
  const { sb, S, $, esc, num, toast, rpc, refresh, loaders, renderers, geolocate, upload, openSheet, closeSheet, distanceKm } = App;
  const PCAT = { health: 'สุขภาพ', study: 'เรียนรู้', money: 'การเงิน', home: 'บ้าน', discipline: 'วินัย', other: 'อื่น ๆ' };
  const REPEAT = { daily: 'ทุกวัน', weekly: 'ทุกสัปดาห์', monthly: 'ทุกเดือน' };
  const DIFF = { 1: 'ง่าย', 2: 'กลาง', 3: 'ยาก' };

  /* ---------- P3 Builder M: chrome icons + "today cleared" celebration ---------- */
  // core icon set; two extra glyphs drawn in the same style (24 grid, 2px round stroke) for the doors core has no icon for
  const EXTRA = {
    bowl: '<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0z"/><path d="M8 19.5h8"/><path d="M14 4l6 5M11 6l6 4"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M14 14h2M8 17h2"/>'
  };
  const ic = (name, size, fb) => {
    const sz = size || 20;
    if (EXTRA[name]) return `<svg class="ico ico-${name}" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${EXTRA[name]}</svg>`;
    return (App.icon && App.icon(name, sz)) || fb || '';
  };
  // once per (Bangkok) day: the banner when the last required daily task is done, or the chest opens
  let lastGoal = null, lastGain = null, celMem = '';
  const gain = (n) => { lastGain = { exp: Number(n) || 0, at: Date.now() }; };
  function dayCleared(exp) {
    const k = 'rlq.dayclear.' + new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    try { if (sessionStorage.getItem(k)) return false; sessionStorage.setItem(k, '1'); } catch (_) { if (celMem === k) return false; }
    celMem = k;
    if (!App.celebrate) return false;
    App.celebrate({ kind: 'quest', title: 'ภารกิจวันนี้ครบแล้ว', exp: exp > 0 ? exp : undefined });
    return true;
  }
  function watchDay(D) {
    if (!D) return;
    const g = todayGoals(D);
    if (lastGoal && lastGoal.day === D.day && g.total > 0 && lastGoal.done < lastGoal.total && g.done >= g.total) {
      const e = lastGain && Date.now() - lastGain.at < 8000 ? lastGain.exp : 0;
      dayCleared(e);
    }
    lastGoal = { done: g.done, total: g.total, day: D.day };
  }
  // habit tiles: remember which were already done so only a fresh completion plays the stamp
  let seenDone = null;

  loaders.planner = async function () {
    if (S.qsub !== 'plan') return;
    const [d, m, h] = await Promise.all([sb.rpc('my_planner_day'), sb.rpc('my_planner_month'), sb.rpc('my_habits')]);
    if (d.error) throw d.error;
    S.day = d.data; S.month = m.data; S.habits = h.data;
  };
  App.loadPlanner = () => refresh(['planner']);

  const check = (done) => `<span class="check${done ? ' done' : ''}" aria-hidden="true">${done ? '✓' : ''}</span>`;
  const bar = (p, t, color) => `<div class="bar" style="flex:1"><div style="width:${t ? Math.min(100, Math.round(p / t * 100)) : 0}%;background:${color || 'var(--teal-600)'}"></div></div>`;

  const partOfDay = () => {
    const hr = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Bangkok' }));
    return hr < 11 ? 'อรุณสวัสดิ์' : hr < 16 ? 'สวัสดีตอนบ่าย' : hr < 19 ? 'สวัสดีตอนเย็น' : 'ราตรีสวัสดิ์';
  };
  const playerName = () => (S.profile && (S.profile.display_name || S.profile.username)) || 'นักผจญภัย';
  // one-tap habits: no photo / GPS / check-in needed
  const easyHabits = (H) => (H ? H.habits.filter((h) => (!h.verify || h.verify === 'none' || h.verify === 'tap') && h.grp !== 'student' && h.grp !== 'worker') : []);
  // today's checklist = the chest requirements (daily missions + daily personal goals)
  function todayGoals(D) {
    const items = D.dailies.map((q) => ({ done: q.claimed || q.progress >= q.target }))
      .concat(D.personal.filter((q) => q.repeat === 'daily').map((q) => ({ done: q.done })));
    return { done: items.filter((x) => x.done).length, total: items.length };
  }
  // first-time player: nothing logged yet → the 3-step guide shows as one collapsed line
  const isNewPlayer = (D, H) => !!H && D.level <= 1 && !(D.exp > 0) && !H.habits.some((h) => h.count > 0);

  // The ONE next best action → { html, habit } (habit id is hidden from the tile grid while it is the CTA)
  function nextAction(D, H, isNew) {
    const cta = (lead, btn, habit) => ({ html: `<div class="hero-cta">${lead ? `<span class="hero-cta-l">${lead}</span>` : ''}${btn}</div>`, habit: habit || null });
    const big = (cls, attrs, text) => `<button class="btn ${cls} big" type="button" ${attrs}>${text}</button>`;
    if (D.chest_ready && !D.chest_claimed) return cta('ทำครบแล้ว!', big('primary chest-ready', 'data-p="chest"', `${ic('chest', 20, '🎁')} เปิดหีบ +${D.chest_exp} EXP`));
    const dq = D.dailies.find((q) => !q.claimed && q.progress >= q.target);
    if (dq) return cta('ภารกิจสำเร็จ: ' + esc(dq.title), big('primary', `data-p="daily" data-id="${esc(dq.id)}"`, `${ic('star', 20, '🏆')} รับรางวัล +${dq.exp} EXP`));
    const mq = S.month && (S.month.templates || []).find((q) => !q.claimed && q.progress >= q.target);
    if (mq) return cta('ประจำเดือน: ' + esc(mq.title), big('primary', `data-p="monthly" data-id="${esc(mq.id)}"`, `${ic('star', 20, '🏅')} รับรางวัล +${mq.exp} EXP`));
    const easy = easyHabits(H).filter((h) => !h.block && h.count < h.max);
    const h = isNew ? easy[0] : easy.slice().sort((a, b) => a.count - b.count)[0];
    if (h) return cta(isNew ? 'เริ่มเลย — แตะครั้งเดียวได้ EXP' : `ทำต่อ · วันนี้ ${h.count}/${h.max} ครั้ง`,
      big('primary', `data-p="habit" data-id="${esc(h.id)}" data-loc="0"`, `<span aria-hidden="true">${esc(h.icon || '⭐')}</span> ${esc(h.title)} · +${h.exp} EXP`), h.id);
    const pq = D.personal.find((q) => !q.done);
    if (pq) return cta(`เป้าหมาย · ${pq.progress}/${pq.target}${pq.unit ? ' ' + esc(pq.unit) : ''}`, big('primary', `data-p="log" data-id="${esc(pq.id)}"`, `${ic('dex', 20, '🎯')} ${esc(pq.title)} · บันทึก +1`));
    if (!H) return { html: '', habit: null };
    return cta('ภารกิจง่าย ๆ วันนี้ครบแล้ว!', `<div class="row hero-2btn"><button class="btn primary big" type="button" data-goq="board">ไปกระดานงาน</button><button class="btn sec big" type="button" data-goq="monster">ล่ามอนสเตอร์</button></div>`);
  }

  // Top of "วันนี้": ONE compact card — greeting + streak, labelled EXP bar, today's count + chest, one primary CTA
  function hero(D, H, next, isNew) {
    const g = todayGoals(D), cur = Math.max(0, D.exp - D.level_start_exp), need = Math.max(1, D.next_level_exp - D.level_start_exp);
    const lvPct = Math.max(0, Math.min(100, Math.round(cur / need * 100))), left = g.total - g.done;
    const ch = `<span class="hero-chest-i" aria-hidden="true">${ic('chest', 20, '🎁')}</span>`;
    const chest = ch + (D.chest_claimed ? 'เปิดหีบวันนี้แล้ว เก่งมาก!' : D.chest_ready ? 'หีบพร้อมเปิด!'
      : left > 0 ? `อีก ${left} อย่าง เปิดหีบ +${D.chest_exp} EXP`
      : D.dailies.some((q) => !q.claimed) ? 'กดรับรางวัลภารกิจ แล้วเปิดหีบ'
      : `ทำภารกิจให้ครบ เปิดหีบ +${D.chest_exp} EXP`);
    const steps = isNew ? `<details class="hero-steps"><summary>มือใหม่? เริ่มผจญภัยใน 3 ขั้น</summary>
        <ol><li><b class="num">1</b> เลือกกิจวัตร</li><li><b class="num">2</b> กดทำ</li><li><b class="num">3</b> รับ EXP</li></ol></details>` : '';
    return `<div class="frame hero hero-c">
      <div class="hero-top"><b class="hero-hi">${partOfDay()} ${esc(playerName())}</b>
        <span class="hero-streak" aria-label="ทำต่อเนื่อง ${D.streak} วัน">${ic('flame', 16, '🔥')} <b class="num">${D.streak}</b> วัน</span></div>
      <div class="hero-xp"><span class="hero-lv num">Lv.${D.level}</span>
        <div class="meter hero-meter" style="--pct:${lvPct}" role="progressbar" aria-label="EXP สู่เลเวล ${D.level + 1}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${lvPct}" aria-valuetext="${num(cur)} จาก ${num(need)} EXP"><i></i></div>
        <span class="hero-xpn num">${num(cur)}/${num(need)}</span></div>
      <span class="hero-chest">ทำแล้ว <b class="num">${g.done}/${g.total}</b> · ${chest}</span>
      ${next.html}${steps}
    </div>`;
  }

  function dailyCard(D) {
    if (!D.dailies.length) return ''; // empty module stays hidden until there is something to do
    return `<div class="card stack"><div class="row between"><h2 class="pl-h" style="font-size:16px">${ic('chest', 20, '🎁')} ภารกิจเปิดหีบ</h2><span class="small muted">รีเซ็ตเที่ยงคืน</span></div>
      ${D.dailies.length ? D.dailies.map((q) => `<div class="tx">${check(q.claimed)}<div style="flex:1;min-width:0"><div>${esc(q.title)}</div><div class="row small muted">${bar(q.progress, q.target)} ${q.progress}/${q.target}</div></div>
        ${q.claimed ? `<span class="small muted">+${q.exp} ✓</span>` : `<button class="btn ${q.progress >= q.target ? 'action' : 'sec'} sm" data-p="daily" data-id="${esc(q.id)}" ${q.progress >= q.target ? '' : 'disabled'}>รับ +${q.exp}</button>`}</div>`).join('')
        : ''}</div>`;
  }

  // shortcuts into the less-used pages (not tabs: each opens a page with a "‹ วันนี้" back button)
  // compact: one row of 48px chips (the sub-line moves into the accessible name)
  const doors = () => `<div class="doors doors-c" role="group" aria-label="หน้าอื่น ๆ">${[['food', 'bowl', '🍜', 'ร้านอาหาร', 'ใช้ Gold ซื้ออาหาร'], ['month', 'cal', '📅', 'เดือนนี้', 'รางวัลสะสมรายเดือน'], ['personal', 'dex', '🎯', 'เป้าหมาย', 'ตั้งเป้าหมายเอง']]
    .map(([k, n, e, t, sub]) => `<button class="door" type="button" data-psub="${k}" aria-label="${t} — ${sub}" title="${sub}"><span aria-hidden="true">${ic(n, 20, e)}</span><b>${t}</b></button>`).join('')}</div>`;

  function personalList(D) {
    return D.personal.length ? D.personal.map((q) => `<div class="tx">${check(q.done)}<div style="flex:1;min-width:0"><div>${esc(q.title)} <span class="small muted">${REPEAT[q.repeat]}</span></div>
        <div class="row small muted">${bar(q.progress, q.target, 'var(--exp)')} ${q.progress}/${q.target}${q.unit ? ' ' + esc(q.unit) : ''}${q.verify_status === 'pending' ? ' · รอผู้ปกครองรับรอง' : q.verify_status === 'verified' ? ' · รับรองแล้ว ×2' : ''}</div></div>
        ${q.done ? `<span class="small muted">+${q.exp} ✓</span>` : `<button class="btn action sm" data-p="log" data-id="${esc(q.id)}" aria-label="บันทึกความคืบหน้า ${esc(q.title)}">+1</button>`}</div>`).join('')
      : `<div class="empty stack" style="gap:8px;align-items:center"><span>ยังไม่มีเป้าหมายของตัวเอง</span><button class="btn sec sm" type="button" data-psub="personal">${ic('dex', 20, '🎯')} ตั้งเป้าหมายแรก</button></div>`;
  }

  // "Today" home: compact hero (with the one CTA) → one-tap tiles → chest missions → doors → ดูทั้งหมด
  function todayView(D) {
    const H = S.habits, isNew = isNewPlayer(D, H), next = nextAction(D, H, isNew);
    const all = H ? `<details class="all" data-keep="all" ${S._todayAll ? 'open' : ''}><summary><span>ดูทั้งหมด</span><small>กิจวัตร ${H.habits.length} อย่าง · เป้าหมาย · กติกา</small></summary>
      <div class="stack" style="margin-top:12px">
        <div class="card wood stack">${App.buffBar ? App.buffBar(H) : ''}
          <span class="small" style="color:var(--on-wood-muted)">EXP กิจวัตรวันนี้ +${H.exp_today}${H.cap > 0 ? ' / ' + H.cap : ''}${H.cap > 0 && H.exp_today >= H.cap ? ' · ครบเพดานแล้ว ทำต่อได้แต่ไม่ได้ EXP เพิ่ม' : ''}</span></div>
        <div class="card stack"><div class="row between"><h2 class="pl-h" style="font-size:16px">${ic('dex', 20, '🎯')} เป้าหมายส่วนตัว</h2><span class="small muted">EXP วันนี้ ${D.personal_exp_today}/${D.personal_cap}</span></div>${personalList(D)}</div>
        ${habitsView(H)}
        <div class="card rules-card stack" style="gap:4px"><b class="pl-h">${ic('scroll', 20, 'ℹ️')} กติกาสั้น ๆ</b>
          <span class="small muted">• ทำภารกิจเปิดหีบครบ + เป้าหมายรายวันครบ → เปิดหีบได้ ต่อเนื่องทุกวันได้โบนัสสูงสุด +50%</span>
          <span class="small muted">• กิจวัตรให้ EXP และ Gold — เอา Gold ไปซื้อของกินที่ร้านอาหาร</span>
          <span class="small muted">• แต่ละกิจวัตรมีจำนวนครั้งต่อวันและช่วงเวลา กันกดรัว</span></div>
      </div></details>` : '';
    return hero(D, H, next, isNew) + quickTiles(H, next.habit) + '<div class="stack">' + dailyCard(D) + doors() + all + '</div>';
  }

  // Big one-tap habit tiles (no photo / GPS / check-in needed) so a new player gets a reward on tap one.
  function quickTiles(H, ctaId) {
    if (!H) return '<div class="tiles" aria-busy="true">' + '<div class="skeleton" style="height:116px"></div>'.repeat(3) + '</div><div style="height:16px"></div>';
    const easy = easyHabits(H);
    const rank = (h) => (!h.block ? 0 : h.count < h.max ? 1 : 2);
    // the habit that is the hero CTA is not drawn again as a tile
    const list = easy.filter((h) => h.id !== ctaId).sort((a, b) => rank(a) - rank(b)).slice(0, 6);
    if (!list.length && ctaId) return '';
    if (!list.length) return '<div class="empty" style="margin-bottom:16px">ยังไม่มีกิจวัตรแบบแตะครั้งเดียว — เปิด “ดูทั้งหมด” ด้านล่างเพื่อเลือกกิจวัตรอื่น</div>';
    const prev = seenDone; seenDone = new Set(easy.filter((h) => h.count >= h.max).map((h) => String(h.id)));
    return `<div class="sec-h" id="tilesHead"><h2>แตะเดียว ได้ EXP</h2></div>
      <div class="tiles">${list.map((h) => {
        const can = !h.block, done = h.count >= h.max, fresh = done && prev && !prev.has(String(h.id));
        const label = `${h.title} ${can ? 'ได้ ' + h.exp + ' EXP' : blockText(h)}`;
        return `<button class="tile${done ? ' done' : can ? '' : ' wait'}" type="button" data-p="habit" data-id="${esc(h.id)}" data-loc="0" ${can ? '' : 'disabled'} aria-label="${esc(label)}">
          <span class="em" aria-hidden="true">${esc(h.icon || '⭐')}</span><span class="nm">${esc(h.title)}</span>
          ${can || done ? `<span class="rw">${done ? 'ครบแล้ว' : '+' + h.exp + ' EXP'}</span>` : `<span class="why">${esc(blockText(h))}</span>`}
          ${done ? `<span class="seal teal tile-stamp${fresh ? ' fresh' : ''}" aria-hidden="true">${ic('check', 20, '✓')}</span>` : ''}</button>`;
      }).join('')}</div><div style="height:16px"></div>`;
  }

  function monthView(M) {
    const full = (S.day && S.day.dailies.length) || 3;
    const first = new Date(M.days[0] ? M.days[0].day : Date.now());
    const lead = (first.getDay() + 6) % 7;
    return `<div class="grid" style="align-items:start">
      <div class="card stack"><div class="row between"><h2 style="font-size:16px">${first.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })}</h2><span class="small muted">ช่องเขียว = ครบ + เปิดหีบ</span></div>
        <div class="cal" style="grid-template-columns:repeat(7,minmax(0,1fr))">${['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map((d) => `<span style="background:none">${d}</span>`).join('')}
          ${'<span style="background:none"></span>'.repeat(lead)}${M.days.map((d) => { const n = new Date(d.day).getDate(); const cls = d.chest || d.claims >= full ? 'full' : d.claims ? 'part' : ''; return `<span class="${cls}${d.day === M.today ? ' today' : ''}" title="${d.claims} ภารกิจ${d.chest ? ' · เปิดหีบ' : ''}">${n}</span>`; }).join('')}</div></div>
      <div class="card stack"><div class="row between"><h2 style="font-size:16px">ภารกิจประจำเดือน</h2><span class="small muted">${M.slots} ช่อง${M.next_slot_level ? ' · ช่องถัดไปที่ Lv.' + M.next_slot_level : ''}</span></div>
        ${M.templates.length ? '' : '<div class="empty">เดือนนี้ยังไม่มีภารกิจประจำเดือน — ทำกิจวัตรทุกวันไว้ก่อน แล้วแวะมาดูใหม่</div>'}${M.templates.map((q) => `<div class="tx">${check(q.claimed)}<div style="flex:1;min-width:0"><div>${esc(q.title)}</div><div class="row small muted">${bar(q.progress, q.target, 'var(--exp)')} ${num(q.progress)}/${num(q.target)}</div></div>
          ${q.claimed ? `<span class="small muted">+${q.exp}</span>` : `<button class="btn ${q.progress >= q.target ? 'action' : 'sec'} sm" data-p="monthly" data-id="${q.id}" ${q.progress >= q.target ? '' : 'disabled'}>รับ +${q.exp}</button>`}</div>`).join('')}</div>
      ${M.track.length ? `<div class="card wood stack"><h2 style="font-size:16px">รางวัลสะสมเดือนนี้</h2><span class="small" style="color:var(--on-wood-muted)">สำเร็จภารกิจประจำเดือนแล้ว ${M.claimed} อย่าง</span>
        ${M.track.map((t) => { const need = t.step; const can = !t.claimed && M.claimed >= need; return `<div class="row between dash" style="border-color:var(--wood-line)"><span>ขั้น ${t.step}: ${esc(t.label)} <span class="small" style="color:var(--on-wood-muted)">(ครบ ${need} อย่าง)</span></span>
          ${t.claimed ? '<span class="small" style="color:var(--crystal)">รับแล้ว</span>' : `<button class="btn primary sm" data-p="track" data-step="${t.step}" ${can ? '' : 'disabled'}>รับ</button>`}</div>`; }).join('')}</div>` : ''}
    </div>`;
  }

  function personalView(D) {
    const slots = D.tier.personal_slots + (D.extra_personal_slots || 0), full = D.personal.length >= slots;
    return `<div class="grid" style="align-items:start">
      <form class="card stack" id="pqForm"><h2 style="font-size:16px">เพิ่มเป้าหมายส่วนตัว</h2>
        <label class="f">เป้าหมาย<input name="t" required minlength="2" maxlength="80" placeholder="เช่น วิ่ง 3 กม., อ่านหนังสือ 20 หน้า"></label>
        <div class="grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
          <label class="f">หมวด<select name="c">${Object.entries(PCAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="f">ทำซ้ำ<select name="r">${Object.entries(REPEAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="f">จำนวนต่อรอบ<input name="n" type="number" min="1" max="1000" value="1" required inputmode="numeric"></label>
          <label class="f">หน่วย (ไม่บังคับ)<input name="u" maxlength="20" placeholder="ครั้ง, หน้า, กม."></label>
          <label class="f">ความยาก<select name="d">${Object.entries(DIFF).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        </div>
        ${S.family && S.famRole === 'child' ? '<label class="row small"><input type="checkbox" name="fv" style="width:20px;height:20px"> ให้ผู้ปกครองรับรอง (ได้ EXP 2 เท่า)</label>' : ''}
        <button class="btn primary" type="submit" ${full ? 'disabled' : ''}>${full ? 'ช่องเต็ม — เลเวลอัปหรือซื้อช่องเพิ่ม' : 'เพิ่มเป้าหมาย'}</button>
        <span class="small muted">ใช้ ${D.personal.length}/${slots} ช่อง · EXP: ง่าย 10 · กลาง 15 · ยาก 30 (×3 รายสัปดาห์, ×8 รายเดือน)</span></form>
      <div class="card stack"><h2 style="font-size:16px">เป้าหมายของฉัน</h2>
        ${D.personal.length ? D.personal.map((q) => `<div class="tx"><div style="flex:1;min-width:0"><div>${esc(q.title)}</div><div class="small muted">${PCAT[q.category]} · ${REPEAT[q.repeat]} · ${q.target}${q.unit ? ' ' + esc(q.unit) : ''} · ${q.exp} EXP${q.family_verify ? ' · ผู้ปกครองรับรอง' : ''}</div></div>
          <button class="btn sec sm" data-p="archive" data-id="${q.id}">เลิก</button></div>`).join('') : '<div class="empty">ยังไม่มีเป้าหมาย — พิมพ์ในช่อง “เป้าหมาย” ด้านบน แล้วกด “เพิ่มเป้าหมาย”</div>'}</div>
    </div>`;
  }


  /* ---------- everyday-life habits (กิจวัตร) ---------- */
  const HGRP = [['body', 'ร่างกาย'], ['food', 'อาหาร'], ['health', 'สุขภาพ'], ['home', 'งานบ้าน'], ['mind', 'ใจและวินัย'], ['walk', 'เดินเพื่อสุขภาพ'], ['student', 'นักเรียน'], ['worker', 'คนทำงาน']];
  const PLACE = { home: 'บ้าน', school: 'โรงเรียน', work: 'ที่ทำงาน' };
  const hm = (iso) => new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
  function blockText(h) {
    switch (h.block) {
      case 'done for today': return h.pending ? 'รอผู้ปกครองรับรอง' : 'ครบวันนี้แล้ว';
      case 'too soon': return 'ทำได้อีกครั้ง ' + hm(h.next_at);
      case 'outside time window': return `ทำได้ช่วง ${h.from}–${h.to}`;
      case 'weekdays only': return 'เฉพาะวันจันทร์–ศุกร์';
      case 'do the earlier step first': return 'ต้องเช็กอินไปเรียน/ทำงานก่อน';
      case 'set your place first': return `ตั้งตำแหน่ง${PLACE[h.place]}ก่อน`;
      case 'choose your role': return 'เลือกก่อนว่าเป็นนักเรียนหรือคนทำงาน';
      default: return h.block || '';
    }
  }
  function habitsView(H) {
    const role = H.life_role;
    const groups = HGRP.filter(([g]) => (g !== 'student' && g !== 'worker') || g === role);
    const needPlace = role === 'student' ? ['school', 'home'] : role === 'worker' ? ['work', 'home'] : [];
    const roleLocked = H.role_locked_until && new Date(H.role_locked_until) > Date.now();
    return `<div class="stack" id="habitList">
      ${groups.map(([g, label]) => { const list = H.habits.filter((h) => h.grp === g); if (!list.length) return '';
        return `<div class="card stack" style="gap:2px"><h2 style="font-size:16px">${label}</h2>${list.map((h) => {
          const can = !h.block, proof = h.verify === 'photo' || (h.verify === 'parent' && !H.has_parent), isGps = h.verify === 'gps';
          return `<div class="tx">
            <span aria-hidden="true" style="font-size:24px;width:36px;text-align:center;flex:none">${h.icon}</span>
            <div style="flex:1;min-width:0"><div>${esc(h.title)} <span class="gold" style="font-size:13px">+${h.exp}</span></div>
              <div class="small muted">${h.count}/${h.max} วันนี้${h.verify === 'location' ? ' · เช็กอินที่ ' + (PLACE[h.place] || 'จุดที่ตั้งไว้') : ''}${isGps ? ' · วัดระยะด้วย GPS' : ''}${proof ? ' · แนบรูป' : ''}${h.verify === 'parent' && H.has_parent ? ' · ผู้ปกครองรับรอง' : ''}${can ? '' : ' · <span style="color:var(--danger-ink)">' + esc(blockText(h)) + '</span>'}</div>
              ${h.hint ? `<div class="small muted">${esc(h.hint)}</div>` : ''}</div>
            ${isGps ? `<button class="btn ${can ? 'action' : 'sec'} sm" data-p="walkstart" data-id="${h.id}" ${can ? '' : 'disabled'}${h.count >= h.max ? ' aria-label="ทำครบแล้ววันนี้"' : ''}>${h.count >= h.max ? '✓' : ic('agi', 18, '🚶') + ' เริ่มเดิน'}</button>`
              : proof && can ? `<label class="btn action sm" style="cursor:pointer">${ic('camera', 18, '📷')} ทำแล้ว<input type="file" accept="image/*" capture="environment" data-hphoto="${h.id}" hidden></label>`
              : `<button class="btn ${can ? 'action' : 'sec'} sm" data-p="habit" data-id="${h.id}" data-loc="${h.verify === 'location' ? 1 : 0}" ${can ? '' : 'disabled'}${h.count >= h.max ? ' aria-label="ทำครบแล้ววันนี้"' : ''}>${h.count >= h.max ? '✓' : 'ทำแล้ว'}</button>`}
          </div>`; }).join('')}</div>`; }).join('')}
      ${needPlace.length ? `<div class="card stack"><b>ตำแหน่งสำหรับเช็กอิน</b>
        <span class="small muted">ตั้งตอนอยู่ที่นั่นจริง · ตั้งแล้วเปลี่ยนได้อีกครั้งหลัง 30 วัน · เห็นเฉพาะคุณ</span>
        <div class="row">${needPlace.map((k) => { const p = H.places[k]; const locked = p && new Date(p.locked_until) > Date.now();
          return `<button class="btn ${p ? 'sec' : 'action'} sm" data-hplace="${k}" ${locked ? 'disabled' : ''}>${p ? '✓ ' : ''}${PLACE[k]}${locked ? ' · ล็อกถึง ' + new Date(p.locked_until).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : p ? ' · ตั้งใหม่' : ' · ตั้งที่นี่'}</button>`; }).join('')}</div></div>` : ''}
      ${`<div class="card stack"><b>${role ? 'ฉันเป็น' : 'เปิดกิจวัตรเพิ่ม: ฉันเป็น…'}</b>
        <div class="row">${[['student', ic('study', 20, '🎒') + ' นักเรียน'], ['worker', ic('work', 20, '💼') + ' คนทำงาน']].map(([k, v]) => `<button class="btn ${role === k ? 'primary' : 'sec'}" style="flex:1" data-hrole="${k}" ${role === k || (roleLocked && role) ? 'disabled' : ''} aria-pressed="${role === k}">${v}</button>`).join('')}</div>
        <span class="small muted">${role ? (roleLocked ? 'เปลี่ยนได้อีกครั้ง ' + new Date(H.role_locked_until).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : 'เปลี่ยนได้ เปลี่ยนแล้วล็อก 30 วัน') : 'เลือกเพื่อเปิดกิจวัตรของนักเรียนหรือคนทำงาน · เปลี่ยนแล้วล็อก 30 วัน'}</span></div>`}
    </div>`;
  }
  const habitMsg = (x) => (x.status !== 'pending' && x.exp && (gain(x.exp), App.pop) && App.pop('+' + x.exp + ' EXP' + (x.gold ? '  +' + x.gold + ' G' : '')), x.status === 'pending' ? 'บันทึกแล้ว รอผู้ปกครองรับรอง' : x.exp ? `+${x.exp} EXP${x.gold ? ' · +' + x.gold + ' G' : ''}${x.capped ? ' (ถึงเพดานวันนี้)' : ''}` : 'บันทึกแล้ว (ครบเพดาน EXP วันนี้)');

  /* ---------- GPS walking quests ---------- */
  function openWalkTracker(h) {
    const target = h.target_m;
    let watchId = null, total = 0, last = null, startedAt = 0, track = [];
    openSheet(h.title, `<div class="stack">
        <p class="small muted" style="margin:0">กดเริ่มเดิน แล้วเปิดแอปทิ้งไว้ระหว่างเดิน — แอปจะวัดระยะทางจากตำแหน่ง GPS ให้อัตโนมัติ</p>
        <div class="card wood stack" style="align-items:center;text-align:center">
          <span class="small" style="color:var(--on-wood-muted)">ระยะทางที่เดินได้</span>
          <span id="walkDist" class="num" style="font-size:36px;font-weight:600;color:var(--gold-500)">0 ม.</span>
          <div class="bar dark" style="width:100%"><div id="walkBar" style="width:0%;background:var(--exp)"></div></div>
          <span class="small" style="color:var(--on-wood-muted)">เป้าหมาย ${target} ม.</span>
        </div>
        <p id="walkStatus" class="small muted" style="margin:0">กดเริ่มแล้วเดินได้เลย</p>
        <div class="row"><button class="btn primary" id="walkStart" type="button" style="flex:1">เริ่มเดิน</button>
          <button class="btn action" id="walkFinish" type="button" style="flex:1" disabled>ส่งผล</button></div>
      </div>`, () => { if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId); });
    const distEl = $('walkDist'), barEl = $('walkBar'), statusEl = $('walkStatus'), startBtn = $('walkStart'), finishBtn = $('walkFinish');
    function update() {
      distEl.textContent = Math.round(total) + ' ม.';
      barEl.style.width = Math.min(100, Math.round(total / target * 100)) + '%';
      if (total >= target) { finishBtn.disabled = false; statusEl.textContent = 'ครบระยะแล้ว! กดส่งผลได้เลย'; }
    }
    startBtn.onclick = () => {
      if (!navigator.geolocation) { toast('อุปกรณ์นี้ไม่รองรับ GPS', true); return; }
      startBtn.disabled = true; statusEl.textContent = 'กำลังจับตำแหน่ง…';
      // 1) fix our position and let the server start the clock; 2) record a track the server re-measures
      navigator.geolocation.getCurrentPosition(async (p0) => {
        const ok = await rpc('start_walk', { p_habit: h.id, p_lat: p0.coords.latitude, p_lng: p0.coords.longitude, p_acc: p0.coords.accuracy });
        if (!ok) { startBtn.disabled = false; statusEl.textContent = 'เริ่มเดินไม่สำเร็จ ลองใหม่'; return; }
        startedAt = Date.now(); total = 0; track = []; last = { lat: p0.coords.latitude, lng: p0.coords.longitude, t: 0 }; update();
        watchId = navigator.geolocation.watchPosition((pos) => {
          const p = { lat: pos.coords.latitude, lng: pos.coords.longitude }, acc = pos.coords.accuracy, t = (Date.now() - startedAt) / 1000;
          statusEl.textContent = 'กำลังเดิน…';
          if (acc > 50 || t - last.t < 5 || track.length >= 2900) return;   // keep the track sparse + decent; the server measures what we send
          const d = distanceKm(last, p) * 1000;
          if (d / (t - last.t) > 6) return;                                 // implausible single jump — drop it
          if (d >= 2) total += d;                                           // under 2 m is GPS jitter (same rule as the server)
          track.push([+p.lat.toFixed(6), +p.lng.toFixed(6), Math.round(t), Math.round(acc)]); last = { lat: p.lat, lng: p.lng, t }; update();
        }, () => { statusEl.textContent = 'หาตำแหน่งไม่ได้ — เปิดสิทธิ์ตำแหน่งแล้วลองใหม่'; startBtn.disabled = false; },
          { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
      }, () => { statusEl.textContent = 'หาตำแหน่งไม่ได้ — เปิดสิทธิ์ตำแหน่งแล้วลองใหม่'; startBtn.disabled = false; },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    };
    finishBtn.onclick = async () => {
      finishBtn.disabled = true;
      const duration = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
      const ok = await rpc('log_walk', { p_habit: h.id, p_distance_m: Math.round(total), p_duration_s: duration, p_track: track }, habitMsg);
      if (ok) closeSheet(); else finishBtn.disabled = false;
    };
  }

  // Unsaved text in the goal form survives App.render() (it redraws every minute and after every server call).
  const FORM_FIELDS = ['t', 'c', 'r', 'n', 'u', 'd', 'fv'];
  function saveDraft() {
    const f = $('pqForm'); if (!f) return;
    const d = {}; FORM_FIELDS.forEach((k) => { const e = f.elements[k]; if (e) d[k] = e.type === 'checkbox' ? e.checked : e.value; });
    const a = document.activeElement;
    S._pqDraft = d;
    S._pqFocus = a && f.contains(a) && a.name ? { name: a.name, s: a.selectionStart, e: a.selectionEnd } : null;
  }
  function restoreDraft() {
    const f = $('pqForm'), d = S._pqDraft; if (!f || !d) return;
    FORM_FIELDS.forEach((k) => { const e = f.elements[k]; if (e && d[k] != null) { if (e.type === 'checkbox') e.checked = d[k]; else e.value = d[k]; } });
    const fo = S._pqFocus, e = fo && f.elements[fo.name];
    if (e) { try { e.focus({ preventScroll: true }); if (fo.s != null && e.setSelectionRange) e.setSelectionRange(fo.s, fo.e); } catch (_) { /* number inputs have no selection */ } }
  }
  const popExp = (n) => { gain(n); return App.pop && App.pop('+' + n + ' EXP'); };
  const SUB_TITLE = { food: ['bowl', '🍜', 'ร้านอาหาร'], month: ['cal', '📅', 'เดือนนี้'], personal: ['dex', '🎯', 'เป้าหมายส่วนตัว'] };
  const subTitle = (k) => { const t = SUB_TITLE[k]; return t ? `<span class="pl-sub-i" aria-hidden="true">${ic(t[0], 32, t[1])}</span>${t[2]}` : ''; };

  function renderPlan() {
    const el = $('qsub-plan');
    if (S.qsub !== 'plan') return;
    if (S.psub === 'habit') S.psub = 'day';
    const sub = S.psub !== 'day';
    // only one row of sub-tabs at a time: inside a sub page the quest switcher hides and a back bar shows instead
    $('view-board').classList.toggle('in-sub', sub);
    if (!S.day) { el.innerHTML = '<div class="stack" aria-busy="true" style="margin-top:14px"><div class="skeleton"></div><div class="skeleton"></div></div>'; return; }
    if ($('pqForm') && S.psub === 'personal') saveDraft();
    watchDay(S.day);
    const body = !sub ? todayView(S.day)
      : S.psub === 'food' ? (S.foods ? App.foodView() : '<div class="stack" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>')
      : S.psub === 'month' ? (S.month ? monthView(S.month) : '<div class="stack" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>')
      : personalView(S.day);
    el.innerHTML = (sub ? `<div class="backbar"><button class="btn sec sm" type="button" data-psub="day" aria-label="กลับไปหน้าวันนี้">‹ วันนี้</button><h1>${subTitle(S.psub)}</h1></div>` : '<div style="height:14px"></div>') + body;
    restoreDraft();
  }
  renderers.push(renderPlan);
  App.renderPlan = renderPlan;

  $('qsub-plan').addEventListener('input', (ev) => { if (ev.target.closest('#pqForm')) saveDraft(); });
  // remember the "ดูทั้งหมด" expander across re-renders (toggle doesn't bubble → capture)
  $('qsub-plan').addEventListener('toggle', (ev) => { if (ev.target.dataset && ev.target.dataset.keep === 'all') S._todayAll = ev.target.open; }, true);

  $('qsub-plan').addEventListener('click', async (ev) => {
    const s = ev.target.closest('[data-psub]');
    if (s) { S.psub = s.dataset.psub; renderPlan(); window.scrollTo({ top: 0 }); if (S.psub === 'food') refresh(['food']); if (S.psub === 'month' && !S.month) refresh(['planner']); return; }
    const gq = ev.target.closest('[data-goq]'); if (gq) { App.setQsub(gq.dataset.goq); return; }
    const rl = ev.target.closest('[data-hrole]');
    if (rl) {
      const name = rl.dataset.hrole === 'student' ? 'นักเรียน' : 'คนทำงาน';
      if (!await App.ask({ title: `ตั้งเป็น${name}?`, body: 'จะเปิดกิจวัตรของ' + name + 'ให้ · เปลี่ยนได้อีกครั้งหลัง 30 วัน', ok: `ฉันเป็น${name}` })) return;
      rl.disabled = true;
      await rpc('set_life_role', { p_role: rl.dataset.hrole }, `ตั้งเป็น${name}แล้ว`); return;
    }
    const pl = ev.target.closest('[data-hplace]');
    if (pl) {
      const k = pl.dataset.hplace, name = { home: 'บ้าน', school: 'โรงเรียน', work: 'ที่ทำงาน' }[k];
      if (!await App.ask({ title: `ตั้งตรงนี้เป็น${name}?`, body: 'ใช้ตำแหน่งตอนนี้ของคุณ (เห็นเฉพาะคุณ) · เปลี่ยนได้อีกครั้งหลัง 30 วัน', ok: 'ตั้งตำแหน่ง' })) return;
      pl.disabled = true;
      try { const p = await geolocate(); await rpc('set_place', { p_kind: k, p_lat: p.lat, p_lng: p.lng }, `บันทึกตำแหน่ง${name}แล้ว`); }
      catch (e) { toast(App.errText(e), true); pl.disabled = false; }
      return;
    }
    const b = ev.target.closest('button[data-p]'); if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.p === 'walkstart') { const h = (S.habits.habits || []).find((x) => x.id === id); if (h) openWalkTracker(h); return; }
    if (b.dataset.p === 'archive') {
      const q = S.day && S.day.personal.find((x) => String(x.id) === String(id));
      if (!await App.ask({ title: 'เลิกเป้าหมายนี้?', body: (q ? '“' + q.title + '”\n' : '') + 'ช่องจะว่างให้ตั้งเป้าหมายใหม่', ok: 'เลิกเป้าหมาย', danger: true })) return;
    }
    // the same action can be on screen twice (ทำต่อ card + tile): lock every copy while it runs
    const twins = [...$('qsub-plan').querySelectorAll('button[data-p]')].filter((x) => x !== b && x.dataset.p === b.dataset.p && (x.dataset.id || '') === (id || '') && !x.disabled);
    twins.forEach((x) => { x.disabled = true; });
    b.disabled = true;
    try {
    switch (b.dataset.p) {
      // opening the chest = the day is done: the full banner once per day, otherwise the small pop
      case 'chest': await rpc('claim_daily_chest', {}, (x) => (x && x.exp ? (dayCleared(x.exp) || popExp(x.exp), `เปิดหีบ +${x.exp} EXP · ต่อเนื่อง ${x.streak} วัน`) : (dayCleared(0), 'เปิดหีบแล้ว!'))); break;
      case 'daily': await rpc('claim_daily', { p_template: id }, (x) => (typeof x === 'number' ? (popExp(x), `+${x} EXP`) : 'รับรางวัลแล้ว')); break;
      case 'monthly': await rpc('claim_monthly', { p_template: id }, (x) => (typeof x === 'number' ? (popExp(x), `+${x} EXP`) : 'รับรางวัลแล้ว')); break;
      case 'track': await rpc('claim_monthly_track', { p_step: Number(b.dataset.step) }, (x) => 'ได้รับ ' + (x || 'รางวัล')); break;
      case 'log': await rpc('log_personal', { p_pq: id, p_amount: 1 }, (x) => x && x.done ? (x.verify_status === 'pending' ? 'สำเร็จ! รอผู้ปกครองรับรอง' : `สำเร็จ! +${x.exp} EXP`) : 'บันทึกแล้ว'); break;
      case 'habit': {
        let p = { lat: null, lng: null };
        if (b.dataset.loc === '1') { try { toast('กำลังหาตำแหน่ง…', 'info'); p = await geolocate(); } catch (e) { toast(e.message, true); b.disabled = false; break; } }
        await rpc('log_habit', { p_habit: id, p_lat: p.lat, p_lng: p.lng, p_photo: null }, habitMsg); break;
      }
      case 'archive': await rpc('archive_personal_quest', { p_id: id }, 'เลิกแล้ว'); break;
    }
    } finally { twins.forEach((x) => { if (x.isConnected) x.disabled = false; }); }
  });
  $('qsub-plan').addEventListener('change', async (ev) => {
    const inp = ev.target.closest('[data-hphoto]'); if (!inp || !inp.files[0]) return;
    try { toast('กำลังอัปโหลดรูป…', 'info'); const path = await upload('private-docs', S.user.id, inp.files[0], 'habit-' + inp.dataset.hphoto);
      await rpc('log_habit', { p_habit: inp.dataset.hphoto, p_lat: null, p_lng: null, p_photo: path }, habitMsg); }
    catch (e) { toast(App.errText(e), true); }
  });
  $('qsub-plan').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target; if (f.id !== 'pqForm') return;
    const ok = await rpc('create_personal_quest', { p_title: f.elements.t.value.trim(), p_category: f.elements.c.value, p_repeat: f.elements.r.value, p_target: Number(f.elements.n.value),
      p_unit: f.elements.u.value.trim() || null, p_difficulty: Number(f.elements.d.value), p_family_verify: !!(f.elements.fv && f.elements.fv.checked) }, 'เพิ่มเป้าหมายแล้ว 🎯');
    if (ok) { S._pqDraft = null; S._pqFocus = null; S.psub = 'day'; renderPlan(); }
  });
})();
