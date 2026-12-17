/* Real-life Quest — core: client, state, helpers, auth, loading, routing, notifications, push. */
(() => {
  const SUPABASE_URL = 'https://hkujzoluicokvvwlnffd.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_EqpS2q5qOoQfT0i3pFFgJQ_LKRJpKpN';
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const CATS = {
    general: { label: 'ทั่วไป', bg: '#efe6d2', fg: '#4a3726' },
    home: { label: 'งานบ้าน', bg: '#e4efe9', fg: '#1f5a45' },
    delivery: { label: 'ส่งของ', bg: '#f6e8cf', fg: '#7a4a06' },
    tutor: { label: 'สอนพิเศษ', bg: '#e8e4f3', fg: '#3f3576' },
    repair: { label: 'งานช่าง', bg: '#e3ecf3', fg: '#24486a' },
    electric: { label: 'ช่างไฟฟ้า', bg: '#f3eccf', fg: '#5c4a06' },
    family: { label: 'ครอบครัว', bg: '#f3e3ec', fg: '#7a2e58' }
  };
  const RANKS = ['F', 'E', 'D', 'C', 'B', 'A', 'S'];
  const RANK_LABEL = { F: 'ผู้เริ่มต้น', E: 'อาเดปต์', D: 'เวเทอรัน', C: 'เอ็กซ์เพิร์ต', B: 'มาสเตอร์', A: 'แกรนด์มาสเตอร์', S: 'เลเจนด์' };
  const TX = {
    quest_escrow: 'ล็อกรางวัลเควสต์', quest_paid: 'จ่ายรางวัลเควสต์', quest_reward: 'รางวัลเควสต์', quest_refund: 'คืน Gold เควสต์',
    post_fee: 'ค่าลงประกาศงาน', exchange_in: 'แลกเครดิตจากแอปอื่น', withdraw_hold: 'ล็อก Gold (ระบบเดิม)', withdraw_paid: 'รายการเดิม (ระบบเดิม)', withdraw_refund: 'คืน Gold (ระบบเดิม)',
    guild_contribute: 'สมทบกองทุนกิลด์', guild_refund: 'คืนเงินกองทุน (ปิดกิลด์)', guild_claim_paid: 'ได้รับเงินเคลมกองทุน',
    topup_gold: 'เติม Gold', topup_crystal: 'เติม Crystal', crystal_sent: 'ส่ง Crystal', crystal_received: 'ได้รับ Crystal', shop_buy: 'ซื้อของในร้าน', habit_gold: 'Gold จากกิจวัตร', food_buy: 'ซื้ออาหาร', card_pack: 'สุ่มการ์ด (Crystal)', card_buy: 'ซื้อการ์ด', card_dupe: 'คืน Crystal จากการ์ดซ้ำ'
  };
  const ERR = [
    ['not enough gold', 'Gold ไม่พอ'], ['pantry full', 'ตู้เก็บของกินเต็ม (สูงสุด 10 จานต่อเมนู) กินก่อนค่อยซื้อเพิ่ม'], ['none left', 'ไม่มีของกินนี้เหลือแล้ว'], ['too full', 'ยังอิ่มอยู่ รอให้หิวก่อนค่อยกิน'], ['not association controller', 'การ์ดนี้ซื้อได้เฉพาะคนควบคุมของสมาคมอาชีพนั้น'], ['no card in stock', 'ไม่มีการ์ดนี้ในสต็อกของคุณ'], ['cannot attach card', 'ตั้งการ์ดรางวัลไม่ได้ (เควสต์ไม่ได้เปิดอยู่ หรือมีการ์ดแล้ว)'], ['draw limit', 'วันนี้สุ่มครบจำนวนแล้ว พรุ่งนี้ค่อยสุ่มใหม่'], ['already owned', 'มีการ์ดใบนี้แล้ว'], ['card not for sale', 'การ์ดใบนี้ไม่ได้วางขาย'], ['eat limit', 'วันนี้กินครบจำนวนมื้อแล้ว พรุ่งนี้ค่อยกินใหม่'], ['not enough crystal', 'Crystal ไม่พอ'], ['quest not available', 'เควสต์นี้ไม่ว่างแล้ว'],
    ['identity not verified', 'ต้องยืนยันตัวตนก่อน'], ['career rank too low', 'ขั้นอาชีพยังไม่ถึงที่งานนี้กำหนด'], ['account banned', 'บัญชีถูกระงับ'],
    ['family only', 'เฉพาะลูกในบ้านนี้'], ['own quest', 'เป็นเควสต์ของคุณเอง'], ['location required', 'ต้องปักหมุดตำแหน่งงาน'],
    ['too far from the job site', 'อยู่ไกลจากหน้างานเกินไป'], ['already checked in', 'เช็กอินอยู่แล้ว'], ['check out first', 'ต้องเช็กเอาต์ก่อน'],
    ['check in first', 'ต้องเช็กอินหน้างานก่อนส่งงาน'], ['not checked in', 'ยังไม่ได้เช็กอิน'], ['cannot cancel', 'ยกเลิกไม่ได้ — มีการเริ่มงานแล้ว ใช้ข้อพิพาทแทน'],
    ['cannot confirm', 'ยืนยันไม่ได้ (อาจมีข้อพิพาทอยู่)'], ['review window closed', 'เลยเวลารีวิว 14 วันแล้ว'], ['duplicate key', 'ทำรายการนี้ไปแล้ว'],
    ['withdrawals are closed', 'Gold และ Crystal ถอนเป็นเงินไม่ได้'], ['not enough gold for the posting fee', 'Gold ไม่พอจ่ายค่าลงประกาศ — เติมได้ที่กระเป๋า'], ['unpaid wages outstanding', 'ยังมีค่าจ้างที่ผู้รับงานแจ้งว่าไม่ได้รับ — จ่ายให้เรียบร้อยก่อนโพสต์งานใหม่'], ['set your PromptPay first', 'งานนี้จ่ายทางพร้อมเพย์ — ตั้งพร้อมเพย์รับเงินที่หน้ากระเป๋าก่อน'], ['wait 24 hours', 'แจ้งได้หลังงานเสร็จ 24 ชม.'], ['sold out', 'ของหมดแล้ว'], ['partner not open', 'ยังไม่เปิดแลกกับแอปนี้'], ['promptpay must be', 'พร้อมเพย์ต้องเป็นเบอร์ 10 หลักหรือเลข 13 หลัก'], ['wage must be', 'ค่าจ้างต้องอยู่ระหว่าง 1–100,000 บาท'], ['not signed in', 'กรุณาเข้าสู่ระบบใหม่'], ['urgent window', 'ช่วงเวลาด่วนต้องอยู่ระหว่าง 10 นาทีถึง 24 ชม.'],
    ['due time must be in the future', 'กำหนดส่งต้องเป็นเวลาในอนาคต'], ['top-up not open yet', 'ยังไม่เปิดเติมเงิน'], ['below minimum top-up', 'ต่ำกว่ายอดเติมขั้นต่ำ'],
    ['too many open orders', 'มีคำสั่งเติมเงินค้างอยู่ 3 รายการแล้ว'], ['daily transfer limit', 'เกินวงเงินส่ง Crystal ต่อวัน'], ['user not found', 'ไม่พบชื่อผู้ใช้นี้'],
    ['already owned', 'มีของชิ้นนี้แล้ว'], ['no free personal slots', 'ช่องเควสต์ส่วนตัวเต็ม — เลเวลอัปหรือซื้อช่องเพิ่ม'], ['not done yet', 'ยังทำไม่ครบ'], ['too soon', 'เร็วเกินไป รออีกสักพัก'], ['outside time window', 'ไม่อยู่ในช่วงเวลาที่ทำได้'], ['done for today', 'ครบจำนวนวันนี้แล้ว'], ['weekdays only', 'เฉพาะวันจันทร์–ศุกร์'], ['earlier step first', 'ต้องเช็กอินไปเรียนหรือไปทำงานก่อน'], ['set your place first', 'ตั้งตำแหน่งก่อน'], ['too far from your saved place', 'ไม่ได้อยู่ที่ตำแหน่งที่ตั้งไว้'], ['place locked', 'ตั้งตำแหน่งใหม่ได้หลังครบ 30 วัน'], ['photo required', 'ต้องแนบรูป'], ['too far from monster', 'ยังอยู่ไกลจากมอนสเตอร์เกินไป — เดินเข้าไปใกล้ ๆ ก่อน'], ['monster is resting', 'มอนสเตอร์ตัวนี้กำลังพัก กลับมาสู้ใหม่ทีหลัง'], ['daily monster limit', 'สู้มอนสเตอร์ครบจำนวนวันนี้แล้ว'], ['location jump detected', 'ตำแหน่งเปลี่ยนเร็วผิดปกติ — ลองใหม่อีกครั้งเมื่อ GPS นิ่ง'], ['fight too short', 'การต่อสู้สั้นเกินไป — ลองใหม่'], ['monster not found', 'ไม่พบมอนสเตอร์ตัวนี้'], ['location required', 'ต้องเปิดตำแหน่งก่อน'], ['choose your role', 'เลือกก่อนว่าเป็นนักเรียนหรือคนทำงาน'], ['not your role', 'กิจวัตรนี้ไม่ใช่ของบทบาทคุณ'], ['role locked', 'เปลี่ยนบทบาทได้หลังครบ 30 วัน'],
    ['already opened today', 'เปิดหีบวันนี้แล้ว'], ['requirements not met', 'ยังไม่ผ่านเงื่อนไขเลื่อนขั้น'], ['portfolio required', 'ต้องแนบผลงาน'],
    ['license required', 'อาชีพนี้ต้องเทียบโอนพร้อมใบอนุญาต'], ['endorser rank too low', 'ต้องเป็นเอ็กซ์เพิร์ต (C) ขึ้นไปจึงรับรองได้'],
    ['no job together', 'ต้องเคยทำงานด้วยกันในอาชีพนี้'], ['already submitted', 'ส่งคำขอไปแล้ว'], ['already in a guild', 'คุณอยู่ในกิลด์อื่นแล้ว'],
    ['guild is full', 'กิลด์เต็มแล้ว'], ['transfer leadership first', 'ต้องโอนตำแหน่งหัวกิลด์ก่อน'], ['claim exceeds fund', 'ยอดเคลมเกินเงินในกองทุน'],
    ['you already have an open claim', 'คุณมีเคลมค้างอยู่'], ['voting closed', 'ปิดโหวตแล้ว'], ['cannot vote on your own claim', 'โหวตเคลมของตัวเองไม่ได้'],
    ['guilds_name_key', 'ชื่อกิลด์นี้มีคนใช้แล้ว'], ['already in a family', 'คุณอยู่ในครอบครัวอื่นแล้ว'], ['family code not found', 'ไม่พบรหัสบ้านนี้'],
    ['parents only', 'เฉพาะผู้ปกครอง'], ['cannot change your own role', 'เปลี่ยนบทบาทของตัวเองไม่ได้'], ['cannot review your own request', 'ตรวจคำขอของตัวเองไม่ได้'], ['not a member', 'คนนี้ไม่ได้อยู่ในบ้านนี้'], ['not enough stat points', 'แต้มไม่พอ'], ['card not owned', 'ยังไม่มีการ์ดใบนี้'], ['duplicate card', 'ใส่การ์ดซ้ำไม่ได้'],
    ['birthdate must be in the past', 'วันเกิดต้องเป็นวันที่ผ่านมาแล้ว'], ['invalid birthdate', 'วันเกิดไม่ถูกต้อง'],
    ['not far enough yet', 'ยังเดินไม่ครบระยะ'], ['too fast to be walking', 'เร็วเกินไปสำหรับการเดิน — ต้องเดินจริงเท่านั้น'], ['invalid walk data', 'ข้อมูลการเดินไม่ถูกต้อง ลองใหม่'], ['gps accuracy too low', 'สัญญาณ GPS ไม่แม่นพอ — ออกไปที่โล่งแล้วลองใหม่'], ['location jump detected', 'ตำแหน่งกระโดดผิดปกติ — รอสักครู่แล้วลองใหม่ที่จุดที่คุณอยู่จริง'], ['walk not started', 'ยังไม่ได้กดเริ่มเดิน'], ['walk expired', 'การเดินนี้หมดเวลาแล้ว เริ่มใหม่ได้เลย'], ['not moving', 'ตรวจไม่พบการเคลื่อนที่จริง'], ['fight not started', 'ยังไม่ได้เริ่มการต่อสู้'], ['fight expired', 'การต่อสู้นี้หมดเวลาแล้ว เริ่มใหม่ได้เลย'],
    ['Invalid login credentials', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'], ['Email not confirmed', 'ยังไม่ได้ยืนยันอีเมล — เช็กกล่องจดหมาย'],
    ['User already registered', 'อีเมลนี้สมัครแล้ว'], ['cannot open a dispute', 'เปิดข้อพิพาทไม่ได้ในสถานะนี้'], ['not part of this quest', 'คุณไม่ได้อยู่ในงานนี้'],
    ['outside your region', 'งานนี้อยู่นอกเขตพื้นที่ที่คุณดูแล'], ['geo admin needs a scope area', 'ต้องระบุชื่อพื้นที่ที่จะให้ดูแล'],
    ['only a god account can grant or change a god account', 'เฉพาะบัญชี GOD เท่านั้นที่ตั้งหรือเปลี่ยนสิทธิ GOD ได้'], ['cannot remove the last god', 'ต้องมีบัญชี GOD เหลืออยู่อย่างน้อย 1 คน'],
    ['unknown occupation', 'ไม่พบอาชีพนี้ หรืออาชีพนี้ยังไม่เปิดให้ขึ้นทะเบียน'], ['bad rank', 'ขั้นอาชีพไม่ถูกต้อง'], ['request not pending', 'คำขอนี้ถูกดำเนินการไปแล้ว']
  ];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const errText = (e) => { const m = (e && (e.message || e.error_description)) || String(e); if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'; const hit = ERR.find(([k]) => m.includes(k)); return hit ? hit[1] : m; };
  const ago = (iso) => { if (!iso) return ''; const s = (Date.now() - new Date(iso)) / 1000; if (s < 0) return when(iso); if (s < 60) return 'เมื่อสักครู่'; if (s < 3600) return Math.floor(s / 60) + ' นาที'; if (s < 86400) return Math.floor(s / 3600) + ' ชม.'; return new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }); };
  const when = (iso) => iso ? new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  const hours = (min) => { min = Number(min || 0); const h = Math.floor(min / 60), m = min % 60; return h ? (m ? `${h} ชม. ${m} นาที` : `${h} ชม.`) : `${m} นาที`; };
  const rating = (sum, count) => count ? (sum / count).toFixed(1) + ' ★ (' + count + ')' : 'ยังไม่มีรีวิว';

  // floating reward text (+EXP / +Gold) so a finished habit feels good
  // it rises from where the player tapped, with a few gold sparks (falls back to screen centre)
  let tapAt = null;
  document.addEventListener('pointerdown', (e) => { tapAt = { x: e.clientX, y: e.clientY, t: Date.now() }; }, { passive: true, capture: true });
  function pop(text) {
    const e = document.createElement('div'); e.className = 'pop'; e.textContent = text; e.setAttribute('aria-hidden', 'true');
    const at = tapAt && Date.now() - tapAt.t < 8000 ? tapAt : null;
    if (at) { e.classList.add('at'); e.style.left = Math.min(Math.max(at.x, 80), innerWidth - 80) + 'px'; e.style.top = Math.max(at.y - 20, 70) + 'px'; }
    document.body.appendChild(e); setTimeout(() => e.remove(), 1200);
    if (at && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (let i = 0; i < 8; i++) {
        const k = document.createElement('i'); k.className = 'spark'; k.setAttribute('aria-hidden', 'true');
        const a = (Math.PI * 2 * i) / 8, r = 34 + Math.random() * 22;
        k.style.left = at.x + 'px'; k.style.top = at.y + 'px';
        k.style.setProperty('--dx', Math.cos(a) * r + 'px'); k.style.setProperty('--dy', Math.sin(a) * r + 'px');
        document.body.appendChild(k); setTimeout(() => k.remove(), 750);
      }
    }
  }
  let toastTimer;
  // kind: true | 'err' = error (! icon) · 'info' = plain notice · default = success (✓ icon)
  function toast(msg, kind) {
    const isErr = kind === true || kind === 'err', isOk = !isErr && kind !== 'info';
    const t = $('toast'); t.textContent = msg; t.classList.toggle('err', isErr); t.classList.toggle('ok', isOk); t.setAttribute('role', isErr ? 'alert' : 'status'); t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3600);
  }

  /* ---------- geometry, maps, files ---------- */
  function distanceKm(a, b) {
    if (!a || !b || a.lat == null || b.lat == null) return null;
    const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function geolocate() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error('อุปกรณ์นี้หาตำแหน่งไม่ได้'));
      navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
        () => rej(new Error('ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง — เปิดสิทธิ์ตำแหน่งในเบราว์เซอร์')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }
  // Same approach as our delivery app: coordinates and Google Maps pins, no paid map API.
  function parseMapsLink(text) {
    const s = String(text || '').trim();
    const pats = [/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /[?&](?:q|ll|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/];
    for (const p of pats) { const m = s.match(p); if (m) { const lat = +m[1], lng = +m[2]; if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }; } }
    return null;
  }
  const mapsUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  const navUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

  async function resizeImage(file, max = 1600) {
    if (!file || !/^image\//.test(file.type)) return file;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) return file;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob((b) => r(b || file), 'image/jpeg', 0.85));
  }
  async function upload(bucket, folder, file, prefix) {
    if (!file) return null;
    const isPdf = file.type === 'application/pdf';
    const body = isPdf ? file : await resizeImage(file);
    const path = `${folder}/${prefix}-${Date.now()}${isPdf ? '.pdf' : '.jpg'}`;
    const { error } = await sb.storage.from(bucket).upload(path, body, { contentType: isPdf ? 'application/pdf' : 'image/jpeg', upsert: false });
    if (error) throw error;
    return path;
  }
  async function signedUrl(bucket, path) {
    if (!path) return null;
    const { data } = await sb.storage.from(bucket).createSignedUrl(path, 600);
    return data ? data.signedUrl : null;
  }

  /* ---------- PromptPay QR (EMVCo payload + CRC16-CCITT) ---------- */
  function crc16(s) {
    let crc = 0xFFFF;
    for (let i = 0; i < s.length; i++) {
      crc ^= s.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }
  function promptpayPayload(id, amount) {
    const f = (tag, v) => tag + String(v.length).padStart(2, '0') + v;
    let target = String(id).replace(/\D/g, ''), acc;
    if (target.length >= 13) acc = f('02', target);
    else acc = f('01', ('0000000000000' + target.replace(/^0/, '66')).slice(-13));
    const p = f('00', '01') + f('01', amount ? '12' : '11') + f('29', f('00', 'A000000677010111') + acc)
      + f('53', '764') + (amount ? f('54', Number(amount).toFixed(2)) : '') + f('58', 'TH') + '6304';
    return p + crc16(p);
  }
  function qrSvg(text) {
    if (!window.qrcode) return '<p class="small muted">โหลด QR ไม่ได้ — โอนด้วยเลขพร้อมเพย์ด้านล่าง</p>';
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }

  /* ---------- rarity tiers (ธรรมดา → สวรรค์) ---------- */
  const TIER_TH = ['ธรรมดา', 'ไม่ธรรมดา', 'อีปิก', 'เลเจนด์', 'มิสติก', 'ซูเปอร์มิสติก', 'ดิไวน์', 'สวรรค์'];
  const TIER_FALLBACK = { id: 'common', ord: 1, label: 'ธรรมดา', color: '#6b5540', glow: false };
  const tier = (id) => (S.tiers.find((t) => t.id === id) || TIER_FALLBACK);
  // same tinted chip as the job-card rarity chips (.rchip rc-1..rc-8): light tint + dark text, AA on parchment
  const tierTag = (id) => { const t = tier(id); const n = Math.min(8, Math.max(1, Math.floor(Number(t.ord)) || 1)); return `<span class="rchip rc-${n} tier-tag tier-${esc(t.id)}">${TIER_TH[n - 1]}</span>`; };

  /* ---------- state ---------- */
  const S = {
    user: null, profile: null, priv: null, kycReq: null, wallet: null, settings: {}, occupations: [],
    board: [], mine: { applied: [], working: [], posted: [], history: [] }, myReviews: new Set(),
    tx: [], wd: [], orders: [], careers: [], cards: [], myCards: new Set(), deck: null, doneByCat: {},
    guilds: [], memberCount: {}, myGuild: null, myGuildRole: null, gMembers: [], claims: [], myVotes: {},
    family: null, famRole: null, famMembers: [], famQuests: [], famPending: [],
    shop: [], myItems: {}, tiers: [], notifs: [], unread: 0, day: null, month: null,
    tab: 'board', qsub: 'board', psub: 'day', cat: 'all', view: 'list', near: false, myPos: null, openQuest: null, channel: null
  };

  // Remember which button the player just pressed (tap or form submit), so rpc() can lock it while the call runs.
  let lastBtn = null, lastBtnAt = 0;
  const markBtn = (b) => { if (b && b.tagName === 'BUTTON') { lastBtn = b; lastBtnAt = Date.now(); } };
  document.addEventListener('click', (e) => markBtn(e.target.closest && e.target.closest('button')), true);
  document.addEventListener('submit', (e) => markBtn(e.submitter || (e.target.querySelector && e.target.querySelector('button[type=submit],button:not([type])'))), true);
  const inflight = new Set();

  async function rpc(fn, args, okMsg) {
    // the same action with the same data can't run twice at once (double taps used to post / pay twice)
    const key = fn + ':' + JSON.stringify(args || {});
    if (inflight.has(key)) return null;
    inflight.add(key);
    const btn = lastBtn && Date.now() - lastBtnAt < 20000 ? lastBtn : null; lastBtn = null;
    if (btn) { btn.disabled = true; btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true'); }
    try {
      const { data, error } = await sb.rpc(fn, args || {});
      if (error) { toast(errText(error), true); return null; }
      if (okMsg) toast(typeof okMsg === 'function' ? okMsg(data) : okMsg);
      await refresh();
      return data ?? true;
    } catch (e) {
      toast(navigator.onLine === false ? 'ไม่มีอินเทอร์เน็ต — ต่อเน็ตแล้วลองใหม่' : errText(e), true);
      return null;
    } finally {
      inflight.delete(key);
      // always hand the button back (after an error the screen isn't redrawn, so it used to stay grey forever)
      if (btn) { btn.disabled = false; btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); }
    }
  }

  /* ---------- loaders (feature files add more) ---------- */
  const loaders = {
    async me() {
      const uid = S.user.id;
      const [p, w, st, pv, kr, oc, tr] = await Promise.all([
        sb.from('profiles').select('*').eq('id', uid).single(),
        sb.from('wallets').select('*').eq('user_id', uid).single(),
        sb.from('app_settings').select('key,value'),
        sb.from('private_profiles').select('*').eq('user_id', uid).maybeSingle(),
        sb.from('kyc_requests').select('status,note,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        sb.from('occupations').select('*').order('sort'),
        S.tiers.length ? Promise.resolve({ data: S.tiers }) : sb.from('rarity_tiers').select('*').order('ord')
      ]);
      if (p.error) throw p.error; if (w.error) throw w.error;
      S.profile = p.data; S.wallet = w.data; S.priv = pv.data; S.kycReq = kr.data; S.occupations = oc.data || []; S.tiers = tr.data || [];
      S.settings = Object.fromEntries((st.data || []).map((r) => [r.key, r.value]));
    },
    async notifs() {
      const { data } = await sb.from('notifications').select('*').eq('user_id', S.user.id).order('created_at', { ascending: false }).limit(40);
      S.notifs = data || []; S.unread = S.notifs.filter((n) => !n.read_at).length;
    },
    async staff() {
      const { data } = await sb.from('staff_members').select('role_id').eq('user_id', S.user.id).maybeSingle();
      S.isStaff = !!data;
    }
  };
  const renderers = [];
  const ALL = () => Object.keys(loaders);

  async function refresh(parts) {
    if (!S.user) return;
    try {
      await Promise.all((parts || ALL()).map((p) => loaders[p] && loaders[p]()));
      render();
    } catch (e) { toast(errText(e), true); }
  }

  function render() {
    const p = S.profile, w = S.wallet; if (!p || !w) return;
    $('hLevel').textContent = p.base_level; $('hName').textContent = p.display_name || p.username;
    // HUD: first letter as portrait + EXP progress to next level (curve: total EXP for level L = 550·(L-1)²)
    $('hFace').textContent = ((p.display_name || p.username || '?').trim()[0] || '?').toUpperCase();
    const L = p.base_level, lo = 550 * (L - 1) ** 2, hi = 550 * L ** 2;
    const xp = Math.max(0, Math.min(100, Math.round(((p.base_exp || 0) - lo) / Math.max(1, hi - lo) * 100)));
    const xpTxt = 'EXP ' + num(Math.max(0, (p.base_exp || 0) - lo)) + ' / ' + num(hi - lo) + ' สู่ Lv.' + (L + 1);
    $('hExp').style.width = xp + '%'; $('hExpBar').setAttribute('aria-valuenow', xp);
    $('hExpBar').setAttribute('aria-valuetext', xpTxt); $('hExpBar').title = xpTxt; $('hLv').textContent = 'Lv ' + L;
    $('hSub').textContent = p.title || p.job_class || 'นักผจญภัย'; // level is already the "Lv N" label on the XP bar
    $('hGold').textContent = num(w.gold); $('hCrystal').textContent = num(w.crystal);
    // the "G" / diamond icons are explained to screen readers (and on long-press via title)
    $('hGoldPill').setAttribute('aria-label', 'Gold ' + num(w.gold) + ' — เงินในเกม ใช้ซื้อของในแอป');
    $('hCrystalPill').setAttribute('aria-label', 'Crystal ' + num(w.crystal) + ' — เพชร ใช้สุ่มการ์ด');
    $('bellCount').textContent = S.unread > 9 ? '9+' : S.unread; $('bellCount').classList.toggle('hidden', !S.unread);
    $('adminLink').classList.toggle('hidden', !S.isStaff);
    renderKycBanner(); navBadges(); watchLevel(p);
    for (const r of renderers) { try { r(); } catch (e) { console.error(e); } }
    if (S.openQuest && App.refreshQuestSheet) App.refreshQuestSheet();
  }

  // Red dots on the bottom nav / "วันนี้" button for things waiting for the player — only from data already in S.
  function rewardsWaiting() {
    const D = S.day, M = S.month; let n = 0;
    if (D) {
      if (D.chest_ready && !D.chest_claimed) n++;
      n += (D.dailies || []).filter((q) => !q.claimed && q.progress >= q.target).length;
    }
    if (M) {
      n += (M.templates || []).filter((q) => !q.claimed && q.progress >= q.target).length;
      n += (M.track || []).filter((t) => !t.claimed && M.claimed >= t.step).length;
    }
    return n;
  }
  function navDot(btn, n, label) {
    if (!btn) return;
    let d = btn.querySelector('.nav-dot');
    if (!d) { d = document.createElement('span'); d.className = 'nav-dot hidden'; btn.appendChild(d); }
    d.classList.toggle('hidden', !n); d.textContent = n ? (n > 9 ? '9+' : String(n)) : '';
    if (n) d.setAttribute('aria-label', label); else d.removeAttribute('aria-label');
  }
  function navBadges() {
    const r = rewardsWaiting(), pts = (S.profile && Number(S.profile.stat_points)) || 0;
    navDot(document.querySelector('nav.tabs button[data-tab="board"]'), r, r + ' รางวัลรอรับ');
    // rewards badge lives on the bottom-nav tab only (not repeated on the "วันนี้" segment)
    navDot(document.querySelector('nav.tabs button[data-tab="char"]'), pts, pts + ' แต้มสเตตัสรออัป');
  }

  function renderKycBanner() {
    const b = $('kycBanner'), k = S.profile.kyc_status;
    if (k === 'verified' || S.tab !== 'board' || (S.qsub !== 'board' && S.qsub !== 'mine')) { b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    b.innerHTML = k === 'pending'
      ? `<div style="flex:1;min-width:200px"><b>กำลังตรวจเอกสารยืนยันตัวตน</b><div class="small muted">ทีมงานจะแจ้งผลผ่านการแจ้งเตือน ระหว่างนี้ดูกระดานได้ แต่ยังรับงานไม่ได้</div></div>`
      : `<div style="flex:1;min-width:200px"><b>${k === 'rejected' ? 'ยืนยันตัวตนไม่ผ่าน — ส่งใหม่ได้' : 'ยืนยันตัวตนก่อนรับหรือโพสต์งาน'}</b><div class="small muted">${k === 'rejected' && S.kycReq && S.kycReq.note ? esc(S.kycReq.note) : 'ใช้บัตรประชาชนและรูปถ่ายคู่บัตร ใช้เวลาตรวจไม่นาน'}</div></div>
         <button class="btn primary" type="button" onclick="App.openKyc()">ยืนยันตัวตน</button>`;
  }

  /* ---------- tabs and routing ---------- */
  function setTab(tab) {
    if (celEl && tab !== S.tab && Date.now() - celAt > 400) celDone('route'); // a new screen ends the celebration
    S.tab = tab;
    document.querySelectorAll('nav.tabs button').forEach((x) => x.setAttribute('aria-current', x.dataset.tab === tab ? 'page' : 'false'));
    ['board', 'char', 'deck', 'guild', 'wallet'].forEach((t) => $('view-' + t).classList.toggle('hidden', t !== tab));
    $('charFoot').classList.toggle('hidden', tab !== 'char');
    renderKycBanner();
    window.scrollTo({ top: 0 });
  }
  function setQsub(sub) {
    if (celEl && sub !== S.qsub && Date.now() - celAt > 400) celDone('route');
    S.qsub = sub;
    $('view-board').classList.toggle('in-sub', sub === 'plan' && S.psub !== 'day' && S.psub !== 'habit');
    document.querySelectorAll('[data-qsub]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.qsub === sub));
    ['board', 'mine', 'plan', 'monster'].forEach((s) => $('qsub-' + s).classList.toggle('hidden', s !== sub));
    renderKycBanner();
    if (sub === 'plan' && App.loadPlanner) App.loadPlanner();
    if (sub === 'monster' && App.loadMonsters) App.loadMonsters();
  }
  function route(hash) {
    const h = (hash || location.hash || '').replace(/^#/, '');
    if (!h) {
      // brand-new players start where they can act right away (habits), not at a KYC-gated board
      if (!S._landed && S.profile) { S._landed = 1; setTab('board'); setQsub('plan'); }
      return;
    }
    if (h.startsWith('quest-')) { setTab('board'); App.openQuestSheet && App.openQuestSheet(h.slice(6)); }
    else if (h === 'plan') { setTab('board'); S.psub = 'day'; setQsub('plan'); }
    else if (h === 'monster') { setTab('board'); setQsub('monster'); }
    else if (h === 'career') { setTab('char'); setTimeout(() => { const el = $('careerSection'); if (el && el.scrollIntoView) el.scrollIntoView(); }, 100); }
    else if (['board', 'char', 'deck', 'guild', 'wallet'].includes(h)) setTab(h);
  }
  window.addEventListener('hashchange', () => { if (celEl) celDone('hash'); if (!pendingBack) route(); });
  document.querySelector('nav.tabs').onclick = (ev) => { const b = ev.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); };
  document.querySelectorAll('[data-qsub]').forEach((b) => { b.onclick = () => setQsub(b.dataset.qsub); });

  /* ---------- sheet ---------- */
  // History rules: every open sheet / ask dialog owns ONE history entry so the phone's Back button closes it.
  // Our own history.back() calls are queued one at a time (goBack) — two back() calls fired together could
  // be merged by the browser and leave an orphan entry, which made Back do "nothing" once.
  let sheetOnClose = null;
  let sheetPushed = false, pendingBack = 0;
  const push = () => { try { history.pushState({ rlqSheet: 1 }, '', location.href); return true; } catch (_) { return false; } };
  function goBack() { pendingBack++; if (pendingBack === 1) { try { history.back(); } catch (_) { pendingBack = 0; } } }
  function openSheet(title, html, onClose) {
    $('sheetTitle').textContent = title; $('sheetBody').innerHTML = html;
    // give the sheet its own history entry so the phone's Back button closes it instead of leaving the app
    if ($('sheet').classList.contains('hidden') && !sheetPushed && !pendingBack) sheetPushed = push();
    $('sheet').classList.remove('hidden'); document.body.style.overflow = 'hidden'; document.body.classList.add('sheet-open');
    sheetOnClose = onClose || null;
  }
  function closeSheet(fromPop) {
    $('sheet').classList.add('hidden'); document.body.classList.remove('sheet-open'); if (!askOpen) document.body.style.overflow = '';
    S.openQuest = null; if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
    if (location.hash.startsWith('#quest-')) history.replaceState(null, '', location.pathname + location.search);
    if (sheetPushed) { sheetPushed = false; if (fromPop !== true) goBack(); }
  }
  window.addEventListener('popstate', () => {
    if (pendingBack > 0) { // our own history.back() finished
      pendingBack--;
      if (pendingBack > 0) { try { history.back(); } catch (_) { pendingBack = 0; } return; } // next queued back
      // landed back on a page entry that still carries a quest link (opened from a link): drop it so it can't re-open the sheet
      if (location.hash.startsWith('#quest-')) history.replaceState(history.state, '', location.pathname + location.search);
      // a sheet / dialog opened while we were going back: give it its entry now (sheet first, dialog on top)
      if (!$('sheet').classList.contains('hidden') && !sheetPushed) sheetPushed = push();
      if (askOpen && !askPushed) askPushed = push();
      if (celEl && !celPushed) celPushed = push();
      return;
    }
    if (celEl) { celDone('back'); return; } // the celebration banner is the top-most layer
    if (askOpen) { askDone(false, true); return; } // Back closes the top-most layer only
    if (!$('sheet').classList.contains('hidden')) closeSheet(true);
  });
  $('sheetClose').onclick = closeSheet;
  $('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !askOpen && !$('sheet').classList.contains('hidden')) closeSheet(); });

  /* ---------- App.ask: shared confirm dialog (bottom sheet) ----------
   * App.ask({ title, body, cost: { gold, crystal }, ok, danger }) -> Promise<boolean>
   *   title   string   question in the heading, e.g. 'ซื้อข้าวกะเพรา?'            (default 'ยืนยันไหม?')
   *   body    string   optional plain text under the title (escaped; \n = new line)
   *   cost    object   optional { gold, crystal } numbers > 0 are shown with coin icons, plus what is left after.
   *                    If App.S.wallet can't cover it, a "ไม่พอ" note shows and the confirm button is disabled.
   *   ok      string   confirm button label                                        (default 'ยืนยัน')
   *   danger  boolean  red confirm button + focus starts on 'ยกเลิก' (for destructive actions)
   * Resolves true only when the player taps the confirm button; false on ยกเลิก / backdrop / Esc / phone Back.
   * Safe to call while a sheet is open (it stacks on top; Back closes the dialog first). Calling it again while
   * one is open resolves the earlier one with false. Never rejects.
   */
  let askOpen = false, askPushed = false, askResolve = null, askReturn = null;
  const coinIco = (k) => k === 'g' ? '<span class="coin-ico g" aria-hidden="true">G</span>'
    : '<span class="coin-ico c" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3l7 6-7 12-7-12z"/></svg></span>';
  function askEl() {
    let el = $('askDlg'); if (el) return el;
    el = document.createElement('div'); el.id = 'askDlg'; el.className = 'ask hidden';
    el.innerHTML = `<div class="ask-in" tabindex="-1" role="alertdialog" aria-modal="true" aria-labelledby="askTitle" aria-describedby="askBody">
      <div class="ask-grip" aria-hidden="true"></div><h2 id="askTitle"></h2><div id="askBody" class="ask-body"></div><div id="askCost"></div>
      <div class="ask-btns"><button class="btn primary" id="askOk" type="button">ยืนยัน</button><button class="btn sec" id="askNo" type="button">ยกเลิก</button></div></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el) { askDone(false); return; } if (!e.target.closest('button,[href],input,select,textarea')) el.querySelector('.ask-in').focus({ preventScroll: true }); });
    el.querySelector('#askOk').onclick = () => askDone(true);
    el.querySelector('#askNo').onclick = () => askDone(false);
    return el;
  }
  // keys handled at document level while the dialog is open, so they still work after focus drops to <body>
  document.addEventListener('keydown', (e) => {
    if (!askOpen) return;
    const el = $('askDlg');
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); askDone(false); return; }
    if (e.key !== 'Tab') return; // focus trap
    const f = [...el.querySelectorAll('button:not(:disabled),[href],input,select,textarea')];
    if (!f.length) { e.preventDefault(); el.querySelector('.ask-in').focus(); return; }
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (!el.contains(a) || a === el.querySelector('.ask-in')) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }, true);
  // clicking plain text inside the dialog must not drop focus to <body>
  document.addEventListener('focusin', (e) => { if (askOpen && !$('askDlg').contains(e.target)) $('askDlg').querySelector('.ask-in').focus(); });
  let inerted = [];
  function setInert(on) {
    if (on) {
      inerted = [...document.body.children].filter((x) => x.id !== 'askDlg' && x.id !== 'toast' && !x.inert && x.tagName !== 'SCRIPT');
      inerted.forEach((x) => { x.inert = true; x.setAttribute('aria-hidden', 'true'); });
    } else { inerted.forEach((x) => { x.inert = false; x.removeAttribute('aria-hidden'); }); inerted = []; }
  }
  function askDone(val, fromPop) {
    if (!askOpen) return;
    askOpen = false;
    const el = $('askDlg'); el.classList.add('hidden'); setInert(false);
    if ($('sheet').classList.contains('hidden')) document.body.style.overflow = '';
    const r = askResolve; askResolve = null;
    if (askPushed) { askPushed = false; if (fromPop !== true) goBack(); }
    const back = askReturn; askReturn = null;
    if (back && back.isConnected && back.focus) { try { back.focus({ preventScroll: true }); } catch (_) { /* ignore */ } }
    if (r) r(!!val);
  }
  function ask(o) {
    o = o || {};
    if (askOpen) askDone(false);
    const el = askEl(), w = S.wallet || {};
    $('askTitle').textContent = o.title || 'ยืนยันไหม?';
    $('askBody').innerHTML = o.body ? esc(o.body).replace(/\n/g, '<br>') : '';
    $('askBody').classList.toggle('hidden', !o.body);
    const c = o.cost || {}, g = Number(c.gold) || 0, cr = Number(c.crystal) || 0;
    const short = [];
    if (g > 0 && w.gold != null && Number(w.gold) < g) short.push('Gold');
    if (cr > 0 && w.crystal != null && Number(w.crystal) < cr) short.push('Crystal');
    const line = (k, n, have) => `<span class="ask-coin">${coinIco(k)}<b>${num(n)}</b>${have != null ? `<span class="small">มี ${num(have)}</span>` : ''}</span>`;
    $('askCost').innerHTML = g > 0 || cr > 0 ? `<div class="ask-cost"><span class="small">ใช้</span>${g > 0 ? line('g', g, w.gold) : ''}${cr > 0 ? line('c', cr, w.crystal) : ''}</div>
      ${short.length ? `<p class="ask-short" role="alert">${short.join(' และ ')} ไม่พอ — เติมได้ที่แท็บกระเป๋า</p>` : ''}` : '';
    const okB = $('askOk'), noB = $('askNo');
    okB.textContent = o.ok || 'ยืนยัน';
    okB.className = 'btn ' + (o.danger ? 'danger' : 'primary');
    okB.disabled = short.length > 0;
    askReturn = document.activeElement;
    el.classList.remove('hidden'); document.body.style.overflow = 'hidden';
    askOpen = true; setInert(true);
    if (!askPushed && !pendingBack) askPushed = push();
    setTimeout(() => { (o.danger || okB.disabled ? noB : okB).focus(); }, 30);
    return new Promise((res) => { askResolve = res; });
  }

  /* ---------- notifications + push ---------- */
  // Short game-style chime for mission notifications while the app is open (browsers allow audio only after a first tap).
  let actx;
  document.addEventListener('pointerdown', () => {
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (_) { /* no audio */ }
  }, { passive: true });
  const soundOn = () => { try { return localStorage.getItem('rlq_sound') !== '0'; } catch (_) { return true; } };
  // Spoken announcements in Thai (uses the phone's own Thai voice). Falls back to the chime when no Thai voice exists.
  let thVoice = null;
  function pickVoice() {
    try {
      const v = speechSynthesis.getVoices().filter((x) => /^th/i.test(x.lang));
      thVoice = v.find((x) => /kanya|narisa|premwadee|female/i.test(x.name)) || v[0] || null;
    } catch (_) { thVoice = null; }
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function spokenText(n) {
    const title = n.title || '', body = n.body || '', q = (title.match(/“([^”]+)”/) || [])[1] || title;
    const exp = body.match(/\+(\d+) EXP/), gold = body.match(/\+(\d+) G/);
    if (n.kind === 'reminder') return 'ภารกิจ ' + q + ' ยังไม่สำเร็จ';
    let t = /^เควสต์/.test(title) ? 'เควสต์ ' + q + ' สำเร็จแล้ว' : /ส่งแล้ว/.test(title) ? 'ส่งภารกิจ ' + q + ' แล้ว รอผู้ปกครองรับรอง' : 'ทำภารกิจ ' + q + ' สำเร็จแล้ว';
    if (exp) t += ' ได้รับ ' + exp[1] + ' เอ็กซ์พี';
    if (gold) t += ' และ ' + gold[1] + ' โกลด์';
    return t;
  }
  function announce(n) {
    if (!soundOn()) return;
    if (thVoice) {
      try {
        const u = new SpeechSynthesisUtterance(spokenText(n));
        u.lang = 'th-TH'; u.voice = thVoice; u.rate = 1; u.volume = 1;
        speechSynthesis.cancel(); speechSynthesis.speak(u); return;
      } catch (_) { /* fall back to the chime */ }
    }
    chime(n.kind);
  }
  function chime(kind) {
    try {
      if (!actx || !soundOn()) return;
      const t = actx.currentTime;
      (kind === 'reminder' ? [660, 520] : [784, 1047, 1319]).forEach((f, i) => {
        const o = actx.createOscillator(), g = actx.createGain(), at = t + i * 0.11;
        o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.18, at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + 0.35);
        o.connect(g); g.connect(actx.destination); o.start(at); o.stop(at + 0.4);
      });
    } catch (_) { /* sound is optional */ }
  }
  function urlB64ToUint8Array(base64) {
    const pad = '='.repeat((4 - base64.length % 4) % 4);
    const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  }
  async function enablePush() {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('อุปกรณ์นี้ไม่รองรับการแจ้งเตือน (iPhone ต้องติดตั้งแอปลงหน้าจอโฮมก่อน)');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('ยังไม่ได้อนุญาตการแจ้งเตือน');
      const reg = await navigator.serviceWorker.ready;
      const key = S.settings.vapid_public_key;
      if (!key) throw new Error('ระบบแจ้งเตือนยังไม่พร้อม');
      const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(key) });
      const j = sub.toJSON();
      await rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }, 'เปิดการแจ้งเตือนแล้ว');
    } catch (e) { toast(errText(e), true); }
  }
  function openNotifs() {
    const list = S.notifs.length ? S.notifs.map((n) => `<a class="tx" href="${esc(n.link ? '#' + (n.link.split('#')[1] || '') : '#')}" data-notif style="text-decoration:none;color:inherit">
        <span aria-hidden="true" style="width:8px;height:8px;border-radius:50%;flex:none;background:${n.read_at ? 'transparent' : 'var(--danger)'}"></span>
        <div style="flex:1;min-width:0"><b style="font-weight:600">${esc(n.title)}</b>${n.body ? `<div class="small muted">${esc(n.body)}</div>` : ''}</div>
        <span class="small muted" style="white-space:nowrap">${ago(n.created_at)}</span></a>`).join('') : '<div class="empty">ยังไม่มีการแจ้งเตือน</div>';
    const pushOn = typeof Notification !== 'undefined' && Notification.permission === 'granted', P = S.profile || {};
    openSheet('การแจ้งเตือน', `<div class="stack">
      ${pushOn ? '' : `<div class="card row"><span style="flex:1">รับแจ้งเตือนแม้ไม่ได้เปิดแอป (ภารกิจสำเร็จ, ภารกิจที่ยังไม่ทำ, มีคนรับงาน, ได้เงิน)</span><button class="btn action sm" id="pushBtn" type="button">เปิดแจ้งเตือน</button></div>`}
      <div class="card stack" style="gap:8px">
        <label class="row small"><input type="checkbox" id="nfSuccess" ${P.notify_success === false ? '' : 'checked'}> แจ้งเตือนเมื่อทำภารกิจสำเร็จ (บอก EXP ที่ได้)</label>
        <label class="row small"><input type="checkbox" id="nfRemind" ${P.notify_remind === false ? '' : 'checked'}> แจ้งเตือนเมื่อภารกิจยังไม่ได้ทำ</label>
        <label class="row small"><input type="checkbox" id="nfSound" ${soundOn() ? 'checked' : ''}> มีเสียงพูดอ่านภารกิจตอนเปิดแอปอยู่</label></div>
      <div class="card" style="padding:4px 14px">${list}</div></div>`);
    const savePrefs = () => rpc('set_notify_prefs', { p_success: $('nfSuccess').checked, p_remind: $('nfRemind').checked });
    $('nfSuccess').onchange = savePrefs; $('nfRemind').onchange = savePrefs;
    $('nfSound').onchange = (e) => { try { localStorage.setItem('rlq_sound', e.target.checked ? '1' : '0'); } catch (_) { /* ignore */ } if (e.target.checked) announce({ kind: 'done', title: '“ดื่มน้ำ 1 แก้ว” สำเร็จ', body: '+2 EXP' }); };
    const pb = $('pushBtn'); if (pb) pb.onclick = enablePush;
    $('sheetBody').querySelectorAll('[data-notif]').forEach((a) => a.addEventListener('click', () => setTimeout(closeSheet, 0)));
    if (S.unread) sb.rpc('mark_notifications_read').then(() => refresh(['notifs']));
  }
  $('bellBtn').onclick = openNotifs;

  let rtTimer;
  function subscribe() {
    if (S.channel) sb.removeChannel(S.channel);
    const later = (parts) => { clearTimeout(rtTimer); rtTimer = setTimeout(() => refresh(parts), 350); };
    S.channel = sb.channel('rlq-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quests' }, () => later(['quests', 'family']))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quest_applications' }, () => later(['quests']))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets', filter: 'user_id=eq.' + S.user.id }, () => later(['me', 'money']))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + S.user.id }, (p) => {
        if (p.new) { toast(p.new.title, 'info'); if (p.new.kind === 'done' || p.new.kind === 'reminder') announce(p.new); } later(['notifs', 'me']);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => {
        if (p.new && S.openQuest === p.new.quest_id && App.refreshQuestSheet) App.refreshQuestSheet();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guilds' }, () => later(['guild']))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guild_claims' }, () => later(['guild']))
      .subscribe();
  }

  /* ---------- auth ---------- */
  let mode = 'login';
  let inRecovery = false;
  function setMode(m) {
    mode = m;
    $('tabLogin').setAttribute('aria-pressed', m === 'login'); $('tabSignup').setAttribute('aria-pressed', m === 'signup');
    $('usernameWrap').classList.toggle('hidden', m !== 'signup'); $('termsWrap').classList.toggle('hidden', m !== 'signup');
    $('forgotWrap').classList.toggle('hidden', m !== 'login');
    $('authSubmit').textContent = m === 'login' ? 'เข้าสู่ระบบ' : 'สมัครและเริ่มผจญภัย';
    $('authPassword').autocomplete = m === 'login' ? 'current-password' : 'new-password';
    $('authMsg').textContent = '';
  }
  $('tabLogin').onclick = () => setMode('login');
  $('tabSignup').onclick = () => setMode('signup');
  $('authForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const email = $('authEmail').value.trim(), password = $('authPassword').value;
    $('authSubmit').disabled = true; $('authMsg').textContent = 'กำลังดำเนินการ…';
    try {
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const username = $('authUsername').value.trim();
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) throw new Error('ชื่อผู้ใช้ต้องเป็น a–z, 0–9 หรือ _ ยาว 3–20 ตัว');
        if (!$('authTerms').checked) throw new Error('กรุณายอมรับข้อตกลงการใช้งานและนโยบายความเป็นส่วนตัว');
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username }, emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (!data.session) { $('authMsg').textContent = 'สมัครแล้ว! เปิดอีเมลเพื่อยืนยัน แล้วกลับมาเข้าสู่ระบบ'; return; }
      }
    } catch (e) { $('authMsg').textContent = errText(e); }
    finally { $('authSubmit').disabled = false; }
  };
  $('showPw').onchange = (e) => { $('authPassword').type = e.target.checked ? 'text' : 'password'; };
  $('signOut').onclick = $('signOut2').onclick = async () => { if (await ask({ title: 'ออกจากระบบ?', body: 'กลับมาเล่นต่อได้ทุกเมื่อ', ok: 'ออกจากระบบ', danger: true })) sb.auth.signOut(); };
  $('hPortrait').onclick = () => setTab('char');

  $('forgotLink').onclick = async () => {
    const email = $('authEmail').value.trim();
    if (!email) { $('authMsg').textContent = 'กรอกอีเมลที่สมัครไว้ก่อน แล้วกดลืมรหัสผ่านอีกครั้ง'; return; }
    $('forgotLink').disabled = true; $('authMsg').textContent = 'กำลังส่งลิงก์ตั้งรหัสผ่านใหม่…';
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      if (error) throw error;
      $('authMsg').textContent = 'ถ้าอีเมลนี้มีอยู่ในระบบ จะมีลิงก์ตั้งรหัสผ่านใหม่ส่งไปให้ — เปิดอีเมลแล้วกดลิงก์นั้น';
    } catch (e) { $('authMsg').textContent = errText(e); }
    finally { $('forgotLink').disabled = false; }
  };

  $('resetForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const p1 = $('resetPassword').value, p2 = $('resetPassword2').value;
    if (p1 !== p2) { $('resetMsg').textContent = 'รหัสผ่านทั้งสองช่องไม่ตรงกัน'; return; }
    $('resetSubmit').disabled = true; $('resetMsg').textContent = 'กำลังบันทึก…';
    try {
      const { error } = await sb.auth.updateUser({ password: p1 });
      if (error) throw error;
      inRecovery = false;
      const { data } = await sb.auth.getSession();
      $('resetView').classList.add('hidden'); $('appView').classList.remove('hidden');
      S.user = data.session.user;
      await refresh(); subscribe(); route();
      toast('ตั้งรหัสผ่านใหม่แล้ว');
    } catch (e) { $('resetMsg').textContent = errText(e); }
    finally { $('resetSubmit').disabled = false; }
  };

  /* ---------- install as app (PWA) ---------- */
  const ua = navigator.userAgent;
  const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const inAppBrowser = /Line\/|FBAN|FBAV|Instagram|TikTok/i.test(ua);
  let deferredPrompt = null;
  function showInstall(hint, canPrompt) {
    if (standalone) return;
    $('installCard').classList.remove('hidden'); $('installHint').textContent = hint;
    $('installBtn').classList.toggle('hidden', !canPrompt); $('installTop').classList.toggle('hidden', !canPrompt);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; showInstall('กดติดตั้ง แล้วเปิดได้จากหน้าจอโฮมเหมือนแอปทั่วไป', true); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; try { speak('Welcome to Real Life Quest'); } catch (_) { /* needs a recent tap */ } $('installCard').classList.add('hidden'); $('installTop').classList.add('hidden'); toast('ติดตั้งแล้ว — เปิดได้จากไอคอน RLQ บนหน้าจอโฮม'); });
  async function doInstall() { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; }
  $('installBtn').onclick = doInstall; $('installTop').onclick = doInstall;
  if (inAppBrowser) showInstall('เปิดลิงก์นี้ใน Safari หรือ Chrome ก่อน แล้วจะติดตั้งได้ (กดเมนู ⋯ › เปิดในเบราว์เซอร์)', false);
  else if (isIOS) showInstall('กดปุ่มแชร์ (สี่เหลี่ยมมีลูกศรขึ้น) แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"', false);

  /* ---------- launch splash: welcome + "Status on" voice, then the app opens ---------- */
  // Browsers only allow sound after a tap, so the installed app opens on a "tap to start" screen.
  function speak(text, done) {
    let fin = false; const end = () => { if (!fin) { fin = true; if (done) done(); } };
    try {
      if (!('speechSynthesis' in window) || !soundOn()) return end();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = 0.85; u.pitch = 0.7; u.volume = 1; u.onend = end; u.onerror = end;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
      setTimeout(end, 4500);   // never get stuck if the device has no voice
    } catch (_) { end(); }
  }
  function startupSound() {
    try {
      if (!actx || !soundOn()) return;
      const t = actx.currentTime;
      [392, 523, 659, 784, 1047].forEach((f, i) => {
        const o = actx.createOscillator(), g = actx.createGain(), at = t + i * 0.09;
        o.type = 'sawtooth'; o.frequency.value = f;
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.07, at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
        o.connect(g); g.connect(actx.destination); o.start(at); o.stop(at + 0.55);
      });
    } catch (_) { /* sound is optional */ }
  }
  (function splash() {
    let seen = false; try { seen = sessionStorage.getItem('rlq_splash') === '1'; } catch (_) { /* ignore */ }
    const preview = /[?&]splash=1/.test(location.search);
    if (!(standalone || preview) || (seen && !preview)) return;
    let first = true; try { first = localStorage.getItem('rlq_welcomed') !== '1'; } catch (_) { /* ignore */ }
    const el = document.createElement('div'); el.className = 'splash';
    el.innerHTML = `<div class="sp-card"><div class="sp-logo" aria-hidden="true">${icon('sword', 48)}</div><div class="sp-title">REAL LIFE QUEST</div>
      <div class="sp-sub">${first ? 'ยินดีต้อนรับสู่เกมชีวิตจริง' : 'พร้อมออกผจญภัยอีกครั้ง'}</div>
      <button class="btn action" id="spGo" type="button">แตะเพื่อเริ่ม</button><button class="sp-skip" id="spSkip" type="button">ข้าม</button></div><div class="sp-status" aria-hidden="true">STATUS ON</div>`;
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    let started = false;
    let opened = false;
    const open = () => {
      if (opened) return; opened = true;
      el.classList.add('open');
      setTimeout(() => { el.remove(); document.body.style.overflow = ''; }, 800);
    };
    el.querySelector('#spSkip').onclick = () => { try { sessionStorage.setItem('rlq_splash', '1'); localStorage.setItem('rlq_welcomed', '1'); } catch (_) { /* ignore */ } started = true; open(); };
    el.querySelector('#spGo').onclick = () => {
      if (started) return; started = true;
      try { sessionStorage.setItem('rlq_splash', '1'); localStorage.setItem('rlq_welcomed', '1'); } catch (_) { /* ignore */ }
      el.classList.add('go'); startupSound();
      setTimeout(open, 7000); // never leave the player stuck if the voice stalls
      const status = () => speak('Status on', () => setTimeout(open, 250));
      if (first) speak('Welcome to Real Life Quest', status); else status();
    };
  })();

  /* ---------- boot ---------- */
  function boot() {
    sb.auth.onAuthStateChange((evt, session) => {
      const u = session ? session.user : null;
      if (evt === 'PASSWORD_RECOVERY') {
        inRecovery = true;
        $('authView').classList.add('hidden'); $('appView').classList.add('hidden'); $('resetView').classList.remove('hidden');
        return;
      }
      if (inRecovery) return; // stay on the "set new password" screen until resetForm is submitted
      if (u && (!S.user || S.user.id !== u.id)) {
        clearTimeout(lvTimer); // a pending level banner belongs to the previous account
        S.user = u; $('authView').classList.add('hidden'); $('appView').classList.remove('hidden');
        setTimeout(async () => { await refresh(); subscribe(); route(); }, 0);
      } else if (!u) {
        clearTimeout(lvTimer); lvSeen = { uid: null, lv: 0 };
        S.user = null; S.profile = null; S.wallet = null;
        if (S.channel) { sb.removeChannel(S.channel); S.channel = null; }
        $('appView').classList.add('hidden'); $('authView').classList.remove('hidden'); setMode('login');
      }
    });
    setInterval(() => { if (S.user && S.tab === 'board') render(); }, 60000);
  }

  /* ==== P3 Builder I: game-feel foundations (App.icon, App.celebrate) ====
   * App.icon(name, size = 20) -> string
   *   Inline SVG (viewBox 24, stroke/fill = currentColor, aria-hidden, no network). Unknown name -> '' so callers can
   *   fall back:  (App.icon && App.icon('str')) || '💪'
   *   Stats:      str (fist) · agi (winged boot) · vit (heart) · int (book) · dex (target) · luk (clover)
   *   Categories: home · work · study · health · online · delivery · fight
   *   Items/UI:   coin · crystal · star · lock · key · sword · shield · scroll · check · chest · paw · bolt · plus
   *   Chrome (P3 cleanup): pin (location) · clock · user · flame (urgent/streak) · map · exit (flee/leave) · sun (today)
   *               unlock · calendar · warn (triangle !) · link · chat · camera · palette · hall (association/pillared)
   *   Aliases (quest CATS keys): general→scroll · tutor→study · repair→work · electric→bolt · family→home
   *   Output: <svg class="ico ico-NAME" width=size height=size ...>. Colour it with CSS `color`.
   *
   * App.celebrate({ kind, title, sub, exp, gold, crystal }) -> Promise<'tap'|'time'|'back'|'route'|'dup'>
   *   kind     'quest' | 'level' | 'card' | 'win'   -> banner 'QUEST CLEAR' | 'LEVEL UP' | 'NEW CARD' | 'VICTORY'
   *   title    Thai headline (default per kind, e.g. 'เควสต์สำเร็จ!'; level -> 'เลเวลอัป! Lv.N')
   *   sub      optional Thai line under the title (escaped)
   *   exp / gold / crystal   numbers > 0 are shown with a ~800ms count-up; coins fly to the header .coin.g / .coin.c
   *            (EXP stars fly to the header EXP bar). Reduced motion: static banner, final numbers, no flying coins.
   *   Full-screen overlay (role=dialog). Tap anywhere / 'ไปต่อ' / Esc / Enter / phone Back / 2.8s dismisses it.
   *   Safe while a sheet or App.ask is open (stacks on top). Calls made while one is showing are queued and play in order.
   *   Auto-dismissed on route change (tab switch / hash change). Never rejects.
   *   level    optional (kind 'level'): the level reached; defaults to App.S.profile.base_level
   *   Level-ups are detected in core (render() compares profile.base_level between refreshes) — you don't need to call
   *   kind:'level' yourself; if you do, a second banner for the same level is dropped (resolves 'dup').
   */
  const IC = {
    str: '<path d="M6 10a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v4.5a6.5 6.5 0 0 1-6.5 6.5h-.5A6 6 0 0 1 6 15z"/><path d="M9.7 8v4M13.3 8v4M16.6 8.3v3.7"/><path d="M6 12.5h4.5a1.75 1.75 0 0 1 0 3.5H8.5"/>',
    agi: '<path d="M6 3.5h5v9l6.3 2.1A2.4 2.4 0 0 1 19 17v2.5H6z"/><path d="M6 16.5h13"/><path d="M11 7.5c2.4-2.6 6.4-3.6 10-2.6-1.5 1-2.6 1.6-4.1 1.8 1.4.3 2.4.9 3.2 1.8-2.6.4-5.3.3-9.1-.5"/>',
    vit: '<path d="M12 20.5S4 16 4 9.6A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 8 2.2C20 16 12 20.5 12 20.5z"/><path d="M7.5 12h2.2l1.3-2.3 2 4.4 1.3-2.1h2.2"/>',
    int: '<path d="M3 5h6a3 3 0 0 1 3 3v12a2.2 2.2 0 0 0-2.2-2H3z"/><path d="M21 5h-6a3 3 0 0 0-3 3v12a2.2 2.2 0 0 1 2.2-2H21z"/>',
    dex: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3"/>',
    luk: '<path d="M9 7a3 3 0 0 1 6 0 3 3 0 0 1 0 6 3 3 0 0 1-6 0 3 3 0 0 1 0-6z"/><path d="M9 7l3 3 3-3M9 13l3-3 3 3"/><path d="M12 16c.4 2.4 1.8 4 4 5"/>',
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
    work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7"/><path d="M3 12.5h18"/><path d="M10.5 11.5h3v2.5h-3z"/>',
    study: '<path d="M2 9.5 12 4.5l10 5-10 5z"/><path d="M6 11.5V16c3.2 2.6 8.8 2.6 12 0v-4.5"/><path d="M21.5 10v5"/>',
    health: '<path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z"/>',
    online: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8 20.5h8M12 16.5v4"/><path d="M8.5 9.8a5 5 0 0 1 7 0"/><path d="M10.4 12a2.2 2.2 0 0 1 3.2 0"/>',
    delivery: '<path d="M12 3 20 7v10l-8 4-8-4V7z"/><path d="M4 7l8 4 8-4M12 11v10"/><path d="M8 5l8 4"/>',
    fight: '<path d="M4 4l9.5 9.5M20 4l-9.5 9.5"/><path d="M10.8 16.2l5.4-5.4M13.2 16.2 7.8 10.8"/><path d="M15 15l4.5 4.5M9 15l-4.5 4.5"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.5"/><path d="M12 9.2v5.6"/>',
    crystal: '<path d="M7 3.5h10l4 5.5-9 11.5L3 9z"/><path d="M3 9h18M9.5 3.5 12 9l2.5-5.5M12 20.5 9 9M12 20.5 15 9"/>',
    star: '<path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1 6-5.35-2.85-5.35 2.85 1-6L3.3 9.6l6-.9z"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>',
    key: '<circle cx="7.5" cy="15.5" r="4"/><path d="M10.4 12.6 20 3"/><path d="M16 7l2.5 2.5M13.8 9.2l2 2"/>',
    sword: '<path d="M20.5 3.5l-.8 4.3-9.4 9.4-3.5-3.5 9.4-9.4z"/><path d="M5 12.2l6.8 6.8"/><path d="M8.2 17.3 4 21.5"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.8 10.5 12 13.7l3.2-3.2"/>',
    scroll: '<path d="M8 4h10.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 4a2.5 2.5 0 0 0-2.5 2.5V17"/><path d="M16 6.5V18a2.5 2.5 0 0 1-2.5 2.5H5a2.5 2.5 0 0 1-2.5-2.5v-1h11V18a2.5 2.5 0 0 0 2.5 2.5"/><path d="M8.5 9h4.5M8.5 12.5h4.5"/>',
    check: '<path d="M4.5 12.5l4.8 4.8L19.5 7"/>',
    chest: '<path d="M3.5 11V9.2A4.2 4.2 0 0 1 7.7 5h8.6a4.2 4.2 0 0 1 4.2 4.2V11"/><rect x="3" y="11" width="18" height="9" rx="1.5"/><path d="M8 5.2V20M16 5.2V20"/><rect x="10.3" y="9.8" width="3.4" height="4.4" rx="1" fill="currentColor"/>',
    paw: '<ellipse cx="5.6" cy="11" rx="1.9" ry="2.4" fill="currentColor" stroke="none"/><ellipse cx="9.2" cy="6.6" rx="1.9" ry="2.5" fill="currentColor" stroke="none"/><ellipse cx="14.8" cy="6.6" rx="1.9" ry="2.5" fill="currentColor" stroke="none"/><ellipse cx="18.4" cy="11" rx="1.9" ry="2.4" fill="currentColor" stroke="none"/><path d="M12 12.5c-3 0-5.6 3.2-5.6 5.4 0 1.5 1.2 2.3 2.6 2 1-.2 1.9-.6 3-.6s2 .4 3 .6c1.4.3 2.6-.5 2.6-2 0-2.2-2.6-5.4-5.6-5.4z" fill="currentColor" stroke="none"/>',
    bolt: '<path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>'
  };
  // P3 cleanup: chrome icons that replace UI emoji (same 24-grid, 2px round stroke)
  Object.assign(IC, {
    pin: '<path d="M12 21s-6.5-6.1-6.5-11.3a6.5 6.5 0 0 1 13 0C18.5 14.9 12 21 12 21z"/><circle cx="12" cy="9.6" r="2.4"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
    flame: '<path d="M12 21c-3.9 0-6.5-2.7-6.5-6.2 0-3.6 2.6-5.6 3.9-8.8.9 1.6 1.2 2.9 1.1 4.3 1.6-1.4 2.6-3.6 2.4-6.8 3.4 2.3 5.6 6 5.6 10.4 0 3.8-2.6 6.5-6.5 6.5z"/><path d="M12 21c-1.6 0-2.7-1.1-2.7-2.6 0-1.6 1.4-2.6 2.7-4.4 1.3 1.8 2.7 2.8 2.7 4.4 0 1.5-1.1 2.6-2.7 2.6z"/>',
    map: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>',
    exit: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M9.5 8 5.5 12l4 4"/><path d="M5.5 12H15"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.7-1.6"/><path d="M12 14.5v2.5"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    warn: '<path d="M12 3.5 21.5 20h-19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r=".7" fill="currentColor"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    chat: '<path d="M4 5.5h16v10.5H10l-4.5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
    camera: '<path d="M3.5 8.5A1.5 1.5 0 0 1 5 7h2.5L9 4.5h6L16.5 7H19a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z"/><circle cx="12" cy="13" r="3.5"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.3 0 1.9-.9 1.6-2-.4-1.4.4-2.5 1.9-2.5h2.2a3.3 3.3 0 0 0 3.3-3.3C21 7.3 17 3.5 12 3.5z"/><circle cx="7.8" cy="11" r="1.2" fill="currentColor"/><circle cx="10.5" cy="7.4" r="1.2" fill="currentColor"/><circle cx="15" cy="7.6" r="1.2" fill="currentColor"/>',
    hall: '<path d="M3 9.5 12 4l9 5.5z"/><path d="M5.5 10.5v7.5M10 10.5v7.5M14 10.5v7.5M18.5 10.5v7.5M3 20.5h18"/>'
  });
  const IC_ALIAS = { run: 'exit', flee: 'exit', location: 'pin', urgent: 'flame', today: 'sun', general: 'scroll', tutor: 'study', repair: 'work', electric: 'bolt', family: 'home' };
  function icon(name, size) {
    const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
    const k = own(IC, name) ? name : own(IC_ALIAS, name) ? IC_ALIAS[name] : null, d = k && IC[k]; if (!d) return '';
    const s = Math.max(8, Math.min(256, Number(size) || 20));
    return `<svg class="ico ico-${k}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
  }
  // P3 cleanup: index.html's quest sub-tab still carries a ☀️ emoji — swap it for the sun icon (label text unchanged)
  (() => { const b = document.querySelector('[data-qsub="plan"]'); if (b && /☀/.test(b.textContent)) b.innerHTML = icon('sun', 18) + ' วันนี้'; })();

  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const CEL = {
    quest: { en: 'QUEST CLEAR', th: 'เควสต์สำเร็จ!', ico: 'scroll', seal: 'red' },
    level: { en: 'LEVEL UP', th: 'เลเวลอัป!', ico: 'star', seal: 'teal' },
    card: { en: 'NEW CARD', th: 'ได้การ์ดใหม่!', ico: 'crystal', seal: 'purple' },
    win: { en: 'VICTORY', th: 'ชนะแล้ว!', ico: 'sword', seal: 'brown' }
  };
  const celQ = []; let celCur = null, celEl = null, celAt = 0, celTimer = 0, celRaf = 0, celPushed = false, celReturn = null, celSeq = 0, celLastLevel = 0;
  function celebrate(o) {
    o = o || {};
    if (o.kind === 'level') { // one banner per level reached (core's auto-detect + a manual call never double up)
      const lv = Number(o.level || (S.profile && S.profile.base_level)) || 0;
      if (lv && lv === celLastLevel) return Promise.resolve('dup');
      celLastLevel = lv;
    }
    return new Promise((res) => { celQ.push({ o, res }); if (!celCur) celNext(); });
  }
  function celNext() { const it = celQ.shift(); if (!it) return; celCur = it; try { celShow(it.o); } catch (e) { console.error(e); celCur = null; it.res('time'); celNext(); } }
  const celIco = (t) => t === 'gold' ? '<span class="coin-ico g" aria-hidden="true">G</span>'
    : t === 'crystal' ? '<span class="coin-ico c" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3l7 6-7 12-7-12z"/></svg></span>'
      : `<span class="cel-star" aria-hidden="true">${icon('star', 18)}</span>`;
  function celShow(o) {
    const k = CEL[o.kind] ? o.kind : 'quest', K = CEL[k], rm = reduced(), id = 'cel' + (++celSeq);
    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    const rows = [['exp', n(o.exp), 'EXP'], ['gold', n(o.gold), 'Gold'], ['crystal', n(o.crystal), 'Crystal']].filter((r) => r[1] > 0);
    const lv = S.profile && S.profile.base_level;
    const title = o.title || (k === 'level' && lv ? `เลเวลอัป! Lv.${lv}` : K.th);
    const sub = o.sub != null ? o.sub : (k === 'level' ? (o.points > 0 ? `ได้แต้มสถานะ +${num(o.points)} — ไปแจกได้ที่หน้าตัวละคร` : 'ได้แต้มสถานะเพิ่ม — ไปแจกได้ที่หน้าตัวละคร') : '');
    const sr = [title, sub, rows.map(([, v, l]) => `+${num(v)} ${l}`).join(' ')].filter(Boolean).join(' · ');
    const el = document.createElement('div');
    el.className = 'cel cel-' + k + (rm ? ' cel-rm' : '');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', id + 't'); el.setAttribute('aria-describedby', id + 'd');
    el.innerHTML = `<div class="cel-rays" aria-hidden="true"></div>
      <div class="cel-scroll">
        <span class="seal ${K.seal} cel-seal" aria-hidden="true">${icon(K.ico, 26)}</span>
        <div class="cel-en" aria-hidden="true">${K.en}</div>
        <h2 class="cel-th" id="${id}t">${esc(title)}</h2>
        ${sub ? `<p class="cel-sub">${esc(sub)}</p>` : ''}
        ${rows.length ? `<div class="cel-gain" aria-hidden="true">${rows.map(([t, v, l]) => `<span class="cel-n cel-${t}">${celIco(t)}<b class="num" data-n="${v}">+${rm ? num(v) : 0}</b><small>${l}</small></span>`).join('')}</div>` : ''}
        <p class="cel-sr" id="${id}d" aria-live="polite">${esc(sr)}</p>
        <button type="button" class="btn primary cel-ok">แตะเพื่อไปต่อ</button>
      </div>`;
    document.body.appendChild(el);
    celEl = el; celAt = Date.now();
    const a = document.activeElement; if (!celReturn && a && a !== document.body && !a.closest('.cel')) celReturn = a;
    el.addEventListener('click', () => { if (Date.now() - celAt > 250) celDone('tap'); });
    if (!celPushed && !pendingBack) celPushed = push();
    setTimeout(() => { if (celEl === el) { const b = el.querySelector('.cel-ok'); if (b) b.focus({ preventScroll: true }); } }, 30);
    celTimer = setTimeout(() => celDone('time'), 2800);
    if (rm) return;
    // count-up over ~800ms, then coins fly to the header pills
    const bs = [...el.querySelectorAll('.cel-gain b[data-n]')], t0 = performance.now() + 250;
    const tick = (t) => {
      if (celEl !== el) return;
      const p = Math.min(1, Math.max(0, (t - t0) / 800)), e = 1 - Math.pow(1 - p, 3);
      bs.forEach((b) => { b.textContent = '+' + num(Math.round(Number(b.dataset.n) * e)); });
      if (p < 1) celRaf = requestAnimationFrame(tick);
    };
    celRaf = requestAnimationFrame(tick);
    setTimeout(() => { if (celEl === el) celCoins(el, rows); }, 380);
  }
  function celTarget(t) {
    const sel = t === 'gold' ? '.hud .coin.g, .coin.g' : t === 'crystal' ? '.hud .coin.c, .coin.c' : '#hExpBar';
    const e = document.querySelector(sel), r = e && e.getBoundingClientRect();
    return r && r.width > 0 && r.bottom > 0 ? { el: e, x: r.left + Math.min(r.width / 2, 16), y: r.top + r.height / 2 } : null;
  }
  function celCoins(el, rows) {
    if (!el.animate) return;
    const src = (el.querySelector('.cel-gain') || el.querySelector('.cel-scroll')).getBoundingClientRect();
    const sx = src.left + src.width / 2, sy = src.top + src.height / 2;
    const W = { gold: 3, crystal: 2, exp: 1 }, have = rows.map((r) => r[0]);
    const kinds = []; const total = 12, wsum = have.reduce((s, t) => s + W[t], 0);
    if (!have.length) for (let i = 0; i < total; i++) kinds.push('burst');
    else have.forEach((t, j) => { const c = j === have.length - 1 ? total - kinds.length : Math.max(1, Math.round(total * W[t] / wsum)); for (let i = 0; i < c; i++) kinds.push(t); });
    const hit = new Set();
    kinds.forEach((t, i) => {
      const c = document.createElement('span'); c.className = 'cel-coin'; c.setAttribute('aria-hidden', 'true');
      c.innerHTML = t === 'burst' ? `<span class="cel-star">${icon('star', 18)}</span>` : celIco(t);
      document.body.appendChild(c);
      const ang = (Math.PI * 2 * i) / kinds.length + Math.random() * 0.4, rad = 50 + Math.random() * 40;
      const mx = sx + Math.cos(ang) * rad, my = sy + Math.sin(ang) * rad * 0.8;
      const tg = t === 'burst' ? null : celTarget(t);
      const tx = tg ? tg.x : mx + Math.cos(ang) * 60, ty = tg ? tg.y : my + Math.sin(ang) * 60;
      const dur = tg ? 900 + Math.random() * 250 : 700, delay = i * 45;
      const kf = [
        { transform: `translate(${sx}px,${sy}px) scale(.4)`, opacity: 0 },
        { transform: `translate(${mx}px,${my}px) scale(1.15)`, opacity: 1, offset: 0.28 },
        { transform: `translate(${tx}px,${ty}px) scale(${tg ? 0.75 : 0.6})`, opacity: tg ? 1 : 0, offset: tg ? 0.9 : 1 }
      ];
      if (tg) kf.push({ transform: `translate(${tx}px,${ty}px) scale(.4)`, opacity: 0 });
      const an = c.animate(kf, { duration: dur, delay, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'both' });
      an.onfinish = an.oncancel = () => c.remove();
      setTimeout(() => c.remove(), dur + delay + 200);
      if (tg && !hit.has(tg.el)) {
        hit.add(tg.el);
        setTimeout(() => { try { tg.el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 320, iterations: 2 }); } catch (_) { /* optional */ } }, delay + dur * 0.9);
      }
    });
  }
  function celDone(how) {
    const it = celCur, el = celEl; if (!it || !el) return;
    clearTimeout(celTimer); cancelAnimationFrame(celRaf);
    celEl = null; celCur = null;
    el.classList.add('out'); setTimeout(() => el.remove(), reduced() ? 0 : 220);
    // our history entry: drop it unless the browser already left it (Back / hash navigation)
    if (celPushed) { celPushed = false; if (how !== 'back' && how !== 'hash') goBack(); }
    const more = how !== 'route' && how !== 'hash' && celQ.length > 0;
    if (!more) { const r = celReturn; celReturn = null; if (r && r.isConnected && r.focus) { try { r.focus({ preventScroll: true }); } catch (_) { /* ignore */ } } }
    it.res(how === 'hash' ? 'route' : how);
    if (how === 'route' || how === 'hash') celQ.splice(0).forEach((q) => q.res('route'));
    else if (more) setTimeout(celNext, 160);
  }
  // keys while the banner is up: captured on window so the sheet / ask handlers below don't also react
  window.addEventListener('keydown', (e) => {
    if (!celEl) return;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopImmediatePropagation(); celDone('tap'); }
    else if (e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); const b = celEl.querySelector('.cel-ok'); if (b) b.focus(); }
  }, true);
  // level-up detection between refreshes (not on first load or after switching account)
  let lvSeen = { uid: null, lv: 0 }, lvTimer = 0;
  function watchLevel(p) {
    const uid = S.user && S.user.id, lv = Number(p.base_level) || 1;
    if (lvSeen.uid !== uid) { clearTimeout(lvTimer); lvSeen = { uid, lv }; celLastLevel = lv; return; }
    // 3 stat points per level gained (supabase/migrations/0004_quests_v2.sql)
    if (lv > lvSeen.lv) { const gained = lv - lvSeen.lv; lvSeen.lv = lv; clearTimeout(lvTimer); lvTimer = setTimeout(() => celebrate({ kind: 'level', level: lv, points: 3 * gained, title: `เลเวลอัป! Lv.${lv}` }), 600); }
    else if (lv < lvSeen.lv) lvSeen.lv = lv;
  }

  window.App = {
    sb, S, CATS, RANKS, RANK_LABEL, TX, $, esc, num, ago, when, hours, rating, toast, errText, rpc, refresh, render,
    pop, loaders, renderers, navBadges, setTab, setQsub, openSheet, closeSheet, route, distanceKm, geolocate, parseMapsLink, mapsUrl, navUrl,
    upload, signedUrl, promptpayPayload, qrSvg, boot, enablePush, tier, tierTag, ask, icon, celebrate
  };
})();
