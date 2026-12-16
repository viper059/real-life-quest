/* Real-life Quest — quest board, map radar, posting, quest detail (apply, choose, check-in, submit, confirm, review, dispute, chat). */
(() => {
  const { sb, S, CATS, RANKS, RANK_LABEL, $, esc, num, ago, when, hours, rating, toast, rpc, refresh, loaders, renderers, openSheet, closeSheet,
    distanceKm, geolocate, parseMapsLink, mapsUrl, navUrl, upload, signedUrl } = App;

  const QSTATUS = { open: 'รอคนรับ', in_progress: 'กำลังทำ', submitted: 'ส่งงานแล้ว · รอตรวจ', completed: 'สำเร็จ', cancelled: 'ยกเลิก', suspended: 'ถูกระงับ' };
  const PROF = 'username,display_name,base_level,rating_sum,rating_count,poster_rating_sum,poster_rating_count,kyc_status,frame';
  const QSEL = `*,poster:profiles!quests_poster_id_fkey(${PROF}),worker:profiles!quests_worker_id_fkey(${PROF})`;
  const nameOf = (p) => p ? (p.display_name || p.username) : '';
  const urgentLeft = (q) => q.urgent_until && q.status === 'open' ? Math.round((new Date(q.urgent_until) - Date.now()) / 60000) : 0;
  const baht = (n) => '฿' + Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const payOf = (q) => q.family_id ? `${num(q.reward_gold)} G` : baht(q.wage_baht);
  const PAYM = { promptpay: 'โอนพร้อมเพย์', cash: 'เงินสด', either: 'พร้อมเพย์หรือเงินสด' };
  const PSTATUS = { due: 'รอจ่ายค่าจ้าง', paid: 'ผู้จ้างแจ้งว่าจ่ายแล้ว', received: 'ได้รับค่าจ้างแล้ว', unpaid_reported: 'แจ้งว่ายังไม่ได้รับเงิน', written_off: 'ผู้จ้างไม่จ่าย (บันทึกแล้ว)' };
  const myRankIn = (occ) => { const c = S.careers.find((x) => x.occupation === occ); return c ? c.rank : null; };
  const rankOrd = (r) => RANKS.indexOf(r);
  const PAY_OPEN = ['due', 'paid', 'unpaid_reported'];

  // Shared confirm sheet from core.js (falls back to the browser dialog if it isn't there).
  async function ask(o) {
    try { if (typeof App.ask === 'function') return !!(await App.ask(o)); } catch (e) { console.error(e); }
    return window.confirm([o.title, o.body].filter(Boolean).join('\n\n'));
  }
  // Show a spinner on the button we pressed (rpc() marks the last tapped button, which is the dialog's after App.ask).
  const busy = (b, on) => { if (!b) return; b.disabled = on; b.classList.toggle('busy', on); if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); };
  const coin = (q) => `<span class="coin-ico g" aria-hidden="true">${q && q.family_id ? 'G' : '฿'}</span>`;
  // P3 cleanup: chrome glyphs come from App.icon (emoji only as a fallback when the kit is missing)
  const ic = (k, s, fb) => (App.icon && App.icon(k, s)) || fb;
  const distText = (q) => {
    if (q.remote) return ic('online', 14, '💻') + ' ออนไลน์';
    if (q.approx_lat == null) return '';
    const d = S.myPos ? distanceKm(S.myPos, { lat: +q.approx_lat, lng: +q.approx_lng }) : null;
    return d == null ? ic('pin', 14, '📍') + ' มีหน้างาน' : ic('pin', 14, '📍') + ' ' + (d < 1 ? Math.round(d * 1000) + ' ม.' : d.toFixed(1) + ' กม.');
  };

  // What the board should tell me before I open the quest.
  function fitOf(q) {
    if (q.poster_id === S.user.id) return { ok: false, text: 'เควสต์ของคุณ', mine: true };
    if (S.profile.kyc_status !== 'verified') return { ok: false, text: 'ยืนยันตัวตนก่อนรับงาน' };
    const occ = S.occupations.find((o) => o.id === q.category);
    if (occ && (occ.license_required || q.rank !== 'F')) {
      const r = myRankIn(q.category);
      if (!r || rankOrd(r) < rankOrd(q.rank)) return { ok: false, text: `ต้องเป็น${occ.label} ขั้น ${q.rank} ขึ้นไป` };
    }
    return { ok: true };
  }

  loaders.quests = async function () {
    const uid = S.user.id;
    const [b, apps, w, p, h, rv, pd] = await Promise.all([
      sb.from('quests').select(QSEL).eq('status', 'open').eq('moderation', 'approved').is('family_id', null).order('created_at', { ascending: false }).limit(100),
      sb.from('quest_applications').select('status,created_at,quest:quests(' + QSEL + ')').eq('worker_id', uid).eq('status', 'pending').order('created_at', { ascending: false }),
      sb.from('quests').select(QSEL).eq('worker_id', uid).in('status', ['in_progress', 'submitted']).order('updated_at', { ascending: false }),
      sb.from('quests').select(QSEL).eq('poster_id', uid).in('status', ['open', 'in_progress', 'submitted', 'suspended']).order('created_at', { ascending: false }),
      sb.from('quests').select(QSEL).or(`poster_id.eq.${uid},worker_id.eq.${uid}`).in('status', ['completed', 'cancelled']).order('updated_at', { ascending: false }).limit(20),
      sb.from('reviews').select('quest_id').eq('reviewer_id', uid),
      sb.from('quests').select(QSEL).or(`poster_id.eq.${uid},worker_id.eq.${uid}`).eq('status', 'completed').in('payment_status', PAY_OPEN).order('completed_at', { ascending: false })
    ]);
    if (b.error) { boardState = 'error'; try { renderBoard(); } catch (_) { /* ignore */ } throw b.error; }
    boardState = 'ready';
    S.board = b.data || [];
    S.mine = { pay: pd.data || [], applied: (apps.data || []).map((a) => a.quest).filter(Boolean), working: w.data || [], posted: p.data || [], history: h.data || [] };
    S.myReviews = new Set((rv.data || []).map((r) => r.quest_id));
  };

  /* ---------- cards (bounty posters) ---------- */
  // The one obvious next step shown on a card, per state and per side. kind: primary | action | urgent | sec | wait | lock
  function cardCta(q, ctx) {
    const me = S.user.id, isPoster = q.poster_id === me, isWorker = q.worker_id === me;
    if (ctx === 'board') {
      const f = fitOf(q);
      if (f.ok) return { kind: urgentLeft(q) > 0 ? 'urgent' : 'action', text: q.instant ? 'รับเควสต์' : 'ดูและสมัคร' };
      return f.mine ? { kind: 'sec', text: 'ดูเควสต์ของฉัน' } : { kind: 'lock', text: f.text };
    }
    if (q.dispute_open) return { kind: 'wait', text: 'มีข้อพิพาท · รอทีมงาน' };
    if (q.status === 'completed' && PAY_OPEN.includes(q.payment_status)) {
      if (isPoster && q.payment_status !== 'paid') return { kind: 'primary', text: 'จ่ายค่าจ้าง' };
      if (isWorker) return { kind: q.payment_status === 'paid' ? 'action' : 'wait', text: q.payment_status === 'paid' ? 'ยืนยันรับเงิน' : 'รอผู้จ้างจ่าย' };
      return { kind: 'wait', text: PSTATUS[q.payment_status] };
    }
    if (q.status === 'completed') return !S.myReviews.has(q.id) && (isPoster || isWorker) ? { kind: 'primary', text: 'ให้รีวิว' } : { kind: 'done', text: 'สำเร็จ ✓' };
    if (q.status === 'cancelled') return { kind: 'wait', text: 'ยกเลิกแล้ว' };
    if (q.status === 'suspended') return { kind: 'wait', text: 'ถูกระงับ' };
    if (ctx === 'applied') return { kind: 'wait', text: 'รอผู้โพสต์เลือก' };
    if (isPoster) {
      if (q.status === 'open') return q.applicant_count > 0 ? { kind: 'primary', text: `เลือกผู้รับงาน (${q.applicant_count})` } : { kind: 'wait', text: 'รอคนสมัคร' };
      if (q.status === 'submitted') return { kind: 'primary', text: 'ยืนยันเสร็จ' };
      return { kind: 'wait', text: 'กำลังทำงาน' };
    }
    if (isWorker) {
      if (q.status === 'in_progress') return { kind: 'action', text: 'ทำต่อ · ส่งงาน' };
      if (q.status === 'submitted') return { kind: 'wait', text: 'รอผู้โพสต์ตรวจ' };
    }
    return { kind: 'sec', text: 'ดูรายละเอียด' };
  }
  // Bounty-poster wax seal: red = urgent, teal = home/family, purple = online, brown = everything else.
  const ico = (k, s) => (App.icon && App.icon(k, s)) || '';
  const sealOf = (q) => {
    const tone = urgentLeft(q) > 0 ? 'red' : ['home', 'family'].includes(q.category) ? 'teal' : q.remote ? 'purple' : 'brown';
    const k = q.remote && (q.category === 'general' || !CATS[q.category]) ? 'online' : q.category;
    return { tone, html: ico(k, 24) || ico('scroll', 24) || '📜' };
  };
  // Reward on the gold price ribbon (top-right edge of the poster). Width hint keeps the first row clear of it.
  const priceOf = (q) => {
    const fam = !!q.family_id, n = num(fam ? q.reward_gold : q.wage_baht);
    return { w: 34 + n.length * 10 + (fam ? 14 : 12), html: `<span class="price-ribbon edge qb-price"><span class="qsr">${fam ? 'รางวัล' : 'ค่าจ้าง'} </span><b class="num">${n}</b><span class="qb-cur" aria-hidden="true">${fam ? 'G' : '฿'}</span><span class="qsr"> ${fam ? 'Gold' : 'บาท'}</span></span>` };
  };
  function questCard(q, ctx) {
    const c = CATS[q.category] || CATS.general, mins = urgentLeft(q), urgent = mins > 0, cta = cardCta(q, ctx);
    const card = q.reward_card ? (S.cards || []).find((x) => x.id === q.reward_card) : null;
    const st = q.dispute_open ? 'dispute' : q.status;
    const meta = [distText(q), ic('clock', 14, '⏱') + ' ' + hours(q.est_minutes),
      ctx === 'board' || ctx === 'applied' ? ic('user', 14, '👤') + ' ' + esc(nameOf(q.poster)) + ' · ' + rating(q.poster && q.poster.poster_rating_sum, q.poster && q.poster.poster_rating_count) : '',
      q.due_at ? ic('calendar', 14, '📅') + ' ส่งภายใน ' + when(q.due_at) : ''].filter(Boolean);
    const locked = cta.kind === 'lock', seal = sealOf(q), price = priceOf(q);
    // locked: a ghost button that says how to unlock (opening the quest shows the unlock step) — never a dead end
    const btn = locked ? `<span class="btn qb-cta qb-unlock"><span aria-hidden="true">${ic('unlock', 18, '🔓')}</span><span>ปลดล็อก: ${esc(cta.text)}</span></span>`
      : ['wait', 'done'].includes(cta.kind) ? `<span class="qb-wait${cta.kind === 'done' ? ' ok' : ''}">${esc(cta.text)}</span>`
        : `<span class="btn ${cta.kind} qb-cta">${esc(cta.text)}</span>`;
    return `<button type="button" class="card q qb qb-bounty${urgent ? ' is-urgent' : ''}${locked ? ' is-locked' : ''}" data-quest="${q.id}" style="--qb-rib:${price.w}px">
      <span class="seal ${locked ? (urgent ? 'red' : 'brown') : seal.tone} qb-seal" aria-hidden="true">${seal.html}</span>
      ${locked ? `<span class="qb-lockbadge" aria-hidden="true">${ico('lock', 15) || '🔒'}</span><span class="qsr">ยังรับไม่ได้ · </span>` : ''}
      ${price.html}
      <span class="qb-top">
        ${urgent ? `<span class="tag qb-urgent">${ic('flame', 14, '🔥')} ด่วน · ${mins} นาที</span>` : ''}
        <span class="tag" style="background:${c.bg};color:${c.fg}">${c.label}</span>
        ${q.rank !== 'F' ? `<span class="rank">ขั้น ${esc(q.rank)}</span>` : ''}
        ${q.instant && q.status === 'open' ? `<span class="tag qb-instant">${ic('bolt', 14, '⚡')} รับได้ทันที</span>` : ''}
        ${ctx !== 'board' ? `<span class="qb-st st-${st}">${esc(q.dispute_open ? 'มีข้อพิพาท' : QSTATUS[q.status])}</span>` : ''}
      </span>
      <h3>${esc(q.title)}</h3>
      <span class="qb-meta">${meta.map((m) => `<span>${m}</span>`).join('')}</span>
      ${q.reward_card ? `<span class="tag qb-card">${ic('scroll', 14, '🎴')} รางวัลการ์ด${card ? ' · ' + esc(card.name) : ''}</span>` : ''}
      <span class="qb-foot">
        <span class="qb-exp num">+${num(q.reward_exp)} EXP</span>
        ${btn}
      </span>
    </button>`;
  }
  // One empty/loading/error look everywhere on the board, "my quests" and the quest sheet.
  const emptyBox = (title, sub, post, em, extra) => `<div class="empty qb-empty frame light"><div class="qb-empty-ico seal brown" aria-hidden="true">${em || ico('scroll', 24) || '📜'}</div><b>${title}</b>${sub ? `<span class="small">${sub}</span>` : ''}${post ? '<button type="button" class="btn primary" data-post>+ โพสต์เควสต์แรก</button>' : ''}${extra || ''}</div>`;
  const list = (items, ctx, empty) => items.length ? items.map((q) => questCard(q, ctx)).join('') : (typeof empty === 'string' ? (empty ? emptyBox(empty, '', false) : '') : emptyBox(...empty));

  /* ---------- board ---------- */
  let onlyUrgent = false;
  function nearFilter(items) {
    if (!(S.near && S.myPos)) return items;
    return items.filter((q) => q.remote || (q.approx_lat != null && distanceKm(S.myPos, { lat: +q.approx_lat, lng: +q.approx_lng }) <= 15));
  }
  function boardItems() {
    let items = nearFilter(S.board.filter((q) => S.cat === 'all' || q.category === S.cat));
    if (onlyUrgent) items = items.filter((q) => urgentLeft(q) > 0);
    const dist = (q) => q.remote || q.approx_lat == null || !S.myPos ? 9999 : distanceKm(S.myPos, { lat: +q.approx_lat, lng: +q.approx_lng });
    return items.sort((a, b) => (urgentLeft(b) > 0) - (urgentLeft(a) > 0) || (S.near ? dist(a) - dist(b) : 0) || new Date(b.created_at) - new Date(a.created_at));
  }
  // One row of chips: map · near · urgent | categories (the old list/map + near row is hidden).
  const chipsRow = $('catFilters');
  const oldRow = $('nearBtn') && $('nearBtn').parentElement;
  if (oldRow && oldRow !== chipsRow.parentElement && oldRow.contains(document.querySelector('[data-view]'))) oldRow.classList.add('hidden');
  chipsRow.classList.add('qb-chips'); chipsRow.setAttribute('role', 'toolbar'); chipsRow.setAttribute('aria-label', 'ตัวกรองเควสต์');
  // Edge fades only on the side that has more chips hidden, so a cut-off chip reads as "scroll for more".
  function chipFades() {
    const max = chipsRow.scrollWidth - chipsRow.clientWidth;
    chipsRow.classList.toggle('fade-l', chipsRow.scrollLeft > 4);
    chipsRow.classList.toggle('fade-r', max > 4 && chipsRow.scrollLeft < max - 4);
  }
  // Bring the chosen category chip fully into view (sideways only: never scrolls the page).
  let chipFocus = null;
  function showActiveChip() {
    const b = chipsRow.querySelector('[data-cat][aria-pressed="true"]'); if (!b || !chipsRow.clientWidth) return;
    const pad = 36, r = b.getBoundingClientRect(), box = chipsRow.getBoundingClientRect();
    let to = null;
    if (r.left < box.left + pad) to = chipsRow.scrollLeft - (box.left + pad - r.left);
    else if (r.right > box.right - pad) to = chipsRow.scrollLeft + (r.right - (box.right - pad));
    if (to == null) return;
    const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    try { chipsRow.scrollTo({ left: Math.max(0, to), behavior: calm ? 'auto' : 'smooth' }); } catch (_) { chipsRow.scrollLeft = Math.max(0, to); }
  }
  chipsRow.addEventListener('scroll', chipFades, { passive: true });
  window.addEventListener('resize', chipFades);
  // Board states before the first load and after a failed load (same look as the empty board).
  let boardState = 'loading';
  const skeletonCards = '<div class="qb-skel" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div><span class="qsr">กำลังโหลดเควสต์</span></div>';
  if (!$('boardList').innerHTML.trim()) $('boardList').innerHTML = skeletonCards;
  function renderBoard() {
    const base = nearFilter(S.board);
    const count = (k) => base.filter((q) => k === 'all' || q.category === k).length;
    const nUrgent = base.filter((q) => urgentLeft(q) > 0).length;
    const cats = ['all', ...Object.keys(CATS).filter((k) => k !== 'family')];
    const chip = (attrs, pressed, label, extra) => `<button type="button" class="pill qb-chip${extra || ''}" ${attrs} aria-pressed="${!!pressed}">${label}</button>`;
    // 'ทั้งหมด' first (always on screen, also clears the urgent filter), then view tools, then the categories
    const left = chipsRow.scrollLeft;
    chipsRow.innerHTML = chip('data-cat="all"', S.cat === 'all' && !onlyUrgent, `ทั้งหมด <span class="qb-n">${count('all')}</span>`)
      + chip('data-f="map"', S.view === 'map', ic('map', 18, '🗺') + ' แผนที่')
      + chip('data-f="near"', S.near, ic('pin', 18, '📍') + ' ใกล้ฉัน')
      + (nUrgent || onlyUrgent ? chip('data-f="urgent"', onlyUrgent, `${ic('flame', 18, '🔥')} ด่วน <span class="qb-n">${nUrgent}</span>`, ' hot') : '')
      + '<span class="qb-sep" aria-hidden="true"></span>'
      + cats.slice(1).map((k) => { const n = count(k); return !n && S.cat !== k ? '' : chip(`data-cat="${k}"`, S.cat === k, `${CATS[k].label} <span class="qb-n">${n}</span>`); }).join('');
    chipsRow.scrollLeft = left; // a realtime redraw must not jump the row back to the start
    if (chipFocus !== S.cat) { chipFocus = S.cat; requestAnimationFrame(showActiveChip); }
    requestAnimationFrame(chipFades);
    if ($('nearBtn')) $('nearBtn').setAttribute('aria-pressed', S.near);
    document.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.view === S.view));
    const items = boardItems();
    const empty = onlyUrgent ? ['ตอนนี้ไม่มีเควสต์ด่วน', 'ปิดตัวกรอง "ด่วน" เพื่อดูเควสต์ทั้งหมด', false]
      : S.near ? ['ยังไม่มีเควสต์ใกล้คุณ (15 กม.)', 'ลองปิด "ใกล้ฉัน" หรือโพสต์เควสต์แรกในย่านนี้', true]
        : S.cat !== 'all' ? ['ยังไม่มีเควสต์ในหมวดนี้', 'ลองหมวดอื่น หรือโพสต์เควสต์แรกเลย', true]
          : ['ยังไม่มีเควสต์ใกล้คุณ', 'ลองโพสต์เควสต์แรก — คนแถวนี้จะเห็นบนกระดาน', true];
    $('boardList').innerHTML = boardState === 'loading' && !S.board.length ? skeletonCards
      : boardState === 'error' && !S.board.length ? emptyBox('โหลดกระดานเควสต์ไม่ได้', 'เช็กอินเทอร์เน็ตแล้วลองอีกครั้ง', false, ic('warn', 24, '⚠️'), '<button type="button" class="btn primary" data-qreload>ลองอีกครั้ง</button>')
        : list(items, 'board', empty);
    $('boardList').classList.toggle('hidden', S.view === 'map');
    $('radar').classList.toggle('hidden', S.view !== 'map');
    if (S.view === 'map') drawRadar(items);
  }
  function mineSection(title, items, ctx, empty, hot) {
    return `<div class="section qb-sec${hot ? ' hot' : ''}"><h2>${title}${items.length ? ` <span class="qb-n">${items.length}</span>` : ''}</h2><div class="grid">${list(items, ctx, empty)}</div></div>`;
  }
  function renderMine() {
    const m = S.mine, me = S.user && S.user.id;
    // things waiting on ME first (pay, confirm, choose), so nothing gets forgotten
    const todo = m.posted.filter((q) => !q.dispute_open && (q.status === 'submitted' || (q.status === 'open' && q.applicant_count > 0)));
    const posted = m.posted.filter((q) => !todo.includes(q));
    const payMine = m.pay.filter((q) => (q.poster_id === me && q.payment_status !== 'paid') || (q.worker_id === me && q.payment_status === 'paid'));
    const payWait = m.pay.filter((q) => !payMine.includes(q));
    const nothing = !m.pay.length && !m.working.length && !m.applied.length && !m.posted.length && !m.history.length;
    $('qsub-mine').innerHTML = `<div style="margin-top:14px"></div>
      ${nothing ? emptyBox('ยังไม่มีงานของคุณ', 'รับเควสต์จากกระดาน หรือโพสต์งานให้คนอื่นช่วย', true) + '<div class="row" style="justify-content:center;margin:12px 0 22px"><button type="button" class="btn sec" data-goboard>ไปกระดานเควสต์</button></div>' : ''}
      ${payMine.length || todo.length ? mineSection(ic('bolt', 18, '⚡') + ' ถึงตาคุณ', [...payMine, ...todo], 'todo', '', true) : ''}
      ${m.working.length || !nothing ? mineSection('งานที่กำลังทำ', m.working, 'working', ['ยังไม่มีงานที่กำลังทำ', 'สมัครเควสต์บนกระดานแล้วรอผู้โพสต์เลือก', false]) : ''}
      ${payWait.length ? mineSection('ค่าจ้างที่รออีกฝ่าย', payWait, 'pay', '') : ''}
      ${m.applied.length ? mineSection('สมัครไว้ · รอผู้โพสต์เลือก', m.applied, 'applied', '') : ''}
      ${posted.length || !nothing ? mineSection('เควสต์ที่ฉันโพสต์', posted, 'posted', todo.length ? 'เควสต์ที่โพสต์อยู่ด้านบน (ถึงตาคุณ)' : ['ยังไม่ได้โพสต์เควสต์', 'มีงานให้คนช่วย? โพสต์ได้ในไม่กี่วินาที', true]) : ''}
      ${m.history.length ? mineSection('ประวัติล่าสุด', m.history, 'history', '') : ''}`;
  }
  renderers.push(renderBoard, renderMine);

  chipsRow.onclick = async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.cat) { S.cat = b.dataset.cat; if (S.cat === 'all') onlyUrgent = false; return renderBoard(); }
    const f = b.dataset.f;
    if (f === 'map') { S.view = S.view === 'map' ? 'list' : 'map'; return renderBoard(); }
    if (f === 'urgent') { onlyUrgent = !onlyUrgent; return renderBoard(); }
    if (f === 'near') {
      if (!S.near) { busy(b, true); try { S.myPos = await geolocate(); } catch (e) { busy(b, false); return toast(e.message, true); } }
      S.near = !S.near; renderBoard();
    }
  };
  // the original (now hidden) controls still work if anything else uses them
  document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => { S.view = b.dataset.view; renderBoard(); }; });
  if ($('nearBtn')) $('nearBtn').onclick = async () => {
    if (!S.near) { try { S.myPos = await geolocate(); } catch (e) { return toast(e.message, true); } }
    S.near = !S.near; renderBoard();
  };
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-quest]'); if (b) return openQuestSheet(b.dataset.quest);
    if (ev.target.closest('[data-post]')) return openPost();
    if (ev.target.closest('[data-goboard]')) { if (ev.target.closest('[data-close]')) { closeSheet(); App.setTab('board'); } App.setQsub('board'); }
    const rl = ev.target.closest('[data-qreload]');
    if (rl) { busy(rl, true); boardState = 'loading'; renderBoard(); refresh(['quests']); }
  });

  /* ---------- radar (OpenStreetMap via Leaflet, no paid API) ---------- */
  let L = null, map = null, layer = null;
  function loadLeaflet() {
    if (L) return Promise.resolve(L);
    return new Promise((res, rej) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
      s.onload = () => { L = window.L; res(L); }; s.onerror = () => rej(new Error('โหลดแผนที่ไม่ได้')); document.head.appendChild(s);
    });
  }
  async function drawRadar(items) {
    try { await loadLeaflet(); } catch (e) { $('radar').innerHTML = emptyBox('โหลดแผนที่ไม่ได้', 'ใช้มุมมองรายการแทน หรือลองใหม่เมื่อเน็ตกลับมา', false, ic('map', 24, '🗺')); return; }
    if (!map) {
      map = L.map('radar', { zoomControl: true }).setView(S.myPos ? [S.myPos.lat, S.myPos.lng] : [13.7563, 100.5018], 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
      layer = L.layerGroup().addTo(map);
    }
    setTimeout(() => map.invalidateSize(), 50);
    layer.clearLayers();
    if (S.myPos) L.circleMarker([S.myPos.lat, S.myPos.lng], { radius: 8, color: '#1f6f6b', fillColor: '#1f6f6b', fillOpacity: 0.9 }).addTo(layer).bindTooltip('คุณอยู่ที่นี่');
    const pts = [];
    items.filter((q) => q.approx_lat != null).forEach((q) => {
      const ll = [+q.approx_lat, +q.approx_lng]; pts.push(ll);
      const urgent = urgentLeft(q) > 0;
      // Approximate area only (about 1 km); the exact pin is shown to the chosen worker.
      L.circle(ll, { radius: 600, color: urgent ? '#b3261e' : '#8a5a0b', fillColor: urgent ? '#b3261e' : '#e8b13a', fillOpacity: 0.25, weight: 2 })
        .addTo(layer).bindPopup(`<b>${esc(q.title)}</b><br>${payOf(q)} · ขั้น ${esc(q.rank)}<br><a href="#quest-${q.id}">ดูรายละเอียด</a>`);
    });
    if (pts.length && !S.myPos) map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 });
  }

  /* ---------- post a quest ---------- */
  // Draft lives in memory + sessionStorage, so closing the sheet, a re-render or a reload never loses what was typed.
  const DPRE = 'rlq_post_draft';
  const DKEY = () => DPRE + ':' + (S.user ? S.user.id : '');
  let draft = null, draftUid = null;
  function wipeDrafts(keepUid) {
    try { Object.keys(sessionStorage).filter((k) => k.startsWith(DPRE) && k !== DPRE + ':' + keepUid).forEach((k) => sessionStorage.removeItem(k)); } catch (_) { /* ignore */ }
  }
  try { sb.auth.onAuthStateChange((_evt, session) => { const uid = session && session.user ? session.user.id : null; if (uid !== draftUid) { draft = null; draftUid = uid; wipeDrafts(uid); } }); } catch (_) { /* ignore */ }
  function loadDraft() {
    const uid = S.user ? S.user.id : null;
    if (uid !== draftUid) { draft = null; draftUid = uid; wipeDrafts(uid); }
    if (draft) return draft;
    try { draft = JSON.parse(sessionStorage.getItem(DKEY()) || 'null'); } catch (_) { draft = null; }
    return (draft = draft && typeof draft === 'object' ? draft : {});
  }
  function saveDraft() { try { sessionStorage.setItem(DKEY(), JSON.stringify(draft || {})); } catch (_) { /* private mode: memory only */ } }
  function clearDraft() { draft = {}; try { sessionStorage.removeItem(DKEY()); } catch (_) { /* ignore */ } }
  const PRESETS = [100, 200, 300, 500, 1000];

  function postForm(d) {
    const occs = S.occupations, v = (k, def) => esc(d[k] != null ? d[k] : (def != null ? def : ''));
    const stock = Object.entries(S.assocStock || {}).filter(([, n]) => n > 0);
    const where = d.where || 'here';
    return `<form id="postForm" class="stack qp" novalidate>
      <label class="f">ชื่องาน · ต้องการให้ช่วยอะไร?<input name="title" required minlength="4" maxlength="120" placeholder="เช่น ส่งเอกสารด่วนไปสีลม" value="${v('title')}" aria-describedby="err-title"></label>
      <span class="qp-err" id="err-title" role="alert"></span>
      <label class="f">อาชีพที่ต้องการ<select name="cat" aria-describedby="qpCatHint"><option value="general">ทั่วไป (ใครก็รับได้)</option>${occs.map((o) => `<option value="${esc(o.id)}"${d.cat === o.id ? ' selected' : ''}>${esc(o.label)}${o.license_required ? ' · ต้องมีใบอนุญาต' : ''}</option>`).join('')}</select></label>
      <span class="small muted qp-hint" id="qpCatHint">ทั่วไป = ใครก็รับได้ที่ยืนยันตัวตนแล้ว · เลือกอาชีพแล้วตั้งขั้นต่ำได้ใน "ตั้งค่าเพิ่มเติม"</span>

      <div class="stack qp-box">
        <label class="f">ค่าจ้าง (บาท) — คุณจ่ายให้ผู้รับงานเองเมื่องานเสร็จ<input name="wage" type="number" min="1" max="100000" step="1" required inputmode="numeric" placeholder="เช่น 300" value="${v('wage')}" aria-describedby="err-wage qpRate"></label>
        <div class="qp-presets" role="group" aria-label="ค่าจ้างแนะนำ">${PRESETS.map((n) => `<button type="button" class="pill qb-chip" data-wage="${n}" aria-pressed="${String(Number(d.wage) === n)}">฿${num(n)}</button>`).join('')}</div>
        <span class="small muted" id="qpRate"></span>
        <span class="qp-err" id="err-wage" role="alert"></span>
      </div>

      <fieldset class="qp-box stack"><legend>ทำงานที่ไหน?</legend>
        <div class="qp-where" role="group" aria-label="ตำแหน่งงาน">
          <button type="button" class="pill qb-chip" data-where="here" aria-pressed="${where === 'here'}">${ic('pin', 18, '📍')} ที่นี่</button>
          <button type="button" class="pill qb-chip" data-where="link" aria-pressed="${where === 'link'}">${ic('link', 18, '🔗')} ลิงก์แผนที่</button>
          <button type="button" class="pill qb-chip" data-where="remote" aria-pressed="${where === 'remote'}">${ic('online', 18, '💻')} ออนไลน์</button>
        </div>
        <div id="qpHere" class="stack"><button class="btn action" type="button" id="useHere">ปักหมุดตำแหน่งปัจจุบัน</button></div>
        <label class="f" id="qpLink">ลิงก์ Google Maps หรือ "ละติจูด, ลองจิจูด"<input name="maps" placeholder="https://maps.google.com/... หรือ 13.7563, 100.5018" value="${v('maps')}" autocomplete="off"></label>
        <label class="f" id="qpAddr">ที่อยู่/จุดสังเกต (เห็นเฉพาะผู้รับงานที่คุณเลือก)<input name="addr" maxlength="300" placeholder="เช่น ตึก A ชั้น 3 หน้าลิฟต์" value="${v('addr')}"></label>
        <span class="small qp-ok" id="locMsg" aria-live="polite"></span>
        <span class="qp-err" id="err-where" role="alert"></span>
      </fieldset>

      <details class="qp-more" data-k="adv" ${d.adv ? 'open' : ''}><summary>ตั้งค่าเพิ่มเติม <span class="small muted">รายละเอียด · ขั้นต่ำ · เวลา · ด่วน</span></summary>
        <div class="stack" style="margin-top:10px">
          <label class="f">รายละเอียด<textarea name="desc" rows="3" maxlength="2000" placeholder="บอกสิ่งที่ต้องทำ เครื่องมือที่ต้องใช้ จุดนัดพบ">${v('desc')}</textarea></label>
          <div class="form2">
            <label class="f">ขั้นต่ำของผู้รับ<select name="rank">${RANKS.slice(0, 6).map((r) => `<option value="${r}"${d.rank === r ? ' selected' : ''}>${r} · ${RANK_LABEL[r]}</option>`).join('')}</select></label>
            <label class="f">วิธีจ่ายค่าจ้าง<select name="paym">${Object.entries({ either: 'พร้อมเพย์หรือเงินสด', promptpay: 'โอนพร้อมเพย์', cash: 'เงินสดหน้างาน' }).map(([k, t]) => `<option value="${k}"${d.paym === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
            <label class="f">เวลาทำโดยประมาณ (นาที)<input name="est" type="number" min="10" max="10080" step="5" value="${v('est', 60)}" inputmode="numeric" aria-describedby="err-est"><span class="qp-err" id="err-est" role="alert"></span></label>
            <label class="f">ต้องเสร็จภายใน (ไม่บังคับ)<input name="due" type="datetime-local" value="${v('due')}" aria-describedby="err-due"><span class="qp-err" id="err-due" role="alert"></span></label>
            <label class="f">ด่วน · ภายในกี่นาที (ไม่บังคับ)<input name="urgent" type="number" min="10" max="1440" step="5" inputmode="numeric" placeholder="เช่น 60" value="${v('urgent')}" aria-describedby="err-urgent"><span class="qp-err" id="err-urgent" role="alert"></span></label>
          </div>
          ${stock.length ? `<label class="f">รางวัลเพิ่มเติม: การ์ดสมาคม (ไม่บังคับ — ล็อกจากสต็อกของคุณ 1 ใบ)<select name="rcard"><option value="">ไม่ให้การ์ด</option>${stock.map(([id, n]) => `<option value="${esc(id)}"${d.rcard === id ? ' selected' : ''}>${esc(((S.cards || []).find((x) => x.id === id) || {}).name || id)} (เหลือ ${n})</option>`).join('')}</select></label>` : ''}
          <label class="row small qp-check"><input type="checkbox" name="instant" ${d.instant ? 'checked' : ''}> ${ic('bolt', 16, '⚡')} รับงานทันที — คนแรกที่ผ่านเงื่อนไขได้งานเลย (ไม่ต้องเลือกผู้สมัคร)</label>
        </div>
      </details>

      <div class="qp-fee frame" id="qpFee" aria-live="polite"></div>
      <p class="small muted" id="postNote" style="margin:0"></p>
      <div class="qs-dock"><button class="btn primary qs-main" type="submit" id="postSubmit">โพสต์เควสต์</button></div>
    </form>`;
  }

  function openPost() {
    if (S.profile.kyc_status !== 'verified') { toast('ต้องยืนยันตัวตนก่อนโพสต์งาน', true); return App.openKyc(); }
    const d = loadDraft();
    openSheet('โพสต์เควสต์ใหม่', postForm(d));
    const f = $('postForm'), E = f.elements;
    let pos = d.pos && typeof d.pos.lat === 'number' ? d.pos : null;
    const where = () => d.where || 'here';
    const fee = () => Number(S.settings.post_fee_gold || 10) + (E.urgent.value ? Number(S.settings.urgent_fee_gold || 20) : 0);
    const err = (k, msg) => { const e = $('err-' + k); if (e) e.textContent = msg || ''; const inp = E[k]; if (inp && inp.setAttribute) inp.setAttribute('aria-invalid', msg ? 'true' : 'false'); };

    const note = () => {
      const r = Number(E.wage.value || 0), th = Number(S.settings.review_reward_threshold || 5000), g = Number(S.wallet.gold), fe = fee(), left = g - fe;
      const hr = r * 60 / Math.max(10, Number(E.est.value || 60)), minw = Number(S.settings.career_min_wage_hour || 40);
      $('qpRate').textContent = r > 0 ? `≈ ${baht(Math.round(hr))}/ชม. (งาน ${hours(Number(E.est.value || 60))})` : '';
      $('qpFee').innerHTML = `<span class="qp-fee-row"><span>ค่าลงประกาศ${E.urgent.value ? ' (รวมค่าด่วน)' : ''}</span><b class="gold"><span class="coin-ico g" aria-hidden="true">G</span>${num(fe)}</b></span>
        <span class="qp-fee-row"><span>Gold ของคุณ</span><b>${num(g)} G</b></span>
        <span class="qp-fee-row ${left < 0 ? 'bad' : ''}"><span>เหลือหลังโพสต์</span><b>${left < 0 ? 'ไม่พอ' : num(left) + ' G'}</b></span>
        ${left < 0 ? '<button type="button" class="btn sec" data-wallet>เติม Gold ที่กระเป๋า</button>' : ''}`;
      $('postNote').innerHTML = (r >= th ? `ค่าจ้างตั้งแต่ ${baht(th)} ต้องรอผู้ตรวจอนุมัติก่อนขึ้นกระดาน<br>` : '')
        + (r > 0 && hr < minw ? `ค่าจ้างต่ำกว่า ${baht(minw)}/ชม. — งานนี้จะไม่นับเข้าประวัติอาชีพของผู้รับงาน<br>` : '')
        + 'แอปไม่ถือเงินค่าจ้าง เมื่องานเสร็จคุณโอนพร้อมเพย์หรือจ่ายเงินสดให้ผู้รับงานโดยตรง · บนกระดานแสดงแค่ย่านโดยประมาณ (~1 กม.)';
      $('postSubmit').textContent = left < 0 ? 'Gold ไม่พอจ่ายค่าลงประกาศ' : `โพสต์เควสต์ · ${num(fe)} G`;
      $('postSubmit').disabled = left < 0;
      f.querySelectorAll('[data-wage]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.wage) === r)));
    };
    const locMsg = () => { $('locMsg').textContent = pos ? `✓ ปักหมุดแล้ว ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}${pos.acc ? ` (แม่นยำ ~${Math.round(pos.acc)} ม.)` : ''}` : ''; };
    const sync = () => {
      const w = where();
      f.querySelectorAll('[data-where]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.where === w)));
      $('qpHere').classList.toggle('hidden', w !== 'here'); $('qpLink').classList.toggle('hidden', w !== 'link');
      $('qpAddr').classList.toggle('hidden', w === 'remote'); $('locMsg').classList.toggle('hidden', w === 'remote');
      $('useHere').textContent = pos && w === 'here' ? 'ปักหมุดใหม่อีกครั้ง' : 'ปักหมุดตำแหน่งปัจจุบัน';
      E.rank.disabled = E.cat.value === 'general'; if (E.cat.value === 'general') E.rank.value = 'F';
    };
    const store = () => {
      ['title', 'wage', 'desc', 'cat', 'rank', 'paym', 'est', 'due', 'urgent', 'maps', 'addr'].forEach((k) => { if (E[k]) d[k] = E[k].value; });
      if (E.rcard) d.rcard = E.rcard.value; d.instant = E.instant.checked; d.pos = pos; d.adv = f.querySelector('details.qp-more').open;
      saveDraft();
    };
    f.addEventListener('input', (ev) => {
      if (ev.target.name === 'maps') {
        const p = parseMapsLink(E.maps.value); pos = p || null; // an unreadable link must not keep the old pin
        locMsg(); if (!p && E.maps.value) $('locMsg').textContent = 'อ่านพิกัดจากลิงก์นี้ไม่ได้ — ลิงก์ย่อ (maps.app.goo.gl) ให้เปิดก่อนแล้วคัดลอกลิงก์เต็ม';
        if (p) err('where', '');
      }
      if (ev.target.name === 'title' && E.title.value.trim().length >= 4) err('title', '');
      if (ev.target.name === 'wage' && Number(E.wage.value) >= 1) err('wage', '');
      if (ev.target.name === 'est' && Number(E.est.value) >= 10 && Number(E.est.value) <= 10080) err('est', '');
      if (ev.target.name === 'urgent' && (!E.urgent.value || (Number(E.urgent.value) >= 10 && Number(E.urgent.value) <= 1440))) err('urgent', '');
      note(); store();
    });
    f.addEventListener('change', (ev) => { if (ev.target.name === 'due') err('due', ''); sync(); note(); store(); });
    try { const t = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); E.due.min = t.toISOString().slice(0, 16); } catch (_) { /* ignore */ }
    f.querySelector('details.qp-more').addEventListener('toggle', store);
    f.addEventListener('click', async (ev) => {
      const wb = ev.target.closest('[data-wage]');
      if (wb) { E.wage.value = wb.dataset.wage; err('wage', ''); note(); store(); return; }
      const wh = ev.target.closest('[data-where]');
      if (wh) {
        d.where = wh.dataset.where; err('where', ''); sync(); store();
        if (d.where === 'here' && !pos) $('useHere').click();
        if (d.where === 'link') E.maps.focus();
        return;
      }
      if (ev.target.closest('[data-wallet]')) { store(); closeSheet(); App.setTab('wallet'); }
    });
    $('useHere').onclick = async () => {
      const b = $('useHere'); busy(b, true);
      try { pos = await geolocate(); E.maps.value = pos.lat.toFixed(6) + ', ' + pos.lng.toFixed(6); err('where', ''); locMsg(); store(); }
      catch (e) { err('where', e.message + ' — หรือเลือก "ลิงก์แผนที่" แทน'); }
      finally { if (b.isConnected) { busy(b, false); sync(); } }
    };
    sync(); note(); locMsg();

    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const remote = where() === 'remote', title = E.title.value.trim(), wage = Number(E.wage.value);
      let first = null;
      const bad = (k, msg, el) => { err(k, msg); if (!first) first = el; };
      if (title.length < 4) bad('title', 'ตั้งชื่องานอย่างน้อย 4 ตัวอักษร', E.title); else err('title', '');
      if (!(wage >= 1 && wage <= 100000)) bad('wage', 'ใส่ค่าจ้าง 1–100,000 บาท (แตะปุ่มด้านบนเพื่อเลือกเร็ว)', E.wage); else err('wage', '');
      if (!remote && !pos) bad('where', 'ปักหมุดตำแหน่งงานก่อน หรือเลือก "ออนไลน์"', f.querySelector('[data-where="here"]')); else err('where', '');
      const valid = (o) => o && isFinite(o.lat) && isFinite(o.lng) && Math.abs(o.lat) <= 90 && Math.abs(o.lng) <= 180;
      if (!remote && pos && !valid(pos)) { pos = null; bad('where', 'พิกัดไม่ถูกต้อง — ปักหมุดใหม่อีกครั้ง', f.querySelector('[data-where="here"]')); }
      if (!remote && where() === 'link' && !parseMapsLink(E.maps.value)) { pos = null; bad('where', 'อ่านพิกัดจากลิงก์ไม่ได้ — วางลิงก์ Google Maps แบบเต็ม หรือ "ละติจูด, ลองจิจูด"', E.maps); }
      if (E.due.value && !(new Date(E.due.value) > Date.now())) { f.querySelector('details.qp-more').open = true; bad('due', 'กำหนดส่งต้องเป็นเวลาในอนาคต', E.due); } else err('due', '');
      const est = Number(E.est.value || 60), urg = E.urgent.value ? Number(E.urgent.value) : null;
      // shown under the field itself (a toast could sit on top of the form)
      if (!(est >= 10 && est <= 10080)) { f.querySelector('details.qp-more').open = true; bad('est', 'เวลาทำต้องอยู่ระหว่าง 10 นาทีถึง 7 วัน (10–10,080 นาที)', E.est); } else err('est', '');
      if (urg != null && !(urg >= 10 && urg <= 1440)) { f.querySelector('details.qp-more').open = true; bad('urgent', 'ช่วงเวลาด่วนต้องอยู่ระหว่าง 10 นาทีถึง 24 ชม. (10–1,440 นาที)', E.urgent); } else err('urgent', '');
      if (first) { first.focus(); first.scrollIntoView && first.scrollIntoView({ block: 'center' }); return; }
      const fe = fee();
      const ok = await ask({ title: 'โพสต์เควสต์นี้?', body: `"${title}"\nค่าจ้าง ${baht(wage)} (จ่ายผู้รับงานเองเมื่อเสร็จ)\nค่าลงประกาศไม่คืนถ้ายกเลิกภายหลัง`, cost: { gold: fe }, ok: 'โพสต์เลย' });
      if (!ok || !f.isConnected) return;
      const btn = $('postSubmit'); busy(btn, true);
      let id = null;
      try {
        id = await rpc('post_quest_v2', {
          p_title: title, p_description: E.desc.value.trim() || null, p_category: E.cat.value, p_rank: E.rank.value,
          p_wage_baht: wage, p_pay_method: E.paym.value, p_est_minutes: est, p_due_at: E.due.value ? new Date(E.due.value).toISOString() : null,
          p_urgent_minutes: urg, p_instant: E.instant.checked, p_remote: remote,
          p_lat: remote ? null : pos.lat, p_lng: remote ? null : pos.lng, p_address: remote ? null : E.addr.value.trim() || null
        }, 'โพสต์เควสต์แล้ว! รอคนสมัครได้เลย');
        if (id && E.rcard && E.rcard.value) await rpc('attach_quest_card', { p_quest: id, p_card: E.rcard.value }, 'ตั้งการ์ดรางวัลแล้ว');
      } finally { if (btn.isConnected) busy(btn, false); }
      // on success the sheet closes (a second tap used to post twice); on failure the draft and button stay
      if (id) { clearDraft(); closeSheet(); App.setQsub('mine'); } else if (btn.isConnected) note();
    };
  }
  $('openPost').onclick = openPost;

  /* ---------- quest detail ---------- */
  async function loadDetail(id) {
    const [q, loc, apps, ses, msgs, dis, revs, elig, pay] = await Promise.all([
      sb.from('quests').select(QSEL).eq('id', id).maybeSingle(),
      sb.from('quest_locations').select('*').eq('quest_id', id).maybeSingle(),
      sb.from('quest_applications').select('worker_id,note,status,created_at,w:profiles!quest_applications_worker_id_fkey(' + PROF + ')').eq('quest_id', id).order('created_at'),
      sb.from('work_sessions').select('*').eq('quest_id', id).order('started_at'),
      sb.from('messages').select('*').eq('quest_id', id).order('created_at').limit(200),
      sb.from('disputes').select('*').eq('quest_id', id).order('created_at', { ascending: false }),
      sb.from('reviews').select('*').eq('quest_id', id),
      sb.rpc('quest_eligibility', { p_quest: id }),
      sb.rpc('payment_info', { p_quest: id })
    ]);
    if (q.error) throw q.error;
    return { q: q.data, loc: loc.data, apps: apps.data || [], ses: ses.data || [], msgs: msgs.data || [], dis: dis.data || [], revs: revs.data || [], elig: elig.data, pay: pay.error ? null : pay.data };
  }

  // Quests whose contract seal has already been stamped in this session (the stamp animates only the first time).
  const stamped = new Set();

  // Payoff banner after THIS player's own successful completion step — once per quest per player per session,
  // even if the sheet / board is redrawn again by realtime.
  const CEL_KEY = 'rlq_cel_quests', celMem = new Set();
  function celebrateQuest(q, gains) {
    if (!q || typeof App.celebrate !== 'function') return;
    const k = (S.user && S.user.id) + ':' + q.id;
    let seen = [];
    try { seen = JSON.parse(sessionStorage.getItem(CEL_KEY) || '[]'); if (!Array.isArray(seen)) seen = []; } catch (_) { seen = []; }
    if (celMem.has(k) || seen.includes(k)) return;
    celMem.add(k);
    try { seen.push(k); sessionStorage.setItem(CEL_KEY, JSON.stringify(seen.slice(-50))); } catch (_) { /* private mode: memory only */ }
    const t = String(q.title || '').trim(), sub = t.length > 60 ? t.slice(0, 58) + '…' : t; // celebrate() escapes it
    try { App.celebrate(Object.assign({ kind: 'quest', title: 'เควสต์สำเร็จ', sub }, gains || {})); } catch (e) { console.error(e); }
  }

  function workerCareerLine(p) { return p ? `Lv.${p.base_level} · ${rating(p.rating_sum, p.rating_count)}` : ''; }

  // Where the quest is in its life, and what THIS player should do next (one sentence), plus the one main button.
  function flowOf(D) {
    const q = D.q, me = S.user.id, isPoster = q.poster_id === me, isWorker = q.worker_id === me;
    const myApp = D.apps.find((a) => a.worker_id === me), open = D.ses.find((s) => !s.ended_at), P = D.pay;
    const step = { open: 1, in_progress: 2, submitted: 3, completed: 4 }[q.status] ?? 1;
    let next = '', turn = false, main = null, hint = '';
    if (q.dispute_open) next = 'มีข้อพิพาท — ทีมงานกำลังตรวจสอบ คุยหรือส่งหลักฐานเพิ่มได้ด้านล่าง';
    else if (q.status === 'cancelled') next = 'เควสต์นี้ถูกยกเลิกแล้ว';
    else if (q.status === 'suspended') next = 'เควสต์นี้ถูกระงับโดยทีมงาน';
    else if (q.status === 'open') {
      if (isPoster) {
        const n = D.apps.filter((a) => a.status === 'pending').length;
        turn = n > 0; next = n ? `มีผู้สมัคร ${n} คน — เลือกคนที่ใช่ด้านล่าง` : 'รอคนสมัคร — เราจะแจ้งเตือนทันทีที่มีคนสมัคร';
      } else if (myApp && myApp.status === 'pending') next = 'คุณสมัครแล้ว — รอผู้โพสต์เลือก เราจะแจ้งเตือนเมื่อได้งาน';
      else if (D.elig && D.elig.ok) {
        turn = true; next = q.instant ? 'กด "รับเควสต์" แล้วได้งานทันที จากนั้นไปหน้างานและเช็กอิน' : 'แนะนำตัวสั้น ๆ แล้วกด "สมัครงานนี้" รอผู้โพสต์เลือก';
        main = { submit: 'qsApply', cls: urgentLeft(q) > 0 ? 'urgent' : 'action', text: q.instant ? 'รับเควสต์' : 'สมัครงานนี้' };
      } else if (D.elig && D.elig.reason === 'identity not verified') { turn = true; next = 'ยืนยันตัวตนก่อน แล้วกลับมารับงานนี้ได้เลย'; main = { a: 'kyc', cls: 'primary', text: 'ยืนยันตัวตน' }; }
      else next = 'คุณยังรับงานนี้ไม่ได้ — ดูเหตุผลด้านล่าง';
    } else if (q.status === 'in_progress') {
      if (isWorker) {
        turn = true;
        if (open) { next = 'กำลังนับเวลา — ทำเสร็จแล้วกด "เช็กเอาต์"'; main = { a: 'checkout', cls: 'action', text: 'เช็กเอาต์ · หยุดนับเวลา' }; }
        else if (!D.ses.length) { next = q.remote ? 'กด "เริ่มทำงาน" เพื่อเริ่มนับเวลา' : 'ไปหน้างานแล้วกด "เช็กอิน" เพื่อเริ่มนับเวลา'; main = { a: 'checkin', cls: 'action', text: q.remote ? 'เริ่มทำงาน · เริ่มนับเวลา' : 'เช็กอินหน้างาน' }; if (!q.remote) hint = `ต้องอยู่ห่างหน้างานไม่เกิน ${num(S.settings.checkin_radius_m || 300)} ม.`; }
        else { next = 'งานเสร็จแล้ว? กด "ส่งงาน" ให้ผู้โพสต์ตรวจ'; main = { a: 'submit', cls: 'primary', text: 'ส่งงาน' }; }
      } else if (isPoster) next = `${nameOf(q.worker) || 'ผู้รับงาน'} กำลังทำงาน — รอให้ส่งงาน`;
      else next = 'มีคนรับงานนี้แล้ว';
    } else if (q.status === 'submitted') {
      if (isPoster) { turn = true; next = 'ผู้รับงานส่งงานแล้ว — ตรวจงานแล้วกด "ยืนยันงานเสร็จ"'; main = { a: 'confirm', cls: 'primary', text: 'ยืนยันงานเสร็จ' + (q.family_id ? ` · จ่าย ${num(q.reward_gold)} G` : '') }; }
      else if (isWorker) next = 'ส่งงานแล้ว — รอผู้โพสต์ตรวจและยืนยัน';
      else next = 'งานนี้ส่งแล้ว รอตรวจ';
    } else if (q.status === 'completed') {
      const mine = D.revs.find((r) => r.reviewer_id === me), closed = q.completed_at && Date.now() - new Date(q.completed_at) > 14 * 864e5;
      if (P && isPoster && ['due', 'unpaid_reported'].includes(P.status)) { turn = true; next = `จ่ายค่าจ้าง ${baht(P.amount)} ให้ผู้รับงาน แล้วกด "ฉันจ่ายค่าจ้างแล้ว"`; main = { a: 'paid', cls: 'primary', text: 'ฉันจ่ายค่าจ้างแล้ว' }; }
      else if (P && isWorker && P.status === 'paid') { turn = true; next = 'ผู้จ้างแจ้งว่าจ่ายแล้ว — ตรวจยอดแล้วกด "ได้รับเงินแล้ว"'; main = { a: 'received', cls: 'action', text: 'ได้รับเงินแล้ว' }; }
      else if (P && isWorker && ['due', 'unpaid_reported'].includes(P.status)) { next = 'รอผู้จ้างจ่ายค่าจ้าง — ได้เงินแล้วกด "ได้รับเงินแล้ว"'; main = { a: 'received', cls: 'action', text: 'ได้รับเงินแล้ว' }; }
      else if ((isPoster || isWorker) && !mine && !closed) { turn = true; next = 'เควสต์สำเร็จ! ให้ดาวอีกฝ่ายเพื่อปิดงาน'; main = { submit: 'qsReview', cls: 'primary', text: 'ส่งรีวิว' }; }
      else next = 'เควสต์สำเร็จ ✓';
    }
    return { step, next, turn, main, hint, isPoster, isWorker, myApp, open };
  }

  function stepper(D, F) {
    const q = D.q, names = ['โพสต์', 'รับงาน', 'ส่งงาน', 'ยืนยัน'], off = ['cancelled', 'suspended'].includes(q.status);
    return `<div class="qs-flow${off ? ' off' : ''}">
      <ol class="qs-steps" aria-label="ขั้นตอนเควสต์">${names.map((n, i) => {
        const st = off ? 'todo' : q.status === 'completed' || i < F.step ? 'done' : i === F.step ? 'now' : 'todo';
        return `<li class="${st}"${st === 'now' ? ' aria-current="step"' : ''}><i aria-hidden="true">${st === 'done' ? '✓' : i + 1}</i><span>${n}</span><span class="qsr">${st === 'done' ? ' (เสร็จแล้ว)' : st === 'now' ? ' (ขั้นตอนตอนนี้)' : ''}</span></li>`;
      }).join('')}</ol>
      <p class="qs-next${F.turn ? ' turn' : ''}"><span class="qs-who">${F.turn ? 'ตาคุณ' : 'สถานะ'}</span>${esc(F.next)}</p>
    </div>`;
  }

  function detailHtml(D) {
    const q = D.q, me = S.user.id, c = CATS[q.category] || CATS.general, F = flowOf(D);
    const { isPoster, isWorker, myApp, open } = F;
    const dispute = D.dis.find((d) => d.status === 'open');
    const mins = urgentLeft(q);
    const parts = [stepper(D, F)];

    // Key facts first (reward · where · when); everything else sits in "รายละเอียดเควสต์" below.
    const far = (pt) => S.myPos ? distanceKm(S.myPos, pt) : null;
    let where;
    if (q.remote) where = `<dd>${ic('online', 16, '💻')} ออนไลน์ — ไม่ต้องไปหน้างาน</dd>`;
    else if (D.loc) {
      const d = far(D.loc);
      where = `<dd>${D.loc.address ? esc(D.loc.address) : 'ปักหมุดไว้แล้ว'}${d != null ? ` <span class="qs-sub">· ห่าง ${d.toFixed(1)} กม.</span>` : ''}
        <span class="row qs-2 qs-nav"><a class="btn action" href="${navUrl(D.loc.lat, D.loc.lng)}" target="_blank" rel="noopener">นำทาง</a>
        <a class="btn sec" href="${mapsUrl(D.loc.lat, D.loc.lng)}" target="_blank" rel="noopener">ดูหมุด</a></span></dd>`;
    } else if (q.approx_lat != null) {
      const d = far({ lat: +q.approx_lat, lng: +q.approx_lng });
      where = `<dd>ย่านโดยประมาณ${d != null ? ` · ห่าง ~${d.toFixed(1)} กม.` : ''} <span class="qs-sub">ตำแหน่งจริงเปิดให้เมื่อได้งาน</span></dd>`;
    } else where = '<dd>ไม่ระบุ</dd>';
    // The key facts as a quest contract: reward · where · when, then both parties' signature lines (stamped when done).
    const done = q.status === 'completed', fresh = done && !stamped.has(q.id);
    if (done) stamped.add(q.id);
    const signee = q.worker ? `<b title="${esc(nameOf(q.worker))}">${esc(nameOf(q.worker))}</b>`
      : `<b class="qs-unsigned">${q.status === 'open' ? (q.instant ? 'คนแรกที่กดรับ' : 'รอผู้รับงาน') : '—'}</b>`;
    parts.push(`<div class="contract stack qs-info qs-contract${done ? ' is-done' : ''}">
      <div class="contract-title">สัญญาเควสต์</div>
      <div class="row">${mins > 0 ? `<span class="tag qb-urgent">${ic('flame', 14, '🔥')} ด่วน · ${mins} นาที</span>` : ''}
        <span class="tag" style="background:${c.bg};color:${c.fg}">${c.label}</span><span class="rank">ขั้น ${esc(q.rank)}</span>
        ${q.instant && q.status === 'open' ? `<span class="tag qb-instant">${ic('bolt', 14, '⚡')} รับได้ทันที</span>` : ''}
        <span class="qb-st st-${q.dispute_open ? 'dispute' : q.status}" style="margin-left:auto">${esc(q.dispute_open ? 'มีข้อพิพาท' : QSTATUS[q.status])}</span></div>
      <div class="qs-reward">${coin(q)}<b class="gold num">${q.family_id ? num(q.reward_gold) : num(q.wage_baht)}</b><span class="qb-unit">${q.family_id ? 'Gold' : 'บาท'}</span><span class="qb-exp num">+${num(q.reward_exp)} EXP</span></div>
      <dl class="qs-facts">
        <div><dt>${ic('pin', 16, '📍')} ที่ไหน</dt>${where}</div>
        <div><dt>${ic('calendar', 16, '📅')} เมื่อไร</dt><dd>${q.due_at ? 'ส่งภายใน ' + when(q.due_at) : 'ไม่กำหนดวันส่ง'} <span class="qs-sub">· ใช้เวลา ~${hours(q.est_minutes)}</span></dd></div>
      </dl>
      <div class="qs-signs">
        <div class="contract-sign"><span>ผู้ว่าจ้าง</span><b title="${esc(nameOf(q.poster))}">${esc(nameOf(q.poster)) || '—'}</b></div>
        <div class="contract-sign"><span>ผู้รับงาน</span>${signee}</div>
      </div>
      ${done ? `<span class="seal red qs-stamp${fresh ? ' fresh' : ''}" aria-hidden="true">${ico('check', 26) || '✓'}</span>` : ''}
    </div>`);

    // The rest of the quest info, folded (open by default for someone deciding whether to apply).
    const peek = !isPoster && !isWorker && q.status === 'open' && !!q.description;
    parts.push(`<details class="card qs-more qs-detail" data-k="info"${peek ? ' open' : ''}><summary>รายละเอียดเควสต์ <span class="small muted">${q.description ? 'งานที่ต้องทำ · ' : ''}ผู้โพสต์ · การจ่ายเงิน</span></summary>
      <div class="stack" style="margin-top:6px">
        ${q.description ? `<p class="qs-desc">${esc(q.description)}</p>` : ''}
        <dl class="kv">
          <div><dt>ผู้โพสต์</dt><dd>${esc(nameOf(q.poster))} <span class="small muted">${rating(q.poster && q.poster.poster_rating_sum, q.poster && q.poster.poster_rating_count)}</span></dd></div>
          <div><dt>ผู้รับงาน</dt><dd>${q.worker ? esc(nameOf(q.worker)) : q.instant ? 'คนแรกที่กดรับ' : q.applicant_count + ' คนสมัคร'}</dd></div>
          <div><dt>เวลาโดยประมาณ</dt><dd>${hours(q.est_minutes)}</dd></div>
          <div><dt>ส่งภายใน</dt><dd>${q.due_at ? when(q.due_at) : 'ไม่กำหนด'}</dd></div>
        </dl>
        ${D.loc ? `<span class="qs-fine">พิกัด ${D.loc.lat.toFixed(5)}, ${D.loc.lng.toFixed(5)}</span>` : ''}
        ${!q.remote && !D.loc && q.approx_lat != null ? `<a class="btn sec" href="${mapsUrl(q.approx_lat, q.approx_lng)}" target="_blank" rel="noopener" style="align-self:flex-start">ดูย่านบน Google Maps</a>` : ''}
        ${q.family_id ? '' : `<span class="qs-fine">จ่ายค่าจ้างโดยตรง: ${PAYM[q.pay_method] || ''} · แอปไม่ถือเงินค่าจ้าง</span>`}
      </div>
    </details>`);

    // Visitor or applicant.
    if (!isPoster && !isWorker && q.status === 'open') {
      if (myApp && myApp.status === 'pending') parts.push(`<div class="card stack"><b>✓ คุณสมัครงานนี้แล้ว</b><span class="small muted">รอผู้โพสต์เลือก — จะแจ้งเตือนเมื่อได้งาน</span><button class="btn sec" type="button" data-a="withdraw">ถอนใบสมัคร</button></div>`);
      else if (D.elig && D.elig.ok) parts.push(`<form class="card stack" data-form="apply" id="qsApply">
        ${q.instant ? `<b>${ic('bolt', 18, '⚡')} งานนี้รับได้ทันที</b><span class="small muted">กดแล้วได้งานเลย ไปหน้างานแล้วเช็กอินเพื่อเริ่มนับเวลา</span>`
          : '<label class="f">แนะนำตัวสั้น ๆ ให้ผู้โพสต์ (ไม่บังคับ)<input name="note" maxlength="300" placeholder="เช่น อยู่ใกล้ ไปถึงใน 20 นาที มีเครื่องมือครบ"></label>'}</form>`);
      else {
        const r = D.elig && D.elig.reason;
        const occ = S.occupations.find((o) => o.id === q.category);
        const why = { 'identity not verified': 'ต้องยืนยันตัวตนก่อนรับงาน', 'career rank too low': `งานนี้ต้องเป็น${occ ? occ.label : ''} ขั้น ${q.rank} (${RANK_LABEL[q.rank]}) ขึ้นไป`,
          'account banned': 'บัญชีของคุณถูกระงับชั่วคราว', 'family only': 'เฉพาะลูกในบ้านนี้' }[r] || App.errText({ message: r || 'ตรวจสิทธิ์รับงานไม่ได้ ลองใหม่อีกครั้ง' });
        parts.push(`<div class="card stack qs-warn"><b>${ic('lock', 18, '🔒')} ${esc(why)}</b>
          ${r === 'identity not verified' ? '<span class="small muted">ใช้บัตรประชาชนและรูปถ่ายคู่บัตร ตรวจไม่นาน</span>' : ''}
          ${r === 'career rank too low' ? `<span class="small muted">ขั้นของคุณในอาชีพนี้: ${myRankIn(q.category) || 'ยังไม่เริ่ม'} · เริ่มอาชีพหรือเทียบโอนประสบการณ์ได้ที่แท็บตัวละคร</span><a class="btn sec" href="#career">ไปหน้าอาชีพ</a>` : ''}</div>`);
      }
    }

    // Poster choosing among applicants.
    if (isPoster && q.status === 'open') {
      const pend = D.apps.filter((a) => a.status === 'pending');
      parts.push(`<div class="card stack" id="qsApps"><h3 class="ribbon-h qs-rh">ผู้สมัคร (${pend.length})</h3>${pend.length ? pend.map((a) => `<div class="tx qs-app">
        <div style="flex:1 1 180px;min-width:0"><b style="font-weight:600">${esc(nameOf(a.w))}</b> <span class="small muted">${workerCareerLine(a.w)}</span>
          ${a.note ? `<div class="small" style="color:var(--ink-soft)">“${esc(a.note)}”</div>` : ''}<div class="small muted">สมัคร ${ago(a.created_at)}</div></div>
        <button class="btn action" type="button" data-a="choose" data-w="${a.worker_id}" data-n="${esc(nameOf(a.w))}">เลือกคนนี้</button></div>`).join('') : '<span class="small muted">ยังไม่มีคนสมัคร — ระบบจะแจ้งเตือนเมื่อมีคนสมัคร</span>'}</div>`);
    }

    // Work sessions (check-in and out).
    if ((isWorker || isPoster) && q.worker_id) {
      const total = D.ses.reduce((s, x) => s + (x.minutes || 0), 0);
      const canWork = isWorker && q.status === 'in_progress' && !q.dispute_open;
      parts.push(`<div class="card stack"><div class="row between"><b>${ic('clock', 18, '⏱')} บันทึกเวลาทำงาน</b><span class="small muted">รวม ${hours(total)}</span></div>
        ${D.ses.length ? D.ses.map((s) => `<div class="tx"><div style="flex:1">${when(s.started_at)} → ${s.ended_at ? when(s.ended_at) : '<b style="color:var(--teal-ink)">กำลังทำ</b>'}</div>
          <span class="small muted">${s.ended_at ? hours(s.minutes) : ''}</span>${s.start_photo || s.end_photo ? `<button class="btn sec sm" type="button" data-a="photos" data-s="${s.id}">รูป</button>` : ''}</div>`).join('') : '<span class="small muted">ยังไม่ได้เช็กอิน</span>'}
        ${canWork ? `<label class="f">แนบรูปหน้างานตอนเช็กอิน/เอาต์ (ไม่บังคับ)<input type="file" accept="image/*" capture="environment" id="sesPhoto"></label>` : ''}
        ${canWork && !open && D.ses.length ? `<button class="btn sec" type="button" data-a="checkin">${q.remote ? 'เริ่มทำงานอีกรอบ' : 'เช็กอินอีกรอบ'}</button>` : ''}
      </div>`);
    }
    if (isWorker && q.status === 'submitted') parts.push(`<div class="card small">ส่งงานแล้ว — ถ้าผู้โพสต์ไม่ตอบ ระบบจะปิดงานให้อัตโนมัติ ${q.auto_release_at ? when(q.auto_release_at) : ''} แล้วผู้โพสต์ต้องจ่ายค่าจ้าง</div>`);
    if (isPoster && q.status === 'submitted' && !q.dispute_open) parts.push(`<div class="card small">ตรวจงานแล้วกดยืนยันด้านล่าง หรือเปิดข้อพิพาทถ้ามีปัญหา · ระบบจะปิดงานให้อัตโนมัติ ${q.auto_release_at ? when(q.auto_release_at) : ''}</div>`);

    // Wage paid straight from poster to worker.
    const P = D.pay, payAt = parts.length;
    if (P && P.status && P.status !== 'none' && (isPoster || isWorker)) {
      const amt = Number(P.amount || 0), canQR = isPoster && P.promptpay && q.pay_method !== 'cash';
      const late = q.completed_at && Date.now() - new Date(q.completed_at) > 864e5;
      parts.push(`<div class="card stack qs-pay" style="border:2px solid ${P.status === 'received' ? 'var(--teal-600)' : 'var(--gold-500)'}">
        <div class="row between"><b>ค่าจ้าง ${baht(amt)}</b><span class="small" style="font-weight:600">${PSTATUS[P.status] || ''}</span></div>
        ${isPoster && ['due', 'unpaid_reported'].includes(P.status) ? `
          ${canQR ? `<div class="stack" style="align-items:center;text-align:center"><div class="qr">${App.qrSvg(App.promptpayPayload(P.promptpay, amt))}</div>
            <span class="qs-fine">สแกนด้วยแอปธนาคาร · พร้อมเพย์ ${esc(P.promptpay.replace(/(\d{3})\d+(\d{3})/, '$1•••$2'))}${P.name_hint ? ' · ชื่อบัญชีควรเป็น <b>' + esc(P.name_hint) + '</b>' : ''}</span></div>`
            : `<span class="small">${q.pay_method === 'cash' ? 'จ่ายเงินสดให้ผู้รับงานโดยตรง' : 'ผู้รับงานยังไม่ได้ตั้งพร้อมเพย์ — จ่ายเงินสด หรือขอเลขในแชต'}</span>`}
          <span class="qs-fine">แอปไม่ได้รับหรือถือเงินค่าจ้าง ถ้าไม่จ่าย ผู้รับงานแจ้งทีมงานได้ และคุณจะโพสต์งานใหม่ไม่ได้</span>` : ''}
        ${isWorker && PAY_OPEN.includes(P.status) ? `
          <span class="small">${P.status === 'paid' ? 'ผู้จ้างแจ้งว่าจ่ายแล้ว ตรวจยอดในบัญชีหรือเงินสดแล้วกดยืนยันด้านล่าง' : 'รอผู้จ้างจ่ายให้คุณโดยตรง'}</span>
          ${P.status !== 'unpaid_reported' ? `<button class="btn sec" type="button" data-a="unpaid" ${late ? '' : 'disabled'}>ยังไม่ได้รับเงิน</button>` : ''}
          ${!late && P.status !== 'unpaid_reported' ? '<span class="qs-fine">แจ้งว่ายังไม่ได้รับได้หลังงานเสร็จ 24 ชม.</span>' : ''}` : ''}
        ${P.status === 'received' ? `<span class="qs-fine">ยืนยันรับเงินเมื่อ ${when(P.received_at)}</span>` : ''}
      </div>`);
    }

    // poster still has to pay: put the how-to-pay card (QR, amount) right under the stepper
    if (P && isPoster && ['due', 'unpaid_reported'].includes(P.status) && parts.length > payAt) parts.splice(1, 0, parts.splice(payAt, 1)[0]);

    // Disputes.
    if (dispute) parts.push(`<div class="card stack qs-warn"><b>ข้อพิพาท · รอทีมงานตัดสิน</b>
      <span class="small">${esc(dispute.reason)}</span><span class="small muted">เปิดเมื่อ ${when(dispute.created_at)} · หลักฐาน ${(dispute.evidence || []).length} ไฟล์</span>
      <label class="f">เพิ่มหลักฐาน (รูป/PDF)<input type="file" accept="image/*,application/pdf" id="evFile"></label><button class="btn sec" type="button" data-a="evidence" data-d="${dispute.id}">อัปโหลดหลักฐาน</button></div>`);
    D.dis.filter((d) => d.status === 'resolved').forEach((d) => parts.push(`<div class="card small"><b>ผลข้อพิพาท:</b> ผู้รับงานได้ ${d.worker_pct}% · ${esc(d.resolution_note || '')}</div>`));

    // Reviews.
    if (q.status === 'completed' && (isPoster || isWorker)) {
      const mine = D.revs.find((r) => r.reviewer_id === me), theirs = D.revs.find((r) => r.reviewer_id !== me);
      const closed = q.completed_at && Date.now() - new Date(q.completed_at) > 14 * 864e5;
      parts.push(`<div class="card stack"><b>${ic('star', 18, '⭐')} รีวิว</b>
        ${theirs ? `<span>${'★'.repeat(theirs.stars)}${'☆'.repeat(5 - theirs.stars)} <span class="small muted">จาก${isPoster ? 'ผู้รับงาน' : 'ผู้โพสต์'}</span></span>${theirs.comment ? `<span class="small">${esc(theirs.comment)}</span>` : ''}` : ''}
        ${mine ? `<span class="small muted">คุณให้ ${mine.stars} ดาวแล้ว</span>` : closed ? '<span class="small muted">เลยเวลารีวิว 14 วันแล้ว</span>' : `<form class="stack" data-form="review" id="qsReview">
          <div class="qs-stars" role="radiogroup" aria-label="ให้ดาว">${[1, 2, 3, 4, 5].map((n) => `<label class="qs-star"><input type="radio" name="stars" value="${n}" ${n === 5 ? 'checked' : ''}><span>${n} ★</span></label>`).join('')}</div>
          <label class="f">ความเห็น (ไม่บังคับ)<input name="comment" maxlength="500"></label>
          <span class="small muted">${isPoster ? 'รีวิวของคุณนับเข้าคะแนนอาชีพของผู้รับงาน ใช้เลื่อนขั้น' : 'รีวิวผู้โพสต์ช่วยให้คนอื่นเลือกงานได้ปลอดภัย'}</span></form>`}</div>`);
    }

    // Chat between the two parties (staff joins during a dispute).
    if ((isPoster || isWorker) && q.worker_id) {
      parts.push(`<div class="card stack"><b>${ic('chat', 18, '💬')} แชตงานนี้</b><div class="chat" id="chatBox">${D.msgs.length ? D.msgs.map((m) =>
        `<div class="msg ${m.is_staff ? 'staff' : m.sender_id === me ? 'me' : 'them'}">${m.is_staff ? '<b>ทีมงาน:</b> ' : ''}${esc(m.body)}<div class="small muted" style="${m.is_staff ? 'color:var(--on-wood-muted)' : ''}">${ago(m.created_at)}</div></div>`).join('')
        : '<span class="small muted center">เริ่มคุยกันได้เลย — ห้ามแชร์รหัส OTP หรือชวนจ่ายเงินนอกแอป</span>'}</div>
        ${['in_progress', 'submitted', 'completed'].includes(q.status) ? `<form class="row qs-chatf" data-form="chat"><input name="body" required maxlength="1000" autocomplete="off" placeholder="พิมพ์ข้อความ" aria-label="ข้อความ"><button class="btn action" type="submit">ส่ง</button></form>` : ''}</div>`);
    }

    // Less common / destructive actions, tucked away so the main path stays obvious.
    const more = [];
    if (isPoster && q.status === 'open') more.push(`<button class="btn sec" type="button" data-a="cancel">${q.family_id ? 'ยกเลิกเควสต์ (คืน Gold)' : 'ยกเลิกเควสต์'}</button>`);
    if (isPoster && q.status === 'in_progress' && !q.dispute_open) more.push(`<button class="btn sec" type="button" data-a="cancel">ยกเลิกงาน${q.due_at && new Date(q.due_at) < Date.now() ? ' (ผู้รับงานไม่มา/เลยกำหนด)' : ''}</button>`);
    if (isWorker && q.status === 'in_progress' && !q.dispute_open) more.push('<button class="btn sec" type="button" data-a="abandon">คืนงาน (ให้คนอื่นรับแทน)</button>');
    if (!isPoster && !isWorker && q.status === 'open') more.push('<button class="btn sec" type="button" data-a="report">รายงานเควสต์นี้</button>');
    if ((isPoster || isWorker) && ['in_progress', 'submitted'].includes(q.status) && !q.dispute_open) more.push(`<form class="stack" data-form="dispute"><b class="small">มีปัญหา? เปิดข้อพิพาท</b><label class="f">เล่าปัญหา<textarea name="reason" rows="3" required minlength="5" maxlength="1000"></textarea></label>
      <label class="f">แนบหลักฐาน (ไม่บังคับ)<input type="file" name="file" accept="image/*,application/pdf"></label>
      <span class="small muted">${q.family_id ? 'Gold ที่ล็อกไว้จะถูกพักไว้จนทีมงานตัดสิน' : 'ทีมงานจะช่วยตัดสิน'} · ทีมงานอ่านแชตได้</span><button class="btn danger" type="submit">เปิดข้อพิพาท</button></form>`);
    if (more.length) parts.push(`<details class="card qs-more" data-k="more"><summary>ตัวเลือกอื่น ๆ</summary><div class="stack" style="margin-top:10px">${more.join('')}</div></details>`);

    // Sticky main action at the bottom (thumb zone).
    const M = F.main;
    if (M) parts.push(`<div class="qs-dock">${F.hint ? `<span class="small muted">${esc(F.hint)}</span>` : ''}${M.submit
      ? `<button class="btn ${M.cls} qs-main" type="submit" form="${M.submit}">${esc(M.text)}</button>`
      : `<button class="btn ${M.cls} qs-main" type="button" data-a="${M.a}">${esc(M.text)}</button>`}</div>`);
    return '<div class="stack qs">' + parts.join('') + '</div>';
  }

  let current = null, lastHtml = '', jumpTop = false;
  async function openQuestSheet(id) {
    S.openQuest = id; lastHtml = '';
    // open first so the sheet gets its own history entry, then tag THAT entry with the quest link
    // (tagging the page entry made Back land on #quest-… and re-open the sheet forever)
    openSheet('กำลังโหลด…', '<div class="stack" aria-busy="true"><div class="skeleton" style="height:64px"></div><div class="skeleton" style="height:150px"></div><div class="skeleton"></div><span class="qsr">กำลังโหลดเควสต์</span></div>');
    if (location.hash !== '#quest-' + id) history.replaceState(history.state, '', '#quest-' + id);
    await refreshQuestSheet();
  }

  // Keep what the player typed / opened when the sheet is redrawn (realtime updates redraw it often).
  function keepState(root) {
    const vals = {};
    root.querySelectorAll('form[data-form] [name]').forEach((el) => {
      if (el.type === 'file') return;
      const k = el.form && el.form.dataset.form + ':' + el.name + (el.type === 'radio' ? ':' + el.value : '');
      if (k) vals[k] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value;
    });
    const a = document.activeElement, fk = a && root.contains(a) && a.form && a.name ? a.form.dataset.form + ':' + a.name : null;
    const det = [...root.querySelectorAll('details[data-k]')];
    return { vals, open: det.filter((d) => d.open).map((d) => d.dataset.k), seen: det.map((d) => d.dataset.k), fk, files: [...root.querySelectorAll('input[type=file]')].some((x) => x.files && x.files.length) };
  }
  function restoreState(root, st) {
    root.querySelectorAll('form[data-form] [name]').forEach((el) => {
      const k = el.form && el.form.dataset.form + ':' + el.name + (el.type === 'radio' ? ':' + el.value : '');
      if (!k || !(k in st.vals)) return;
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = st.vals[k]; else el.value = st.vals[k];
      if (k === st.fk) { try { el.focus({ preventScroll: true }); } catch (_) { /* ignore */ } }
    });
    // keep each fold the way the player left it (also one they closed that starts open)
    root.querySelectorAll('details[data-k]').forEach((d) => { if (st.seen.includes(d.dataset.k)) d.open = st.open.includes(d.dataset.k); });
  }

  async function refreshQuestSheet() {
    const id = S.openQuest; if (!id) return;
    let D;
    try { D = await loadDetail(id); }
    catch (e) {
      if (S.openQuest !== id) return;
      if (current && current.q && current.q.id === id) return toast(App.errText(e), true); // keep showing what we have
      $('sheetTitle').textContent = 'โหลดเควสต์ไม่ได้';
      $('sheetBody').innerHTML = emptyBox(esc(App.errText(e)), 'เช็กอินเทอร์เน็ตแล้วลองอีกครั้ง', false, ic('warn', 24, '⚠️'), '<button class="btn primary" type="button" data-qretry>ลองอีกครั้ง</button>');
      lastHtml = ''; return;
    }
    if (S.openQuest !== id) return;
    if (!D.q) { current = null; lastHtml = ''; $('sheetTitle').textContent = 'ไม่พบเควสต์'; $('sheetBody').innerHTML = emptyBox('เควสต์นี้ถูกปิดหรือคุณไม่มีสิทธิ์ดู', 'อาจถูกยกเลิก หรือมีคนรับไปแล้ว', false, ic('scroll', 24, '🔍'), '<button class="btn sec" type="button" data-goboard data-close>กลับไปกระดาน</button>'); return; }
    current = D;
    const html = detailHtml(D);
    $('sheetTitle').textContent = D.q.title;
    if (html === lastHtml && $('sheetBody').querySelector('.qs')) return; // nothing changed: don't touch the DOM (keeps typing, files, focus)
    const body = $('sheetBody'), st = keepState(body);
    // a photo/evidence file is picked and waiting: don't wipe it — redraw on the next change instead
    if (st.files && body.querySelector('.qs')) return;
    const scroller = body.closest('.sheet-in'), top = scroller ? scroller.scrollTop : 0;
    const cbOld = $('chatBox'), atBottom = !cbOld || cbOld.scrollHeight - cbOld.scrollTop - cbOld.clientHeight < 40;
    body.innerHTML = html; lastHtml = html;
    restoreState(body, st);
    if (scroller) scroller.scrollTop = jumpTop ? 0 : top; jumpTop = false;
    const cb = $('chatBox'); if (cb && atBottom) cb.scrollTop = cb.scrollHeight;
  }

  async function sessionPhoto(q) {
    const f = $('sesPhoto') && $('sesPhoto').files[0];
    return f ? await upload('quest-media', `${q.id}/${S.user.id}`, f, 'site') : null;
  }
  async function here(q) {
    if (q.remote) return { lat: null, lng: null };
    const p = await geolocate(); S.myPos = p; return p;
  }

  $('sheetBody').addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-qretry]')) { busy(ev.target.closest('[data-qretry]'), true); return refreshQuestSheet(); }
    const b = ev.target.closest('button[data-a]'); if (!b || !current || !S.openQuest) return;
    if (b.closest('#postForm')) return;
    const q = current.q, a = b.dataset.a, pay = baht(q.wage_baht);
    busy(b, true);
    try {
      if (a === 'withdraw' && await ask({ title: 'ถอนใบสมัคร?', body: 'ผู้โพสต์จะไม่เห็นใบสมัครของคุณอีก สมัครใหม่ได้ถ้างานยังเปิดอยู่', ok: 'ถอนใบสมัคร', danger: true })) await rpc('withdraw_application', { p_quest: q.id }, 'ถอนใบสมัครแล้ว');
      if (a === 'kyc') { closeSheet(); App.openKyc(); return; }
      if (a === 'report') {
        const reason = prompt('รายงานเควสต์นี้เพราะอะไร? (เช่น เสี่ยงหลอกลวง, ผิดกฎหมาย, ข้อมูลไม่ครบ)');
        if (reason && reason.trim().length >= 3) await rpc('report_quest', { p_quest: q.id, p_reason: reason.trim() }, 'ส่งรายงานแล้ว ทีมงานจะตรวจสอบ');
        else if (reason != null) toast('เล่าเหตุผลอย่างน้อย 3 ตัวอักษร', true);
      }
      if (a === 'choose' && await ask({ title: `เลือก ${b.dataset.n || 'ผู้สมัครคนนี้'}?`, body: 'ผู้สมัครคนอื่นจะได้รับแจ้งว่าไม่ได้งาน เปลี่ยนใจภายหลังไม่ได้', ok: 'เลือกคนนี้' })) await rpc('choose_worker', { p_quest: q.id, p_worker: b.dataset.w }, 'เลือกผู้รับงานแล้ว');
      if (a === 'cancel' && await ask(q.status === 'open'
        ? { title: 'ยกเลิกเควสต์นี้?', body: q.family_id ? 'Gold ที่ล็อกไว้จะคืนเข้ากระเป๋า' : 'ค่าลงประกาศไม่คืน และเควสต์จะหายจากกระดาน', ok: 'ยกเลิกเควสต์', danger: true }
        : { title: 'ยกเลิกงานที่มอบไปแล้ว?', body: 'ทำได้เฉพาะเมื่อผู้รับงานยังไม่เคยเช็กอิน — ถ้าเลยกำหนดจะนับว่าผู้รับงานไม่มา', ok: 'ยกเลิกงาน', danger: true })) await rpc('cancel_quest', { p_quest: q.id }, 'ยกเลิกแล้ว');
      if (a === 'checkin') { toast('กำลังหาตำแหน่ง…', 'info'); const p = await here(q); const photo = await sessionPhoto(q); if ($('sesPhoto')) $('sesPhoto').value = ''; await rpc('check_in', { p_quest: q.id, p_lat: p.lat, p_lng: p.lng, p_photo: photo }, 'เช็กอินแล้ว เริ่มนับเวลา'); }
      if (a === 'checkout') { toast('กำลังหาตำแหน่ง…', 'info'); const p = await here(q).catch(() => ({ lat: null, lng: null })); const photo = await sessionPhoto(q); if ($('sesPhoto')) $('sesPhoto').value = ''; await rpc('check_out', { p_quest: q.id, p_lat: p.lat, p_lng: p.lng, p_photo: photo }, (m) => 'เช็กเอาต์แล้ว · ' + hours(m)); }
      if (a === 'submit' && await ask({ title: 'ส่งงานให้ผู้โพสต์ตรวจ?', body: 'หลังส่งแล้วจะเช็กอินเพิ่มไม่ได้ ผู้โพสต์จะตรวจและยืนยันงาน', ok: 'ส่งงาน' })) await rpc('submit_quest', { p_quest: q.id }, 'ส่งงานแล้ว รอผู้โพสต์ยืนยัน');
      if (a === 'abandon' && await ask({ title: 'คืนงานนี้?', body: 'เควสต์จะกลับขึ้นกระดาน และนับในประวัติของคุณ', ok: 'คืนงาน', danger: true })) { const ok = await rpc('abandon_quest', { p_quest: q.id }, 'คืนงานแล้ว'); if (ok) closeSheet(); return; }
      if (a === 'confirm' && await ask(q.family_id
        ? { title: 'ยืนยันว่างานเสร็จ?', body: `Gold ที่ล็อกไว้ ${num(q.reward_gold)} G จะโอนให้ลูกทันที ย้อนกลับไม่ได้`, ok: 'ยืนยัน · จ่ายรางวัล' }
        : { title: 'ยืนยันว่างานเสร็จ?', body: `ต่อไปคุณต้องจ่ายค่าจ้าง ${pay} ให้ผู้รับงานโดยตรง ย้อนกลับไม่ได้`, ok: 'ยืนยันงานเสร็จ' })) { if (await rpc('confirm_quest', { p_quest: q.id }, q.family_id ? 'โอนรางวัลแล้ว' : 'ปิดงานแล้ว — ดูวิธีจ่ายค่าจ้างด้านบน')) celebrateQuest(q); } jumpTop = true; { const sc = $('sheetBody').closest('.sheet-in'); if (sc) sc.scrollTop = 0; }
      if (a === 'paid' && await ask({ title: 'จ่ายค่าจ้างแล้วใช่ไหม?', body: `ยืนยันว่าคุณโอนหรือจ่ายเงินสด ${baht(current.pay && current.pay.amount)} ให้ผู้รับงานแล้ว`, ok: 'จ่ายแล้ว' })) await rpc('mark_paid', { p_quest: q.id }, 'แจ้งผู้รับงานแล้ว');
      if (a === 'received' && await ask({ title: 'ได้รับค่าจ้างครบแล้ว?', body: `ยืนยันว่าได้รับ ${baht(current.pay && current.pay.amount)} ครบ — ย้อนกลับไม่ได้`, ok: 'ได้รับแล้ว' })) { if (await rpc('confirm_received', { p_quest: q.id }, 'ขอบคุณ — อย่าลืมรีวิวผู้จ้าง')) celebrateQuest(q, { exp: Number(q.reward_exp) || 0 }); }
      if (a === 'unpaid' && await ask({ title: 'แจ้งว่ายังไม่ได้รับเงิน?', body: 'ทีมงานจะได้รับแจ้ง และผู้จ้างจะโพสต์งานใหม่ไม่ได้จนกว่าเรื่องจะจบ', ok: 'แจ้งทีมงาน', danger: true })) await rpc('report_unpaid', { p_quest: q.id }, 'แจ้งทีมงานแล้ว');
      if (a === 'evidence') {
        const f = $('evFile').files[0]; if (!f) return toast('เลือกไฟล์หลักฐานก่อน', true);
        const path = await upload('quest-media', `${q.id}/${S.user.id}`, f, 'evidence');
        $('evFile').value = '';
        await rpc('add_dispute_evidence', { p_dispute: b.dataset.d, p_path: path }, 'เพิ่มหลักฐานแล้ว');
      }
      if (a === 'photos') {
        const s = current.ses.find((x) => String(x.id) === b.dataset.s);
        const urls = await Promise.all([s.start_photo, s.end_photo].map((p) => signedUrl('quest-media', p)));
        urls.filter(Boolean).forEach((u) => window.open(u, '_blank', 'noopener'));
      }
    } catch (e) { toast(App.errText(e), true); }
    finally { if (b.isConnected) busy(b, false); }
  });

  $('sheetBody').addEventListener('submit', async (ev) => {
    const f = ev.target.closest('form[data-form]'); if (!f || !current || !S.openQuest) return;
    ev.preventDefault();
    const q = current.q, kind = f.dataset.form;
    const btn = ev.submitter || f.querySelector('button[type=submit]') || $('sheetBody').querySelector(`button[form="${f.id}"]`);
    busy(btn, true);
    try {
      if (kind === 'apply') {
        if (q.instant && !await ask({ title: 'รับเควสต์นี้เลย?', body: `ได้งานทันที — ไปหน้างานแล้วเช็กอินเพื่อเริ่มนับเวลา${q.due_at ? '\nส่งภายใน ' + when(q.due_at) : ''}`, ok: 'รับเควสต์' })) return;
        const r = await rpc('apply_quest', { p_quest: q.id, p_note: f.elements.note ? f.elements.note.value.trim() || null : null }, (s) => s === 'assigned' ? 'ได้งานแล้ว! ไปหน้างานแล้วเช็กอิน' : 'สมัครแล้ว รอผู้โพสต์เลือก');
        if (r === 'assigned' && !q.remote) geolocate().then((p) => { S.myPos = p; }).catch(() => {});
      }
      if (kind === 'dispute') {
        const reason = f.elements.reason.value.trim();
        if (reason.length < 5) { f.elements.reason.focus(); return toast('เล่าปัญหาอย่างน้อย 5 ตัวอักษร', true); }
        if (!await ask({ title: 'เปิดข้อพิพาท?', body: 'งานจะถูกพักไว้จนทีมงานตัดสิน ทีมงานจะอ่านแชตและหลักฐาน', ok: 'เปิดข้อพิพาท', danger: true })) return;
        const file = f.elements.file.files[0];
        const ev1 = file ? [await upload('quest-media', `${q.id}/${S.user.id}`, file, 'evidence')] : [];
        f.elements.file.value = '';
        await rpc('open_dispute', { p_quest: q.id, p_reason: reason, p_evidence: ev1 }, 'เปิดข้อพิพาทแล้ว ทีมงานจะติดต่อในแชต');
      }
      if (kind === 'review') await rpc('submit_review', { p_quest: q.id, p_stars: Number(f.elements.stars.value), p_comment: f.elements.comment.value.trim() || null }, 'ขอบคุณสำหรับรีวิว');
      if (kind === 'chat') {
        const body = f.elements.body.value.trim(); if (!body) return;
        const { error } = await sb.rpc('send_message', { p_quest: q.id, p_body: body });
        if (error) toast(App.errText(error), true); else { f.elements.body.value = ''; refreshQuestSheet(); }
      }
    } catch (e) { toast(App.errText(e), true); }
    finally { if (btn && btn.isConnected) busy(btn, false); }
  });

  Object.assign(App, { openQuestSheet, refreshQuestSheet, questCard, QSTATUS, QSEL, nameOf, openPost });
})();
