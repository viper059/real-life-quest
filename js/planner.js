/* Real-life Quest — planner: daily quests + streak chest, monthly quests + reward track, personal goals (family-verified for 2× EXP). */
(() => {
  const { sb, S, $, esc, num, toast, rpc, refresh, loaders, renderers, geolocate, upload, openSheet, closeSheet, distanceKm } = App;
  const PCAT = { health: 'สุขภาพ', study: 'เรียนรู้', money: 'การเงิน', home: 'บ้าน', discipline: 'วินัย', other: 'อื่น ๆ' };
  const REPEAT = { daily: 'ทุกวัน', weekly: 'ทุกสัปดาห์', monthly: 'ทุกเดือน' };
  const DIFF = { 1: 'ง่าย', 2: 'กลาง', 3: 'ยาก' };

  loaders.planner = async function () {
    if (S.qsub !== 'plan') return;
    const [d, m, h] = await Promise.all([sb.rpc('my_planner_day'), sb.rpc('my_planner_month'), sb.rpc('my_habits')]);
    if (d.error) throw d.error;
    S.day = d.data; S.month = m.data; S.habits = h.data;
  };
  App.loadPlanner = () => refresh(['planner']);

  const check = (done, label) => `<span class="check${done ? ' done' : ''}" aria-hidden="true">${done ? '✓' : ''}</span>`;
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
  function ring(done, total) {
    const r = 26, c = 2 * Math.PI * r, p = total ? done / total : 0;
    return `<div class="ring" role="img" aria-label="ทำแล้ว ${done} จาก ${total}">
      <svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" class="ring-bg"/><circle cx="32" cy="32" r="${r}" class="ring-fg${p >= 1 ? ' full' : ''}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p)).toFixed(1)}"/></svg>
      <span class="ring-n">${done}<small>/${total}</small></span></div>`;
  }

  // Top of "วันนี้": greeting + progress ring + level bar + chest state
  function hero(D) {
    const g = todayGoals(D), lvPct = Math.round((D.exp - D.level_start_exp) / Math.max(1, D.next_level_exp - D.level_start_exp) * 100);
    const left = g.total - g.done;
    const chest = D.chest_claimed ? '🎁 เปิดหีบวันนี้แล้ว — เก่งมาก!' : D.chest_ready ? '🎁 หีบพร้อมเปิดแล้ว!'
      : left > 0 ? `🎁 อีก ${left} อย่าง เปิดหีบ +${D.chest_exp} EXP`
      : D.dailies.some((q) => !q.claimed) ? `🎁 กดรับรางวัลภารกิจก่อน แล้วเปิดหีบ +${D.chest_exp} EXP`
      : `🎁 ทำภารกิจให้ครบ เปิดหีบ +${D.chest_exp} EXP`;
    return `<div class="card wood hero">
      ${ring(g.done, g.total)}
      <div class="hero-txt"><b class="hero-hi">${partOfDay()} ${esc(playerName())}</b>
        <span class="small">ทำแล้ว <b>${g.done}/${g.total}</b> · ต่อเนื่อง <b class="streak">${D.streak}</b> วัน 🔥</span>
        <div class="row between small hero-lv"><span>Lv.${D.level} → ${D.level + 1}</span><span>${num(D.exp - D.level_start_exp)}/${num(D.next_level_exp - D.level_start_exp)} EXP</span></div>
        <div class="bar dark" role="progressbar" aria-label="EXP สู่เลเวลถัดไป" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${lvPct}"><div style="width:${lvPct}%;background:var(--exp)"></div></div>
        <span class="small hero-chest">${chest}</span></div>
    </div>`;
  }

  // First-time players: friendly 3-step checklist with the first habit as the button
  function firstSteps(D, H) {
    if (!H || D.level > 1 || D.exp > 0 || H.habits.some((h) => h.count > 0)) return '';
    const h = easyHabits(H).find((x) => !x.block);
    return `<div class="card hello first">
      <b class="first-h">เริ่มผจญภัยใน 3 ขั้น 🌟</b>
      <ol class="steps"><li class="now"><span>1</span>เลือกกิจวัตร</li><li><span>2</span>กดทำ</li><li><span>3</span>รับ EXP</li></ol>
      ${h ? `<button class="btn primary big" type="button" data-p="habit" data-id="${esc(h.id)}" data-loc="0">${esc(h.icon || '⭐')} ${esc(h.title)} · +${h.exp} EXP</button>
        <span class="small muted center">หรือเลือกกิจวัตรอื่นจากปุ่มด้านล่าง</span>` : '<span class="small muted">เลือกกิจวัตรจากปุ่มด้านล่างได้เลย</span>'}
    </div>`;
  }

  // ONE highlighted "ทำต่อ" (next best action)
  function nextAction(D, H) {
    const card = (icon, title, sub, btn) => `<div class="card next"><span class="next-tag">ทำต่อ</span>
      <div class="next-row"><span class="next-ic" aria-hidden="true">${icon}</span><div class="next-txt"><b>${title}</b><span class="small muted">${sub}</span></div></div>${btn}</div>`;
    if (D.chest_ready && !D.chest_claimed) return card('🎁', 'เปิดหีบสมบัติวันนี้', `ทำครบแล้ว! รับ +${D.chest_exp} EXP`, `<button class="btn primary big chest-ready" type="button" data-p="chest">เปิดหีบ +${D.chest_exp} EXP</button>`);
    const dq = D.dailies.find((q) => !q.claimed && q.progress >= q.target);
    if (dq) return card('🏆', 'รับรางวัลภารกิจ', esc(dq.title), `<button class="btn primary big" type="button" data-p="daily" data-id="${esc(dq.id)}">รับ +${dq.exp} EXP</button>`);
    const mq = S.month && (S.month.templates || []).find((q) => !q.claimed && q.progress >= q.target);
    if (mq) return card('🏅', 'รับรางวัลประจำเดือน', esc(mq.title), `<button class="btn primary big" type="button" data-p="monthly" data-id="${esc(mq.id)}">รับ +${mq.exp} EXP</button>`);
    const list = easyHabits(H).filter((h) => !h.block && h.count < h.max).sort((a, b) => a.count - b.count);
    if (list[0]) { const h = list[0]; return card(esc(h.icon || '⭐'), esc(h.title), `วันนี้ ${h.count}/${h.max} ครั้ง · แตะเดียวจบ`, `<button class="btn action big" type="button" data-p="habit" data-id="${esc(h.id)}" data-loc="0">ทำเลย +${h.exp} EXP</button>`); }
    const pq = D.personal.find((q) => !q.done);
    if (pq) return card('🎯', esc(pq.title), `ความคืบหน้า ${pq.progress}/${pq.target}${pq.unit ? ' ' + esc(pq.unit) : ''}`, `<button class="btn action big" type="button" data-p="log" data-id="${esc(pq.id)}">บันทึก +1</button>`);
    if (!H) return '';
    return card('🗺️', 'ภารกิจง่าย ๆ วันนี้ครบแล้ว!', 'ไปหางานจริงบนกระดาน หรือออกล่ามอนสเตอร์ต่อ', `<div class="row"><button class="btn action big" type="button" data-goq="board" style="flex:1">ไปกระดานงาน</button><button class="btn sec big" type="button" data-goq="monster" style="flex:1">ล่ามอนสเตอร์</button></div>`);
  }

  function dailyCard(D) {
    return `<div class="card stack"><div class="row between"><h2 style="font-size:16px">🎁 ภารกิจเปิดหีบ</h2><span class="small muted">รีเซ็ตเที่ยงคืน</span></div>
      ${D.dailies.length ? D.dailies.map((q) => `<div class="tx">${check(q.claimed)}<div style="flex:1;min-width:0"><div>${esc(q.title)}</div><div class="row small muted">${bar(q.progress, q.target)} ${q.progress}/${q.target}</div></div>
        ${q.claimed ? `<span class="small muted">+${q.exp} ✓</span>` : `<button class="btn ${q.progress >= q.target ? 'action' : 'sec'} sm" data-p="daily" data-id="${esc(q.id)}" ${q.progress >= q.target ? '' : 'disabled'}>รับ +${q.exp}</button>`}</div>`).join('')
        : '<div class="empty">ยังไม่มีภารกิจรายวัน — ทำกิจวัตรด้านบนไปก่อนได้เลย</div>'}</div>`;
  }

  // shortcuts into the less-used pages (not tabs: each opens a page with a "‹ วันนี้" back button)
  const doors = () => `<div class="doors">${[['food', '🍜', 'ร้านอาหาร', 'ใช้ Gold'], ['month', '📅', 'เดือนนี้', 'รางวัลสะสม'], ['personal', '🎯', 'เป้าหมาย', 'ตั้งเอง']]
    .map(([k, e, t, sub]) => `<button class="door" type="button" data-psub="${k}"><span aria-hidden="true">${e}</span><b>${t}</b><small>${sub}</small></button>`).join('')}</div>`;

  function personalList(D) {
    return D.personal.length ? D.personal.map((q) => `<div class="tx">${check(q.done)}<div style="flex:1;min-width:0"><div>${esc(q.title)} <span class="small muted">${REPEAT[q.repeat]}</span></div>
        <div class="row small muted">${bar(q.progress, q.target, 'var(--exp)')} ${q.progress}/${q.target}${q.unit ? ' ' + esc(q.unit) : ''}${q.verify_status === 'pending' ? ' · รอผู้ปกครองรับรอง' : q.verify_status === 'verified' ? ' · รับรองแล้ว ×2' : ''}</div></div>
        ${q.done ? `<span class="small muted">+${q.exp} ✓</span>` : `<button class="btn action sm" data-p="log" data-id="${esc(q.id)}" aria-label="บันทึกความคืบหน้า ${esc(q.title)}">+1</button>`}</div>`).join('')
      : `<div class="empty stack" style="gap:8px;align-items:center"><span>ยังไม่มีเป้าหมายของตัวเอง</span><button class="btn sec sm" type="button" data-psub="personal">🎯 ตั้งเป้าหมายแรก</button></div>`;
  }

  // "Today" home: hero → (first steps | ทำต่อ) → one-tap tiles → chest missions → doors → ดูทั้งหมด
  function todayView(D) {
    const H = S.habits, first = firstSteps(D, H);
    const all = H ? `<details class="all" data-keep="all" ${S._todayAll ? 'open' : ''}><summary><span>ดูทั้งหมด</span><small>กิจวัตร ${H.habits.length} อย่าง · เป้าหมาย · กติกา</small></summary>
      <div class="stack" style="margin-top:12px">
        <div class="card wood stack">${App.buffBar ? App.buffBar(H) : ''}
          <span class="small" style="color:var(--on-wood-muted)">EXP กิจวัตรวันนี้ +${H.exp_today}${H.cap > 0 ? ' / ' + H.cap : ''}${H.cap > 0 && H.exp_today >= H.cap ? ' · ครบเพดานแล้ว ทำต่อได้แต่ไม่ได้ EXP เพิ่ม' : ''}</span></div>
        <div class="card stack"><div class="row between"><h2 style="font-size:16px">🎯 เป้าหมายส่วนตัว</h2><span class="small muted">EXP วันนี้ ${D.personal_exp_today}/${D.personal_cap}</span></div>${personalList(D)}</div>
        ${habitsView(H)}
        <div class="card rules-card stack" style="gap:4px"><b>ℹ️ กติกาสั้น ๆ</b>
          <span class="small muted">• ทำภารกิจเปิดหีบครบ + เป้าหมายรายวันครบ → เปิดหีบได้ ต่อเนื่องทุกวันได้โบนัสสูงสุด +50%</span>
          <span class="small muted">• กิจวัตรให้ EXP และ Gold — เอา Gold ไปซื้อของกินที่ 🍜 ร้านอาหาร</span>
          <span class="small muted">• แต่ละกิจวัตรมีจำนวนครั้งต่อวันและช่วงเวลา กันกดรัว</span></div>
      </div></details>` : '';
    return hero(D) + (first || nextAction(D, H)) + quickTiles(H) + '<div class="stack">' + dailyCard(D) + doors() + all + '</div>';
  }

  // Big one-tap habit tiles (no photo / GPS / check-in needed) so a new player gets a reward on tap one.
  function quickTiles(H) {
    if (!H) return '<div class="tiles" aria-busy="true">' + '<div class="skeleton" style="height:116px"></div>'.repeat(3) + '</div><div style="height:16px"></div>';
    const easy = easyHabits(H);
    const rank = (h) => (!h.block ? 0 : h.count < h.max ? 1 : 2);
    const list = easy.slice().sort((a, b) => rank(a) - rank(b)).slice(0, 6);
    if (!list.length) return '<div class="empty" style="margin-bottom:16px">ยังไม่มีกิจวัตรแบบแตะครั้งเดียว — เปิด “ดูทั้งหมด” ด้านล่างเพื่อเลือกกิจวัตรอื่น</div>';
    const doneN = easy.filter((h) => h.count >= h.max).length;
    return `<div class="sec-h" id="tilesHead"><h2>แตะเดียว ได้ EXP</h2><span class="small muted">ครบแล้ว ${doneN}/${easy.length}</span></div>
      <div class="tiles">${list.map((h) => {
        const can = !h.block, done = h.count >= h.max;
        const label = `${h.title} ${can ? 'ได้ ' + h.exp + ' EXP' : blockText(h)}`;
        return `<button class="tile${done ? ' done' : can ? '' : ' wait'}" type="button" data-p="habit" data-id="${esc(h.id)}" data-loc="0" ${can ? '' : 'disabled'} aria-label="${esc(label)}">
          <span class="em" aria-hidden="true">${esc(h.icon || '⭐')}</span><span class="nm">${esc(h.title)}</span>
          ${can || done ? `<span class="rw">${done ? 'ครบแล้ว' : '+' + h.exp + ' EXP'}</span>` : `<span class="why">${esc(blockText(h))}</span>`}</button>`;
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
      <div class="card wood stack"><h2 style="font-size:16px">รางวัลสะสมเดือนนี้</h2><span class="small" style="color:var(--on-wood-muted)">สำเร็จภารกิจประจำเดือนแล้ว ${M.claimed} อย่าง</span>
        ${M.track.map((t) => { const need = t.step; const can = !t.claimed && M.claimed >= need; return `<div class="row between dash" style="border-color:var(--wood-line)"><span>ขั้น ${t.step}: ${esc(t.label)} <span class="small" style="color:var(--on-wood-muted)">(ครบ ${need} อย่าง)</span></span>
          ${t.claimed ? '<span class="small" style="color:var(--crystal)">รับแล้ว</span>' : `<button class="btn primary sm" data-p="track" data-step="${t.step}" ${can ? '' : 'disabled'}>รับ</button>`}</div>`; }).join('')}</div>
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
            ${isGps ? `<button class="btn ${can ? 'action' : 'sec'} sm" data-p="walkstart" data-id="${h.id}" ${can ? '' : 'disabled'}${h.count >= h.max ? ' aria-label="ทำครบแล้ววันนี้"' : ''}>${h.count >= h.max ? '✓' : '🚶 เริ่มเดิน'}</button>`
              : proof && can ? `<label class="btn action sm" style="cursor:pointer">📷 ทำแล้ว<input type="file" accept="image/*" capture="environment" data-hphoto="${h.id}" hidden></label>`
              : `<button class="btn ${can ? 'action' : 'sec'} sm" data-p="habit" data-id="${h.id}" data-loc="${h.verify === 'location' ? 1 : 0}" ${can ? '' : 'disabled'}${h.count >= h.max ? ' aria-label="ทำครบแล้ววันนี้"' : ''}>${h.count >= h.max ? '✓' : 'ทำแล้ว'}</button>`}
          </div>`; }).join('')}</div>`; }).join('')}
      ${needPlace.length ? `<div class="card stack"><b>ตำแหน่งสำหรับเช็กอิน</b>
        <span class="small muted">ตั้งตอนอยู่ที่นั่นจริง · ตั้งแล้วเปลี่ยนได้อีกครั้งหลัง 30 วัน · เห็นเฉพาะคุณ</span>
        <div class="row">${needPlace.map((k) => { const p = H.places[k]; const locked = p && new Date(p.locked_until) > Date.now();
          return `<button class="btn ${p ? 'sec' : 'action'} sm" data-hplace="${k}" ${locked ? 'disabled' : ''}>${p ? '✓ ' : ''}${PLACE[k]}${locked ? ' · ล็อกถึง ' + new Date(p.locked_until).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : p ? ' · ตั้งใหม่' : ' · ตั้งที่นี่'}</button>`; }).join('')}</div></div>` : ''}
      ${`<div class="card stack"><b>${role ? 'ฉันเป็น' : 'เปิดกิจวัตรเพิ่ม: ฉันเป็น…'}</b>
        <div class="row">${[['student', '🎒 นักเรียน'], ['worker', '💼 คนทำงาน']].map(([k, v]) => `<button class="btn ${role === k ? 'primary' : 'sec'}" style="flex:1" data-hrole="${k}" ${role === k || (roleLocked && role) ? 'disabled' : ''} aria-pressed="${role === k}">${v}</button>`).join('')}</div>
        <span class="small muted">${role ? (roleLocked ? 'เปลี่ยนได้อีกครั้ง ' + new Date(H.role_locked_until).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : 'เปลี่ยนได้ เปลี่ยนแล้วล็อก 30 วัน') : 'เลือกเพื่อเปิดกิจวัตรของนักเรียนหรือคนทำงาน · เปลี่ยนแล้วล็อก 30 วัน'}</span></div>`}
    </div>`;
  }
  const habitMsg = (x) => (x.status !== 'pending' && x.exp && App.pop && App.pop('+' + x.exp + ' EXP' + (x.gold ? '  +' + x.gold + ' G' : '')), x.status === 'pending' ? 'บันทึกแล้ว รอผู้ปกครองรับรอง' : x.exp ? `+${x.exp} EXP${x.gold ? ' · +' + x.gold + ' G' : ''}${x.capped ? ' (ถึงเพดานวันนี้)' : ''}` : 'บันทึกแล้ว (ครบเพดาน EXP วันนี้)');

  /* ---------- GPS walking quests ---------- */
  function openWalkTracker(h) {
    const target = h.target_m;
    let watchId = null, total = 0, last = null, startedAt = 0;
    openSheet('🚶 ' + h.title, `<div class="stack">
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
      startBtn.disabled = true; statusEl.textContent = 'กำลังจับตำแหน่ง…'; startedAt = Date.now(); total = 0; last = null; update();
      watchId = navigator.geolocation.watchPosition((pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (last) { const d = distanceKm(last, p) * 1000; if (d > 1 && d < 50) total += d; } // ignore GPS jitter + implausible single jumps
        last = p; statusEl.textContent = 'กำลังเดิน…'; update();
      }, () => { statusEl.textContent = 'หาตำแหน่งไม่ได้ — เปิดสิทธิ์ตำแหน่งแล้วลองใหม่'; startBtn.disabled = false; },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
    };
    finishBtn.onclick = async () => {
      finishBtn.disabled = true;
      const duration = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
      const ok = await rpc('log_walk', { p_habit: h.id, p_distance_m: Math.round(total), p_duration_s: duration }, habitMsg);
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
  const popExp = (n) => App.pop && App.pop('+' + n + ' EXP');
  const SUB_TITLE = { food: '🍜 ร้านอาหาร', month: '📅 เดือนนี้', personal: '🎯 เป้าหมายส่วนตัว' };

  function renderPlan() {
    const el = $('qsub-plan');
    if (S.qsub !== 'plan') return;
    if (S.psub === 'habit') S.psub = 'day';
    const sub = S.psub !== 'day';
    // only one row of sub-tabs at a time: inside a sub page the quest switcher hides and a back bar shows instead
    $('view-board').classList.toggle('in-sub', sub);
    if (!S.day) { el.innerHTML = '<div class="stack" aria-busy="true" style="margin-top:14px"><div class="skeleton"></div><div class="skeleton"></div></div>'; return; }
    if ($('pqForm') && S.psub === 'personal') saveDraft();
    const body = !sub ? todayView(S.day)
      : S.psub === 'food' ? (S.foods ? App.foodView() : '<div class="stack" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>')
      : S.psub === 'month' ? (S.month ? monthView(S.month) : '<div class="stack" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>')
      : personalView(S.day);
    el.innerHTML = (sub ? `<div class="backbar"><button class="btn sec sm" type="button" data-psub="day" aria-label="กลับไปหน้าวันนี้">‹ วันนี้</button><h1>${SUB_TITLE[S.psub] || ''}</h1></div>` : '<div style="height:14px"></div>') + body;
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
      case 'chest': await rpc('claim_daily_chest', {}, (x) => (x && x.exp ? (popExp(x.exp), `เปิดหีบ +${x.exp} EXP · ต่อเนื่อง ${x.streak} วัน 🔥`) : 'เปิดหีบแล้ว!')); break;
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
