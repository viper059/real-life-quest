/* Real-life Quest — food: earn Gold from habits, buy Thai dishes, eat them for short EXP / Gold boosts. Gold never leaves the app. */
(() => {
  const { sb, S, $, esc, num, toast, rpc, refresh } = App;
  const CAT = [['all', 'ทั้งหมด'], ['meal', '🍛 จานหลัก'], ['snack', '🍢 ของว่าง'], ['drink', '🧋 เครื่องดื่ม'], ['dessert', '🍨 ของหวาน'], ['fruit', '🍉 ผลไม้']];
  const KIND = { exp: 'EXP', gold: 'Gold จากกิจวัตร' };
  // P3 Builder M: chrome icons from core's set (food emoji stay — they are the dishes themselves)
  const ic = (name, size, fb) => (App.icon && App.icon(name, size || 20)) || fb || '';

  App.loaders.food = async function () {
    const uid = S.user.id;
    if (S.qsub !== 'plan' || S.psub !== 'food') return;
    const [f, mine, today] = await Promise.all([
      sb.from('food_items').select('*').order('sort'),
      sb.from('user_food').select('food_id,qty').eq('user_id', uid).gt('qty', 0),
      sb.rpc('my_food_today')
    ]);
    S.foodToday = today.data || { eaten: 0, max: 4, satiety: 50, eat_below: 70, decay: 12 };
    S.foodToday._at = Date.now();
    S.foods = f.data || [];
    S.pantry = Object.fromEntries((mine.data || []).map((r) => [r.food_id, r.qty]));
  };

  const leftText = (until) => {
    const m = Math.max(0, Math.round((new Date(until) - Date.now()) / 60000));
    return m >= 60 ? `อีก ${Math.floor(m / 60)} ชม. ${m % 60} นาที` : `อีก ${m} นาที`;
  };

  // satiety right now (the server value, decayed by the time since we fetched it)
  const satNow = (ft) => Math.max(0, Math.round((ft.satiety ?? 50) - (ft.decay || 12) * (Date.now() - (ft._at || Date.now())) / 3600000));
  const hungryIn = (ft) => { const m = Math.ceil(((satNow(ft) - (ft.eat_below || 70)) / (ft.decay || 12)) * 60); return m >= 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} นาที` : `${m} นาที`; };
  const satLabel = (s) => (s <= 20 ? 'หิวมาก' : s <= 45 ? 'เริ่มหิว' : s <= 70 ? 'กินได้อีก' : s < 95 ? 'อิ่ม' : 'อิ่มแปร้');

  // small status card shown on the habits tab and the food tab
  App.buffBar = function (H) {
    const buffs = (H && H.buffs) || [];
    const cap = H ? H.gold_cap : 0, today = H ? H.gold_today : 0;
    return `<div class="row" style="gap:8px;flex-wrap:wrap">
      <span class="fchip gold-chip" title="Gold ที่ได้จากกิจวัตรวันนี้">${ic('coin', 20, '🪙')} ${num(today)} / ${num(cap)} G วันนี้</span>
      ${buffs.length ? buffs.map((b) => `<span class="fchip buff-chip">${ic('bolt', 20, '✨')} ${KIND[b.kind]} +${b.pct}% · ${esc(leftText(b.until))}</span>`).join('') : '<span class="fchip muted-chip">ยังไม่มีบัฟอาหาร</span>'}
    </div>`;
  };

  const dur = (m) => (m >= 60 ? Math.round(m / 6) / 10 + ' ชม.' : m + ' นาที');
  // plain text (used in aria-labels / titles / confirm sheets)
  const effect = (f) => `${KIND[f.buff_kind]} +${f.buff_pct}% นาน ${dur(f.buff_min)}`;
  // short form for the 2-column shop cards (full text stays in the buy confirm)
  const durS = (m) => (m >= 60 ? Math.round(m / 6) / 10 + 'ชม.' : m + 'น.');
  const effectS = (f) => `${ic('bolt', 20, f.buff_kind === 'gold' ? '🪙' : '✨')} +${f.buff_pct}% ${f.buff_kind === 'gold' ? 'Gold' : 'EXP'} · ${durS(f.buff_min)}`;
  const minsLeft = (ft) => Math.max(1, Math.ceil(((satNow(ft) - (ft.eat_below || 70)) / (ft.decay || 12)) * 60));
  const shortWait = (m) => (m >= 60 ? `${Math.floor(m / 60)}ชม.${m % 60 ? ' ' + (m % 60) + 'น.' : ''}` : `${m}น.`);
  const PANTRY_MAX = 10;

  App.foodView = function () {
    const H = S.habits || {}, cat = S.foodCat || 'all', gold = Number(S.wallet ? S.wallet.gold : 0);
    const foods = (S.foods || []).filter((f) => cat === 'all' || f.cat === cat);
    const mine = (S.foods || []).filter((f) => S.pantry && S.pantry[f.id] > 0);
    const ft = S.foodToday || { eaten: 0, max: 4, satiety: 50, eat_below: 70, decay: 12 };
    const sat = satNow(ft), stuffed = sat > (ft.eat_below || 70), capped = ft.eaten >= ft.max, full = capped || stuffed;
    const eatWhy = capped ? `กินครบ ${ft.max} มื้อวันนี้แล้ว — พรุ่งนี้กินได้อีก` : stuffed ? `ยังอิ่มอยู่ — กินได้อีกในประมาณ ${hungryIn(ft)}` : '';
    return `<div class="stack dfood">
      <div class="frame stack df-head">
        <div class="row between"><b style="font-family:var(--font-display);font-size:18px">ร้านอาหารในเมือง</b><span class="df-purse">${ic('coin', 20, '🪙')} ${num(gold)} G</span></div>
        <span class="small" style="color:var(--on-wood-muted)">ทำกิจวัตรได้ Gold วันละไม่เกิน ${num(H.gold_cap || 40)} G → ซื้อของกิน → กินแล้วได้บัฟ EXP หรือ Gold ชั่วคราว · Gold ถอนเป็นเงินจริงไม่ได้</span>
        ${App.buffBar(H)}
        <div class="stack" style="gap:4px"><div class="row between small" style="color:var(--on-wood-muted)"><span>ความอิ่ม · <b style="color:var(--on-wood)">${esc(satLabel(sat))}</b></span></div>
          <div class="meter lg df-sat${stuffed ? ' full' : ''}" style="--pct:${sat}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${sat}" aria-label="ความอิ่ม ${esc(satLabel(sat))}"><i></i><b class="meter-l" aria-hidden="true">อิ่ม ${sat}/100</b></div>
          <span class="small" style="color:var(--on-wood-muted)">${stuffed && !capped ? `ยังอิ่มอยู่ — รออีกประมาณ ${hungryIn(ft)} จะกินได้อีก` : `กินได้เมื่อความอิ่มไม่เกิน ${ft.eat_below || 70} · ความอิ่มลดลงเรื่อย ๆ ตามเวลา`}</span></div>
        <span class="fchip ${capped ? 'muted-chip' : 'gold-chip'}">${capped ? ic('check', 20, '') + ' ' : ''}กินวันนี้ ${ft.eaten} / ${ft.max} มื้อ${capped ? ' · ครบแล้ว' : ''}</span>
      </div>
      ${mine.length ? `<div class="frame light stack df-pantry" style="gap:8px">
        <div class="row between" style="gap:8px"><b class="df-ph">${ic('chest', 20, '🧺')} ของกินที่ฉันมี</b></div>
        ${full ? `<div class="df-plate" role="status"><span class="df-plate-ico" aria-hidden="true">${capped ? ic('check', 20, '🍽️') : ic('lock', 20, '🍽️')}</span><span>${capped ? `ครบ ${ft.max} มื้อวันนี้แล้ว · พรุ่งนี้กินได้อีก` : `ยังอิ่มอยู่ · กินได้อีกใน <b data-df-wait>${shortWait(minsLeft(ft))}</b>`}</span></div>` : ''}
        <div class="df-strip g-fade" role="list">${mine.map((f) => `<div class="df-own frame light" role="listitem" title="${esc(f.name)} · ${esc(effect(f))}">
          <span class="df-own-emo" aria-hidden="true">${f.emoji}</span><span class="df-own-n">×${S.pantry[f.id]}</span><span class="df-own-name">${esc(f.name)}</span>
          ${full ? `<span class="df-own-wait" role="img" aria-label="${esc(f.name)} — ${esc(eatWhy)}"><span aria-hidden="true">${capped ? ic('check', 20, '✓') : ic('lock', 20, '⏳')}</span></span>`
            : `<button class="btn action df-eat" data-food-eat="${f.id}" aria-label="กิน ${esc(f.name)} (มี ${S.pantry[f.id]} จาน) ได้ ${esc(effect(f))}">กิน</button>`}</div>`).join('')}</div>
        </div>` : `<div class="df-tip small">${ic('chest', 20, '🧺')} ซื้อแล้วของกินจะเก็บไว้ใน “ของกินที่ฉันมี” — กดกินตอนไหนก็ได้เมื่อหิว</div>`}
      <div class="df-cats g-fade" role="group" aria-label="หมวดอาหาร">${CAT.map(([k, v]) => `<button class="pill" data-food-cat="${k}" aria-pressed="${cat === k}">${v}</button>`).join('')}</div>
      <div class="food-grid df-shop">${foods.map((f) => {
        const have = (S.pantry && S.pantry[f.id]) || 0, short = f.price - gold;
        const why = short > 0 ? `ขาดอีก ${num(short)} G` : have >= PANTRY_MAX ? `ตู้เต็ม (${PANTRY_MAX}) กินก่อน` : '';
        return `<div class="food-card frame light${why ? ' off' : ''}">
          <div class="food-emoji" aria-hidden="true">${f.emoji}</div>
          <b>${esc(f.name)}</b>
          <span class="df-buff">${effectS(f)}</span>
          <span class="small" style="color:var(--ink-soft)">อิ่ม +${f.fill}${have ? ` · มี ${have}` : ''}</span>
          <button class="btn ${why ? 'sec' : 'primary'}" data-food-buy="${f.id}" ${why ? 'disabled' : ''} aria-label="ซื้อ ${esc(f.name)} ราคา ${num(f.price)} Gold${why ? ' — ' + why : ''}">${ic('coin', 20, '🪙')} ${num(f.price)} G</button>
          ${why ? `<span class="df-why">${why}</span>` : ''}
        </div>`; }).join('') || '<div class="empty">ยังไม่มีเมนูในหมวดนี้</div>'}</div>
      <p class="small muted" style="margin:0">กินซ้ำชนิดเดียวกันต่อเวลาบัฟได้ (ไม่เกิน 12 ชม.) · บัฟแรงสุดเท่านั้นที่มีผล ไม่ซ้อนกันเกินแรงสุด</p>
    </div>`;
  };

  const ask = (o) => (App.ask ? App.ask(o) : Promise.resolve(window.confirm([o.title, o.body].filter(Boolean).join('\n'))));
  async function busy(b, fn) {
    if (b) { b.disabled = true; b.classList.add('busy'); b.setAttribute('aria-busy', 'true'); }
    try { return await fn(); } finally { if (b && b.isConnected) { b.disabled = false; b.classList.remove('busy'); b.removeAttribute('aria-busy'); } }
  }

  /* ---------- edge fade on horizontal chip rows + live "eat again in" countdown (P2 Builder G) ---------- */
  function fade(el) {
    const max = el.scrollWidth - el.clientWidth, x = el.scrollLeft;
    el.dataset.fade = max <= 2 ? '' : (x > 2 ? 'l' : '') + (x < max - 2 ? 'r' : '');
  }
  const fadeAll = () => document.querySelectorAll('.g-fade').forEach(fade);
  document.addEventListener('scroll', (ev) => { const t = ev.target; if (t && t.classList && t.classList.contains('g-fade')) fade(t); }, true);
  window.addEventListener('resize', fadeAll);
  let fq = 0;
  const kick = () => { if (fq) return; fq = requestAnimationFrame(() => {
    fq = 0; fadeAll();
    const sel = document.querySelector('.df-cats [aria-pressed="true"]'), row = sel && sel.parentElement;
    if (row && (sel.offsetLeft < row.scrollLeft || sel.offsetLeft + sel.offsetWidth > row.scrollLeft + row.clientWidth)) { row.scrollLeft = sel.offsetLeft - 24; fade(row); }
  }); };
  ['qsub-plan', 'view-wallet'].forEach((id) => { const el = $(id); if (el && window.MutationObserver) new MutationObserver(kick).observe(el, { childList: true, subtree: true }); });
  App.edgeFade = fadeAll;
  setInterval(() => {
    const w = document.querySelectorAll('[data-df-wait]'); if (!w.length || !S.foodToday) return;
    const ft = S.foodToday;
    if (satNow(ft) <= (ft.eat_below || 70)) { if (App.renderPlan) App.renderPlan(); return; }
    w.forEach((e) => { e.textContent = shortWait(minsLeft(ft)); });
  }, 30000);

  $('qsub-plan').addEventListener('click', async (ev) => {
    const c = ev.target.closest('[data-food-cat]'); if (c) { S.foodCat = c.dataset.foodCat; return App.renderPlan && App.renderPlan(); }
    const b = ev.target.closest('[data-food-buy]');
    if (b) {
      const f = (S.foods || []).find((x) => x.id === b.dataset.foodBuy); if (!f) return;
      const gold = Number(S.wallet ? S.wallet.gold : 0);
      const yes = await ask({ title: `ซื้อ ${f.emoji} ${f.name}?`, body: `กินแล้วได้ ${KIND[f.buff_kind]} +${f.buff_pct}% นาน ${dur(f.buff_min)} · อิ่ม +${f.fill} · หลังซื้อเหลือ ${num(gold - f.price)} G`, cost: { gold: Number(f.price) }, ok: 'ซื้อเลย' });
      if (!yes) return;
      await busy(b, () => rpc('buy_food', { p_food: f.id, p_qty: 1 }, `ซื้อ ${f.name} แล้ว · อยู่ใน “ของกินที่ฉันมี”`));
      return;
    }
    const e = ev.target.closest('[data-food-eat]');
    if (e) {
      const f = (S.foods || []).find((x) => x.id === e.dataset.foodEat); if (!f) return;
      // small reward pop at the tap point (core pop) on success, then the usual toast
      await busy(e, () => rpc('eat_food', { p_food: f.id }, (x) => { if (App.pop && x && x.pct) App.pop(`+${x.pct}% ${x.kind === 'gold' ? 'Gold' : 'EXP'}`); return `อร่อย! ${KIND[x.kind]} +${x.pct}% ${leftText(x.until)}`; }));
    }
  });
})();
