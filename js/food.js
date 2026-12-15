/* Real-life Quest — food: earn Gold from habits, buy Thai dishes, eat them for short EXP / Gold boosts. Gold never leaves the app. */
(() => {
  const { sb, S, $, esc, num, toast, rpc, refresh } = App;
  const CAT = [['all', 'ทั้งหมด'], ['meal', '🍛 จานหลัก'], ['snack', '🍢 ของว่าง'], ['drink', '🧋 เครื่องดื่ม'], ['dessert', '🍨 ของหวาน'], ['fruit', '🍉 ผลไม้']];
  const KIND = { exp: 'EXP', gold: 'Gold จากกิจวัตร' };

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
      <span class="fchip gold-chip" title="Gold ที่ได้จากกิจวัตรวันนี้">🪙 ${num(today)} / ${num(cap)} G วันนี้</span>
      ${buffs.length ? buffs.map((b) => `<span class="fchip buff-chip">✨ ${KIND[b.kind]} +${b.pct}% · ${esc(leftText(b.until))}</span>`).join('') : '<span class="fchip muted-chip">ยังไม่มีบัฟอาหาร</span>'}
    </div>`;
  };

  const dur = (m) => (m >= 60 ? Math.round(m / 6) / 10 + ' ชม.' : m + ' นาที');
  const effect = (f) => `${f.buff_kind === 'gold' ? '🪙' : '✨'} ${KIND[f.buff_kind]} +${f.buff_pct}% นาน ${dur(f.buff_min)}`;
  const PANTRY_MAX = 10;

  App.foodView = function () {
    const H = S.habits || {}, cat = S.foodCat || 'all', gold = Number(S.wallet ? S.wallet.gold : 0);
    const foods = (S.foods || []).filter((f) => cat === 'all' || f.cat === cat);
    const mine = (S.foods || []).filter((f) => S.pantry && S.pantry[f.id] > 0);
    const ft = S.foodToday || { eaten: 0, max: 4, satiety: 50, eat_below: 70, decay: 12 };
    const sat = satNow(ft), stuffed = sat > (ft.eat_below || 70), capped = ft.eaten >= ft.max, full = capped || stuffed;
    const eatWhy = capped ? `กินครบ ${ft.max} มื้อวันนี้แล้ว — พรุ่งนี้กินได้อีก` : stuffed ? `ยังอิ่มอยู่ — กินได้อีกในประมาณ ${hungryIn(ft)}` : '';
    return `<div class="stack dfood">
      <div class="card wood stack">
        <div class="row between"><b style="font-family:var(--font-display);font-size:18px">🍜 ร้านอาหารในเมือง</b><span class="df-purse">🪙 ${num(gold)} G</span></div>
        <span class="small" style="color:var(--on-wood-muted)">ทำกิจวัตรได้ Gold วันละไม่เกิน ${num(H.gold_cap || 40)} G → ซื้อของกิน → กินแล้วได้บัฟ EXP หรือ Gold ชั่วคราว · Gold ถอนเป็นเงินจริงไม่ได้</span>
        ${App.buffBar(H)}
        <div class="stack" style="gap:4px"><div class="row between small" style="color:var(--on-wood-muted)"><span>🍚 ความอิ่ม · <b style="color:var(--on-wood)">${esc(satLabel(sat))}</b></span><span>${sat} / 100</span></div>
          <div class="bar dark" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${sat}" aria-label="ความอิ่ม"><div style="width:${sat}%;background:${stuffed ? 'var(--crystal)' : 'var(--exp)'}"></div></div>
          <span class="small" style="color:var(--on-wood-muted)">${stuffed && !capped ? `ยังอิ่มอยู่ — รออีกประมาณ ${hungryIn(ft)} จะกินได้อีก` : `กินได้เมื่อความอิ่มไม่เกิน ${ft.eat_below || 70} · ความอิ่มลดลงเรื่อย ๆ ตามเวลา`}</span></div>
        <span class="fchip ${capped ? 'muted-chip' : 'gold-chip'}">🍽 กินวันนี้ ${ft.eaten} / ${ft.max} มื้อ${capped ? ' · ครบแล้ว' : ''}</span>
      </div>
      ${mine.length ? `<div class="card stack"><b>🧺 ของกินที่ฉันมี</b>
        <div class="food-grid">${mine.map((f) => `<div class="food-card own">
          <div class="food-emoji" aria-hidden="true">${f.emoji}</div><b>${esc(f.name)}</b><span class="df-qty">มี ${S.pantry[f.id]} จาน</span>
          <span class="fchip buff-chip">${effect(f)}</span>
          <button class="btn ${full ? 'sec' : 'action'}" data-food-eat="${f.id}" ${full ? 'disabled' : ''}>${full ? (capped ? 'ครบมื้อแล้ว' : 'ยังอิ่ม') : '😋 กินเลย'}</button></div>`).join('')}</div>
        ${eatWhy ? `<span class="df-why">${esc(eatWhy)}</span>` : ''}</div>` : `<div class="df-tip small">🧺 ซื้อแล้วของกินจะเก็บไว้ใน “ของกินที่ฉันมี” — กดกินตอนไหนก็ได้เมื่อหิว</div>`}
      <div class="row scroll-x">${CAT.map(([k, v]) => `<button class="pill" data-food-cat="${k}" aria-pressed="${cat === k}">${v}</button>`).join('')}</div>
      <div class="food-grid">${foods.map((f) => {
        const have = (S.pantry && S.pantry[f.id]) || 0, short = f.price - gold;
        const why = short > 0 ? `Gold ไม่พอ · ขาดอีก ${num(short)} G` : have >= PANTRY_MAX ? `ตู้เต็มแล้ว (${PANTRY_MAX} จาน) กินก่อนค่อยซื้อ` : '';
        return `<div class="food-card">
          <div class="food-emoji" aria-hidden="true">${f.emoji}</div>
          <b>${esc(f.name)}</b>
          ${f.description ? `<span class="small muted">${esc(f.description)}</span>` : ''}
          <span class="fchip buff-chip">${effect(f)}</span>
          <span class="small" style="color:var(--ink-soft)">🍚 อิ่ม +${f.fill}${have ? ` · มีแล้ว ${have}` : ''}</span>
          <button class="btn ${why ? 'sec' : 'primary'}" data-food-buy="${f.id}" ${why ? 'disabled' : ''} aria-label="ซื้อ ${esc(f.name)} ราคา ${num(f.price)} Gold">🪙 ${num(f.price)} G · ซื้อ</button>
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
      await busy(e, () => rpc('eat_food', { p_food: f.id }, (x) => `อร่อย! ${KIND[x.kind]} +${x.pct}% ${leftText(x.until)}`));
    }
  });
})();
