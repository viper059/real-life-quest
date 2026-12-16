/* Real-life Quest — wallet: Gold (in-app spending: food, shop, job-post fees) and Crystal (giftable, shop) — neither can be withdrawn, PromptPay top-up, shop. */
(() => {
  const { sb, S, TX, tier, tierTag, $, esc, num, ago, when, toast, rpc, refresh, loaders, renderers, openSheet, closeSheet, upload, promptpayPayload, qrSvg } = App;
  const OSTATUS = { pending: 'รอโอนเงิน', notified: 'แจ้งโอนแล้ว · รอตรวจสลิป', paid: 'สำเร็จ', rejected: 'ไม่ผ่าน', cancelled: 'ยกเลิก' };
  const KIND = { frame: 'กรอบโปรไฟล์', title: 'ฉายา', costume: 'ชุดแต่งตัว', boost: 'เพิ่มความสามารถ' };
  const SLOT = { head: 'หัว', body: 'ลำตัว', feet: 'เท้า', tool: 'เครื่องมือ', acc: 'เครื่องประดับ' };
  // P3 Builder M: one icon set for the wallet chrome (emoji stay only as fallbacks if core's icon set is missing)
  const ic = (name, size, fb) => (App.icon && App.icon(name, size || 20)) || fb || '';
  const baht = (n) => Number(n).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  /* ---------- small shared helpers (Builder D) ---------- */
  // bottom-sheet confirm from core (falls back to the browser confirm until core ships App.ask)
  const ask = (o) => (App.ask ? App.ask(o) : Promise.resolve(window.confirm([o.title, o.body].filter(Boolean).join('\n'))));
  // show a busy state on the button we pressed while the action runs (App.ask can steal core's "last pressed button")
  async function busy(b, fn) {
    if (b) { b.disabled = true; b.classList.add('busy'); b.setAttribute('aria-busy', 'true'); }
    try { return await fn(); } finally { if (b && b.isConnected) { b.disabled = false; b.classList.remove('busy'); b.removeAttribute('aria-busy'); } }
  }
  // re-render without losing what the player is typing (realtime refreshes redraw the whole view)
  function keepForms(root, paint) {
    const snap = {}; let focus = null;
    root.querySelectorAll('form[id]').forEach((f) => {
      const v = {}; [...f.elements].forEach((e) => { if (e.name && e.type !== 'file' && e.value !== e.defaultValue) v[e.name] = e.value; }); snap[f.id] = v;
    });
    const a = document.activeElement;
    if (a && root.contains(a) && a.form && a.form.id && a.name) focus = [a.form.id, a.name, a.selectionStart, a.selectionEnd];
    // folded sections stay open across realtime redraws (P2 Builder G)
    const open = [...root.querySelectorAll('details[data-keep]')].filter((d) => d.open).map((d) => d.dataset.keep);
    paint();
    open.forEach((k) => { const d = root.querySelector(`details[data-keep="${k}"]`); if (d) d.open = true; });
    Object.entries(snap).forEach(([id, v]) => { const f = document.getElementById(id); if (f) Object.entries(v).forEach(([n, val]) => { if (f.elements[n]) f.elements[n].value = val; }); });
    if (focus) {
      const f = document.getElementById(focus[0]), e = f && f.elements[focus[1]];
      if (e) { e.focus({ preventScroll: true }); try { e.setSelectionRange(focus[2], focus[3]); } catch (_) { /* number inputs */ } }
    }
  }

  loaders.money = async function () {
    const uid = S.user.id;
    const [t, o, xp, xl] = await Promise.all([
      sb.from('transactions').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(30),
      sb.from('topup_orders').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(10),
      sb.from('exchange_partners').select('*').order('sort'),
      sb.from('exchange_links').select('partner_id,partner_user,linked_at').eq('user_id', uid)
    ]);
    S.tx = t.data || []; S.orders = o.data || []; S.partners = (xp.data || []).filter((x) => x.active || !x.can_grant_cards); S.xlinks = Object.fromEntries((xl.data || []).map((r) => [r.partner_id, r]));
  };
  loaders.shop = async function () {
    const [s, mine] = await Promise.all([
      sb.from('shop_items').select('*').order('sort'),
      sb.from('user_items').select('item_id,equipped').eq('user_id', S.user.id)
    ]);
    S.shop = s.data || []; S.myItems = Object.fromEntries((mine.data || []).map((r) => [r.item_id, r]));
  };

  const rate = (cur) => parseFloat(S.settings[cur + '_thb_rate']);
  const topupOpen = (cur) => rate(cur) > 0 && !!S.settings.promptpay_id;

  /* ---------- transactions as plain Thai sentences ---------- */
  // [icon name, fallback emoji, sentence]
  const TXS = {
    quest_escrow: ['lock', '🔒', 'ล็อกรางวัลเควสต์ไว้'], quest_paid: ['scroll', '📜', 'จ่ายรางวัลเควสต์ให้ผู้รับงาน'], quest_reward: ['star', '🏆', 'ได้รางวัลจากเควสต์'], quest_refund: ['scroll', '↩️', 'ได้ Gold ของเควสต์คืน'],
    post_fee: ['scroll', '📌', 'จ่ายค่าลงประกาศงาน'], exchange_in: ['key', '🔄', 'แลกเครดิตจากแอปอื่นเป็น Gold'],
    guild_contribute: ['shield', '🛡️', 'สมทบกองทุนกิลด์'], guild_refund: ['shield', '↩️', 'ได้เงินกองทุนคืนตอนปิดกิลด์'], guild_claim_paid: ['health', '🩹', 'ได้เงินช่วยเหลือจากกองทุนกิลด์'],
    topup_gold: ['coin', '🪙', 'เติม Gold'], topup_crystal: ['crystal', '💎', 'เติม Crystal'], crystal_sent: ['chest', '🎁', 'ส่ง Crystal ให้คนอื่น'], crystal_received: ['chest', '🎁', 'ได้รับ Crystal'],
    shop_buy: ['chest', '🛍️', 'ซื้อของในร้าน'], habit_gold: ['check', '✅', 'ได้ Gold จากกิจวัตร'], food_buy: ['coin', '🍜', 'ซื้ออาหาร'],
    card_pack: ['star', '🃏', 'สุ่มการ์ดอาชีพ'], card_buy: ['star', '🃏', 'ซื้อการ์ดอาชีพ'], card_dupe: ['crystal', '♻️', 'ได้ Crystal คืนจากการ์ดซ้ำ']
  };
  function txRow(t) {
    const g = Number(t.gold_delta), l = Number(t.locked_delta), c = Number(t.crystal_delta);
    const sign = (n) => (n > 0 ? '+' : '−') + num(Math.abs(n));
    const amt = c ? sign(c) + ' C' : g ? sign(g) + ' G' : l ? sign(l) + ' G ล็อก' : '';
    const cls = c ? (c > 0 ? 'up-c' : 'down') : g > 0 ? 'up' : g < 0 ? 'down' : 'flat';
    const [name, fb, text] = TXS[t.kind] || ['coin', '•', TX[t.kind] || t.kind];
    const dir = cls === 'flat' ? 'flat' : cls === 'down' ? 'down' : 'up';
    return `<li class="dw-tx"><span class="dw-tx-ico ${dir}" aria-hidden="true">${ic(name, 20, fb)}</span>
      <div class="dw-tx-txt"><span>คุณ${esc(text)}</span><span class="small muted">${ago(t.created_at)}${t.note ? ' · “' + esc(t.note) + '”' : ''}</span></div>
      <span class="dw-amt ${cls}">${amt}</span></li>`;
  }
  function txList() {
    if (!S.tx.length) return `<div class="dw-empty"><span class="seal brown" aria-hidden="true">${ic('scroll', 24, '📭')}</span><b>ยังไม่มีความเคลื่อนไหว</b><span class="small muted">ทำกิจวัตรแรกของวันเพื่อรับ Gold เหรียญแรกของคุณ</span>
      <button class="btn primary" type="button" data-w="go-habits">ไปทำกิจวัตร</button></div>`;
    const head = S.tx.slice(0, 6), rest = S.tx.slice(6);
    // ruled ledger paper: every row is a direct child (.ledger), older rows fold into a second sheet
    return `<ul class="dw-txlist ledger">${head.map(txRow).join('')}</ul>
      ${rest.length ? `<details class="dw-more" data-keep="txmore"><summary>ดูรายการก่อนหน้า (${rest.length})</summary><ul class="dw-txlist ledger">${rest.map(txRow).join('')}</ul></details>` : ''}`;
  }

  function renderWallet() { keepForms($('view-wallet'), paintWallet); }
  function paintWallet() {
    const w = S.wallet, gr = rate('gold'), cr = rate('crystal');
    const openOrders = S.orders.filter((o) => ['pending', 'notified'].includes(o.status));
    const locked = Number(w.gold_locked);
    $('view-wallet').innerHTML = `
      <div class="section"><div class="dw-hero frame">
        <div class="dw-hero-head"><b>คลังสมบัติของฉัน</b><span class="dw-nowd">${ic('lock', 20, '🔒')} ถอนเป็นเงินจริงไม่ได้</span></div>
        <div class="dw-bal">
          <div class="dw-coin gold"><span class="dw-ico" aria-hidden="true">${ic('coin', 32, '🪙')}</span><span class="dw-lbl">Gold</span>
            <span class="dw-num num">${num(w.gold)}</span><span class="dw-sub">ซื้ออาหาร ของ ลงประกาศงาน</span></div>
          <div class="dw-coin crystal"><span class="dw-ico" aria-hidden="true">${ic('crystal', 32, '💎')}</span><span class="dw-lbl">Crystal</span>
            <span class="dw-num num">${num(w.crystal)}</span><span class="dw-sub">ของรุ่นจำกัด · ส่งให้คนอื่นได้</span></div>
        </div>
        ${locked ? `<span class="dw-locked">${ic('lock', 20, '🔒')} ล็อกไว้ในเควสต์ครอบครัว ${num(locked)} G (คืนเมื่อเควสต์ยกเลิก)</span>` : ''}
        <div class="dw-actions">
          <button class="btn primary" type="button" data-w="topup-gold" ${topupOpen('gold') ? '' : 'disabled'}>${ic('coin', 20, '🪙')} เติม Gold</button>
          <button class="btn crystal" type="button" data-w="topup-crystal" ${topupOpen('crystal') ? '' : 'disabled'}>${ic('crystal', 20, '💎')} เติม Crystal</button>
          <button class="btn sec wide" type="button" data-w="send" ${Number(w.crystal) > 0 ? '' : 'disabled'}>${ic('chest', 20, '🎁')} ส่ง Crystal ให้เพื่อน</button>
        </div>
        ${Number(w.crystal) > 0 ? '' : '<span class="dw-why">ส่ง Crystal ได้เมื่อมี Crystal อย่างน้อย 1 C</span>'}
        ${!topupOpen('gold') && !topupOpen('crystal') ? '<span class="dw-why">ยังไม่เปิดเติมเงิน — ทีมงานกำลังตั้งค่าพร้อมเพย์ · ทำกิจวัตรเพื่อรับ Gold ฟรีได้ทุกวัน</span>'
          : `<span class="dw-why">${gr > 0 ? 'ราคาเติม 1 G = ' + gr + ' บาท' : 'ยังไม่เปิดขาย Gold'} · ${cr > 0 ? '1 C = ' + cr + ' บาท' : 'ยังไม่เปิดขาย Crystal'}</span>`}
      </div></div>
      <div class="section"><h2 class="dw-h ribbon-h">ความเคลื่อนไหวล่าสุด</h2><div class="dw-txcard">${txList()}</div></div>
      ${openOrders.length ? `<div class="section"><h2 class="dw-h ribbon-h">คำสั่งเติมเงินที่ค้างอยู่</h2><div class="card" style="padding:4px 14px">${openOrders.map((o) => `<div class="tx" style="flex-wrap:wrap">
        <div style="flex:1 1 180px;min-width:0"><b>${num(o.units)} ${o.currency === 'gold' ? 'G' : 'C'}</b> · ${baht(o.amount_thb)} บาท<div class="small muted">รหัส ${esc(o.ref_code)} · ${OSTATUS[o.status]} · ${ago(o.created_at)}</div></div>
        ${o.status === 'pending' ? `<button class="btn action sm" data-order="${o.id}">ชำระ/แนบสลิป</button><button class="btn sec sm" data-ocancel="${o.id}">ยกเลิก</button>` : ''}</div>`).join('')}</div></div>` : ''}
      ${(S.partners || []).length ? `<div class="section"><div class="card stack"><b>แลกเครดิตจากแอปอื่นเป็น Gold</b>
        <span class="small muted">เชื่อมบัญชีครั้งเดียว แล้วกดแลกจากในแอปนั้น · แลกเข้าได้ทางเดียว Gold แลกกลับไม่ได้</span>
        ${S.partners.map((x) => { const ln = S.xlinks[x.id] && S.xlinks[x.id].linked_at;
          return `<div class="tx"><div style="flex:1;min-width:0"><b style="font-weight:600">${esc(x.name)}</b>
            <div class="small muted">${x.active ? `1 ${esc(x.unit_name)} = ${Number(x.gold_per_unit)} G · วันละไม่เกิน ${num(x.daily_cap_gold)} G` : 'เร็ว ๆ นี้'}${ln ? ' · <span style="color:var(--teal-ink)">เชื่อมแล้ว</span>' : ''}</div></div>
            ${x.active ? (ln ? `<button class="btn sec sm" data-xunlink="${x.id}">ยกเลิกเชื่อม</button>` : `<button class="btn action sm" data-xlink="${x.id}">สร้างรหัสเชื่อม</button>`) : ''}</div>`; }).join('')}
      </div></div>` : ''}
      ${shopSection(w)}
      <div class="section dw-folds">
        <details class="card dw-fold" data-keep="explain"><summary><span class="dw-fico" aria-hidden="true">${ic('scroll', 20, '❓')}</span> Gold/Crystal คืออะไร?</summary>
          <ul class="dw-explain">
            <li><b>Gold</b> เงินในแอป (คล้าย Robux) หาได้ฟรีจากการทำกิจวัตรทุกวัน หรือเติมด้วยพร้อมเพย์ · ใช้ซื้ออาหาร ของในร้าน ลงประกาศงาน และมอบเควสต์ให้ลูก · ส่งต่อให้คนอื่นไม่ได้</li>
            <li><b>Crystal</b> สกุลพิเศษ ใช้ซื้อของรุ่นจำกัด ส่งให้ลูกหลานหรือใครก็ได้ (วันละไม่เกิน ${num(S.settings.crystal_daily_transfer_max || 5000)} C)</li>
            <li><b>ถอนเป็นเงินสดไม่ได้ทั้งคู่</b> — Gold และ Crystal ใช้ได้ในแอปเท่านั้น</li>
            <li><b>ค่าจ้างงานเป็นเงินบาทจริง</b> แยกจาก Gold · ผู้จ้างจ่ายให้ผู้รับงานโดยตรงด้วย QR พร้อมเพย์หรือเงินสด แอปไม่ได้รับหรือถือเงินค่าจ้าง</li>
            <li>ลงประกาศงานใช้ ${num(S.settings.post_fee_gold || 10)} G (ด่วน +${num(S.settings.urgent_fee_gold || 20)} G) · ผู้จ้างที่ไม่จ่ายค่าจ้างจะโพสต์งานใหม่ไม่ได้</li>
            <li>เติมเงิน: สร้างคำสั่ง → สแกน QR พร้อมเพย์ตามยอด → แนบสลิป → ทีมการเงินตรวจแล้วเติมให้</li>
          </ul></details>
        ${payoutSection()}
      </div>`;
  }
  // PromptPay for receiving baht wages — folded at the bottom; it is not part of Gold/Crystal
  function payoutSection() {
    const pp = (S.priv && S.priv.promptpay_id) || '';
    const masked = pp ? '••••' + esc(String(pp).slice(-4)) : '';
    return `<details class="card dw-fold" data-keep="payout"><summary><span class="dw-fico" aria-hidden="true">${ic('work', 20, '🏦')}</span> ตั้งค่ารับเงินบาท (PromptPay)${masked ? `<span class="dw-fold-note">ตั้งแล้ว ${masked}</span>` : '<span class="dw-fold-note">ยังไม่ได้ตั้ง</span>'}</summary>
      <form class="stack" id="payoutForm" style="gap:8px;margin-top:10px">
        <span class="small muted">ค่าจ้างงานเป็นเงินบาทที่ผู้จ้างโอนให้คุณตรง ไม่ผ่านแอป และไม่เกี่ยวกับ Gold/Crystal · ผู้จ้างเห็น QR ที่มียอดเงินเมื่องานของคุณเสร็จเท่านั้น</span>
        <div class="row" style="align-items:flex-end"><label class="f" style="flex:1 1 200px">เบอร์ 10 หลัก หรือเลขบัตรประชาชน 13 หลัก<input name="pp" inputmode="numeric" autocomplete="off" value="${esc(pp)}"></label>
        <button class="btn sec" type="submit">บันทึก</button></div></form></details>`;
  }
  // Crystal shop: with fewer than 2 items it folds into one tappable row
  function shopSection(w) {
    const items = S.shop.filter((i) => i.active || S.myItems[i.id]).sort((a, b) => tier(a.tier).ord - tier(b.tier).ord || a.sort - b.sort);
    const body = `<div class="dw-tiers small">ระดับไอเทม: ${S.tiers.map((t) => t.obtainable ? tierTag(t.id) : `<span class="rchip rc-off" title="ยังไม่เปิด">${ic('lock', 20, '🔒')} ${esc(t.label)}</span>`).join('')}</div>
        <span class="small muted">ตอนนี้หาได้สูงสุดระดับอีปิก · ระดับเลเจนด์ขึ้นไปยังไม่เปิด</span>
        <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr))">${items.map((i) => shopCard(i, w)).join('') || '<div class="empty">ร้านยังไม่เปิด</div>'}</div>`;
    if (items.length >= 2) return `<div class="section"><div class="row between"><h2 class="dw-h ribbon-h">ร้านค้า Crystal</h2><span class="small muted">ชุดแต่งตัว ฉายา กรอบโปรไฟล์ และไอเทมเพิ่มความสามารถ</span></div>${body}</div>`;
    return `<div class="section"><details class="card dw-fold" data-keep="shop"><summary><span class="dw-fico" aria-hidden="true">${ic('chest', 20, '🛍️')}</span> ร้านค้า<span class="dw-fold-note">${items.length ? `มี ${items.length} ชิ้น` : 'ยังไม่มีของ'}</span></summary>
      <div class="stack" style="gap:8px;margin-top:10px">${body}</div></details></div>`;
  }
  function shopCard(i, w) {
    const own = S.myItems[i.id];
    const t = tier(i.tier);
    const cur = i.currency === 'crystal' ? 'crystal' : 'gold', have = Number(w[cur]);
    const soldOut = i.stock && i.sold >= i.stock, short = i.price && have < i.price;
    const why = !own && i.active && i.price ? (soldOut ? 'ของหมดแล้ว' : short ? `${cur === 'crystal' ? 'Crystal' : 'Gold'} ไม่พอ (ขาด ${num(i.price - have)} ${cur === 'crystal' ? 'C' : 'G'})` : '') : '';
    return `<article class="frame light dw-item stack${t.glow ? ' tier-glow' : ''} tier-${esc(t.id)}${own && own.equipped ? ' on' : ''}" style="--tier:${esc(t.color)}">
            <div class="row between"><span class="row" style="gap:4px">${tierTag(i.tier)}<span class="tag" style="background:var(--parchment-200);color:var(--ink-soft)">${KIND[i.kind] || ''}${i.slot ? ' · ' + (SLOT[i.slot] || 'อื่น ๆ') : ''}</span></span>${i.kind === 'frame' && i.data && i.data.color ? `<span aria-hidden="true" style="width:18px;height:18px;border-radius:50%;border:3px solid ${esc(i.data.color)}"></span>` : ''}</div>
            <b>${esc(i.name)}</b><span class="small muted">${esc(i.description || '')}</span>
            <div class="row between dash" style="margin-top:auto"><span><span class="price-ribbon${cur === 'crystal' ? ' c' : ''}">${i.price ? ic(cur === 'crystal' ? 'crystal' : 'coin', 20, '') + ' ' + num(i.price) + (cur === 'crystal' ? ' C' : ' G') : 'รางวัล'}</span>${i.stock ? `<span class="small muted"> · เหลือ ${num(Math.max(0, i.stock - i.sold))}/${num(i.stock)}</span>` : ''}</span>
              ${!own ? (i.active && i.price ? `<button class="btn primary sm" data-buy="${i.id}" ${why ? 'disabled' : ''}>ซื้อ</button>` : '') : i.kind === 'boost' ? '<span class="small" style="color:var(--teal-ink)">ใช้งานอยู่</span>'
                : `<button class="btn ${own.equipped ? 'sec' : 'action'} sm" data-equip="${i.id}" data-on="${own.equipped ? 0 : 1}">${own.equipped ? 'ถอด' : 'ใส่'}</button>`}</div>
            ${why ? `<span class="dw-why dark">${why}</span>` : ''}</article>`;
  }
  renderers.push(renderWallet);

  /* ---------- top-up ---------- */
  function openTopup(cur) {
    const r = rate(cur), unit = cur === 'gold' ? 'G' : 'C', min = Number(S.settings.topup_min_thb || 20);
    const presets = cur === 'gold' ? [100, 500, 1000, 5000] : [50, 100, 300, 1000];
    openSheet(cur === 'gold' ? 'เติม Gold' : 'เติม Crystal', `<form id="topupForm" class="stack dsheet">
      <div class="row">${presets.map((n) => `<button type="button" class="pill" data-units="${n}">${num(n)} ${unit}</button>`).join('')}</div>
      <label class="f">จำนวน (${unit})<input name="units" type="number" min="1" step="1" required inputmode="numeric"></label>
      <p class="small muted" id="topupNote" style="margin:0" aria-live="polite">1 ${unit} = ${r} บาท · ขั้นต่ำ ${min} บาท</p>
      <p class="small" style="margin:0;color:var(--danger-ink)">${cur === 'crystal' ? 'Crystal ถอนเป็นเงินไม่ได้ ใช้ในร้านค้าหรือส่งให้คนอื่นเท่านั้น' : 'Gold ถอนเป็นเงินไม่ได้ ใช้ซื้อของ อาหาร และลงประกาศงานในแอปเท่านั้น · ค่าจ้างงานจ่ายเป็นเงินบาทแยกต่างหาก'}</p>
      <button class="btn primary" type="submit">สร้าง QR พร้อมเพย์</button></form>`);
    const f = $('topupForm');
    const upd = () => { const u = Number(f.elements.units.value || 0); $('topupNote').textContent = u ? `ต้องโอน ${baht(Math.round(u * r * 100) / 100)} บาท` : `1 ${unit} = ${r} บาท · ขั้นต่ำ ${min} บาท`; };
    f.elements.units.oninput = upd;
    f.addEventListener('click', (e) => { const b = e.target.closest('[data-units]'); if (b) { f.elements.units.value = b.dataset.units; upd(); } });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      await busy(ev.submitter, async () => {
        const { data, error } = await sb.rpc('create_topup', { p_currency: cur, p_units: Number(f.elements.units.value) });
        if (error) return toast(App.errText(error), true);
        refresh(['money']); showPay(data);
      });
    };
  }
  function showPay(o) {
    const pp = o.promptpay_id || S.settings.promptpay_id, name = o.promptpay_name || S.settings.promptpay_name || '';
    const unit = o.currency === 'gold' ? 'G' : 'C';
    openSheet('ชำระด้วยพร้อมเพย์', `<div class="stack" style="align-items:center;text-align:center">
      <div class="qr">${qrSvg(promptpayPayload(pp, o.amount_thb))}</div>
      <span class="gold" style="font-size:28px">${baht(o.amount_thb)} บาท</span>
      <span>รับ ${num(o.units)} ${unit} · รหัสอ้างอิง <b class="num" style="letter-spacing:.08em">${esc(o.ref_code)}</b></span>
      <span class="small muted">พร้อมเพย์ ${esc(pp)}${name ? ' · ' + esc(name) : ''} — ตรวจชื่อบัญชีให้ตรงก่อนโอน · โอนตามยอดนี้พอดี ใส่รหัสอ้างอิงในบันทึกช่วยให้ตรวจเร็วขึ้น</span>
    </div>
    <form id="slipForm" class="stack dsheet" style="margin-top:14px">
      <label class="f">แนบสลิปการโอน<input name="slip" type="file" accept="image/*" required></label>
      <button class="btn primary" type="submit" id="slipBtn">แจ้งโอนแล้ว</button>
      <span class="small muted">ทีมการเงินตรวจแล้วเติมให้ จะมีแจ้งเตือนเมื่อสำเร็จ · คำสั่งที่ไม่ชำระใน 2 วันจะยกเลิกอัตโนมัติ</span></form>`);
    $('slipForm').onsubmit = async (ev) => {
      ev.preventDefault(); $('slipBtn').disabled = true;
      try {
        const path = await upload('private-docs', S.user.id, ev.target.slip.files[0], 'slip-' + o.ref_code);
        const ok = await rpc('notify_topup_paid', { p_order: o.id, p_slip_path: path }, 'แจ้งโอนแล้ว รอทีมการเงินตรวจ');
        if (ok) closeSheet();
      } catch (e) { toast(App.errText(e), true); }
      if ($('slipBtn')) $('slipBtn').disabled = false;
    };
  }

  /* ---------- send Crystal (Gold can't be sent to other players) ---------- */
  function openSendCrystal(to, pre) {
    pre = pre || {};
    const have = Number(S.wallet.crystal), max = Number(S.settings.crystal_daily_transfer_max || 5000);
    const presets = [10, 50, 100, 500];
    openSheet('ส่ง Crystal ให้เพื่อน', `<form id="sendForm" class="stack dsheet" novalidate>
      <div class="dw-have"><span aria-hidden="true">${ic('crystal', 20, '💎')}</span> คุณมี <b>${num(have)} C</b></div>
      <label class="f">ชื่อผู้ใช้ของผู้รับ<input name="to" required pattern="[A-Za-z0-9_]{3,20}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="เช่น somchai_99" value="${esc(pre.to || to || '')}"></label>
      <div class="stack" style="gap:6px"><span class="small" style="color:var(--ink-soft)">จำนวนที่จะส่ง</span>
        <div class="row">${presets.map((n) => `<button type="button" class="pill" data-amt="${n}" ${n > have ? 'disabled' : ''}>${num(n)} C</button>`).join('')}</div></div>
      <label class="f">จำนวน (C)<input name="amt" type="number" min="1" step="1" required inputmode="numeric" value="${esc(pre.amt || '')}"></label>
      <div class="dw-after" id="sendAfter" aria-live="polite"></div>
      <label class="f">ข้อความถึงผู้รับ (ไม่บังคับ)<input name="note" maxlength="120" placeholder="เช่น ค่าขนมจากปู่" value="${esc(pre.note || '')}"></label>
      <span class="small muted">ส่งได้เฉพาะ Crystal (Gold ส่งต่อไม่ได้) · ส่งแล้วเรียกคืนไม่ได้ · วันละไม่เกิน ${num(max)} C</span>
      <button class="btn primary" type="submit" id="sendBtn">ส่ง Crystal</button></form>`);
    const f = $('sendForm');
    const check = () => {
      const a = Math.floor(Number(f.elements.amt.value || 0)), u = f.elements.to.value.trim();
      let msg = '', bad = true;
      if (!u) msg = 'ใส่ชื่อผู้ใช้ของผู้รับ';
      else if (!/^[A-Za-z0-9_]{3,20}$/.test(u)) msg = 'ชื่อผู้ใช้ใช้ได้แค่ a–z, 0–9 และ _ ยาว 3–20 ตัว';
      else if (S.profile && u.toLowerCase() === String(S.profile.username || '').toLowerCase()) msg = 'ส่งให้ตัวเองไม่ได้';
      else if (!a || a < 1) msg = 'เลือกหรือพิมพ์จำนวน Crystal';
      else if (a > have) msg = `Crystal ไม่พอ — ขาดอีก ${num(a - have)} C`;
      else if (a > max) msg = `เกินวงเงินส่งต่อวัน (${num(max)} C)`;
      else bad = false;
      $('sendAfter').innerHTML = bad ? `<span class="dw-warn">${esc(msg)}</span>` : `หลังส่งคุณจะเหลือ <b>${num(have - a)} C</b>`;
      $('sendBtn').disabled = bad;
      return !bad;
    };
    f.addEventListener('input', check);
    f.addEventListener('click', (e) => { const b = e.target.closest('[data-amt]'); if (b) { f.elements.amt.value = b.dataset.amt; check(); } });
    check();
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (!check()) return;
      const v = { to: f.elements.to.value.trim(), amt: Math.floor(Number(f.elements.amt.value)), note: f.elements.note.value.trim() };
      const btn = ev.submitter || $('sendBtn');
      const yes = await ask({ title: `ส่ง ${num(v.amt)} Crystal ให้ @${v.to}?`, body: `ส่งแล้วเรียกคืนไม่ได้ · หลังส่งคุณจะเหลือ ${num(have - v.amt)} C`, cost: { crystal: v.amt }, ok: 'ส่งเลย' });
      if (!yes) { if (!$('sendForm')) openSendCrystal(v.to, v); return; }
      const ok = await busy(btn, () => rpc('transfer_crystal', { p_to_username: v.to, p_amount: v.amt, p_note: v.note || null }, `ส่ง ${num(v.amt)} C ให้ @${v.to} แล้ว`));
      if (ok) { if ($('sendForm')) closeSheet(); } else if (!$('sendForm')) openSendCrystal(v.to, v);
    };
  }

  $('view-wallet').addEventListener('submit', async (ev) => {
    if (ev.target.id !== 'payoutForm') return; ev.preventDefault();
    if (S.profile.kyc_status !== 'verified') { toast('ต้องยืนยันตัวตนก่อน', true); return App.openKyc(); }
    await rpc('set_payout', { p_promptpay: ev.target.elements.pp.value }, 'บันทึกพร้อมเพย์แล้ว');
  });
  $('view-wallet').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const w = b.dataset.w;
    if (w === 'topup-gold') openTopup('gold');
    if (w === 'topup-crystal') openTopup('crystal');
    if (w === 'send') openSendCrystal();
    if (w === 'go-habits') { App.setTab('board'); if (App.setQsub) App.setQsub('plan'); return; }
    if (b.dataset.xlink) {
      const x = (S.partners || []).find((p) => p.id === b.dataset.xlink);
      if (!x) return toast('ไม่พบแอปนี้แล้ว ลองรีเฟรชหน้า', true);
      if (b.getAttribute('aria-busy')) return;
      let res;
      try { res = await busy(b, () => sb.rpc('create_link_code', { p_partner: x.id })); } catch (e) { return toast(App.errText(e), true); }
      const { data, error } = res;
      if (error) return toast(App.errText(error), true);
      openSheet('เชื่อมบัญชี ' + x.name, `<div class="stack" style="align-items:center;text-align:center">
        <span>เปิดแอป ${esc(x.name)} ไปที่ "แลกเป็น Gold ของ Real-life Quest" แล้วกรอกรหัสนี้</span>
        <b class="num" style="font-size:36px;letter-spacing:.15em">${esc(data)}</b>
        <span class="small muted">ใช้ได้ครั้งเดียว ภายใน 10 นาที · อย่าบอกรหัสนี้กับคนอื่น</span>
        <button class="btn sec" type="button" id="copyCode">คัดลอกรหัส</button></div>`);
      $('copyCode').onclick = () => navigator.clipboard && navigator.clipboard.writeText(data).then(() => toast('คัดลอกแล้ว'));
      return;
    }
    if (b.dataset.xunlink) { if (await ask({ title: 'ยกเลิกการเชื่อมบัญชี?', body: 'ต้องสร้างรหัสใหม่ถ้าจะแลกอีก', ok: 'ยกเลิกเชื่อม', danger: true })) await busy(b, () => rpc('unlink_partner', { p_partner: b.dataset.xunlink }, 'ยกเลิกเชื่อมแล้ว')); return; }
    if (b.dataset.order) { const o = S.orders.find((x) => x.id === b.dataset.order); if (o) showPay(o); }
    if (b.dataset.ocancel) { if (await ask({ title: 'ยกเลิกคำสั่งเติมเงินนี้?', body: 'ถ้าโอนเงินไปแล้ว อย่ายกเลิก ให้แนบสลิปแทน', ok: 'ยกเลิกคำสั่ง', danger: true })) await busy(b, () => rpc('cancel_topup', { p_order: b.dataset.ocancel }, 'ยกเลิกแล้ว')); return; }
    if (b.dataset.buy) {
      const i = S.shop.find((x) => x.id === b.dataset.buy); if (!i) return;
      const cur = i.currency === 'crystal' ? 'crystal' : 'gold', unit = cur === 'crystal' ? 'C' : 'G', after = Number(S.wallet[cur]) - Number(i.price);
      const yes = await ask({ title: `ซื้อ ${i.name}?`, body: `${KIND[i.kind] || ''}${i.description ? ' · ' + i.description : ''} · หลังซื้อเหลือ ${num(after)} ${unit}`, cost: { [cur]: Number(i.price) }, ok: 'ซื้อเลย' });
      if (yes) await busy(b, () => rpc('buy_item', { p_item: i.id }, `ได้ ${i.name} แล้ว!`));
      return;
    }
    if (b.dataset.equip) await busy(b, () => rpc('equip_item', { p_item: b.dataset.equip, p_on: b.dataset.on === '1' }, b.dataset.on === '1' ? 'ใส่แล้ว' : 'ถอดแล้ว'));
  });

  Object.assign(App, { openSendCrystal, openTopup });
})();
