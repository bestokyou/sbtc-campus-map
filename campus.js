/*!
 * Campus Map — หน้าแผนผังสำหรับผู้เข้าชม
 * ขั้นตอนการใช้งาน: เปิดแผนผัง → ค้นหา/กรอง → เลือกสถานที่ → บินไปที่หมุด + ไฮไลต์อาคาร → แสดงข้อมูล → (เส้นทางเดิน / Google Maps)
 * หน้าตา: แผนผังเต็มจอ + แถบบนลอย + แถบหมวดลอยด้านล่าง (dock) + การ์ดลอย (คอม: ด้านขวา / มือถือ: ด้านล่าง ลากขยายได้)
 * การ์ดซ่อนเมื่อไม่มีอะไรให้แสดง (view = 'idle')
 * ไม่มีรายชื่อสถานที่ในไฟล์นี้ — ทุกอย่างมาจาก locations.json
 */
(() => {
  'use strict';

  const D = CM.data, esc = D.esc, icon = CM.icon;
  const params = new URLSearchParams(location.search);
  const EMBED = params.has('embed');
  const PREVIEW = params.has('preview');
  const PREVIEW_KEY = 'cm-preview-data';
  const PEEK = 128;                                   // ความสูงแผงข้อมูลตอนย่อ (มือถือ)
  const LABELS_KEY = 'cm-show-labels';                // จำว่าเปิดปุ่ม "แสดงชื่ออาคาร" ไว้หรือไม่
  const BUILDING_TYPES = new Set(['building', 'department', 'workshop', 'housing']); // ประเภทที่นับเป็น "ตึก"

  const $ = (s, r = document) => r.querySelector(s);
  const app = $('#app');
  const els = {
    q: $('#q'), qClear: $('#qClear'), chips: $('#chips'), sheet: $('#sheet'), scroll: $('#sheetScroll'),
    list: $('#viewList'), detail: $('#viewDetail'), route: $('#viewRoute'), topbar: $('#topbar'), dock: $('#dock'),
    status: $('#mapStatus'), statusText: $('#mapStatusText'), toast: $('#toast')
  };
  const mobile = window.matchMedia('(max-width: 899px)');
  const isMobile = () => mobile.matches;

  const state = {
    data: null, idx: null, type: 'all', q: '', results: [], active: -1,
    selected: null, stack: [], view: 'idle', sheet: 'peek', routeFrom: '', routeTo: '',
    browse: false                                     // ผู้ใช้เปิดรายการเอง (ค้นหา/ปุ่มสถานที่ทั้งหมด) — ปิดข้อมูลสถานที่แล้วกลับไปที่รายการ
  };
  const MODE_KEY = 'cm-view-mode';                    // จำว่าผู้ใช้เลือกดูแบบ 2D หรือ 3D
  let mv = null, markers = null;
  let mv2 = null, mv3 = null, mode = '2d', modeBusy = false;   // mv = มุมมองที่ใช้อยู่ (2 มิติ หรือ 3 มิติ — เมธอดชุดเดียวกัน)
  let declutterRaf = 0, declutterT = 0, declutterScale = 0;   // ต้องประกาศก่อน init() — โหมด preview เรียก init แบบไม่มี await

  // ═══════════════════════════════════════ start
  init();

  async function init() {
    CM.hydrateIcons();
    if (EMBED) app.classList.add('is-embed');
    try {
      let raw = PREVIEW ? readPreview() : null;
      if (PREVIEW && raw) $('#previewBar').hidden = false;
      if (!raw) raw = await D.load('locations.json');
      state.data = D.normalize(raw);
    } catch (err) {
      return fatal(err);
    }
    state.idx = D.createIndex(state.data);
    applyMeta();

    mv = mv2 = new CM.MapView($('#map'), { padding: mapPadding, onBackgroundClick: onMapClick, onViewChange });
    markers = mv.layer('markers');
    buildChips();
    renderList();
    showView('idle');
    bindUi();
    setupSheet();

    try {
      const src = D.safeUrl(state.data.meta.map.src) || 'campus.svg';
      await mv.load(src);
      D.setMapRatio(state.data, mv.H / mv.W);
      els.status.hidden = true;
    } catch (err) {
      els.statusText.textContent = err.message;
      els.status.classList.add('is-error');
    }
    renderMarkers();
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    setup3d();
  }

  // ═══════════════════════════════════════ โหมด 2D / 3D
  /** มีโมเดล 3 มิติ (meta.map3d) และเบราว์เซอร์รองรับ WebGL → แสดงปุ่มสลับ แล้วเปิดตามที่ผู้ใช้เลือกไว้ครั้งก่อน / ?view=3d */
  function setup3d() {
    const m3 = state.data.meta.map3d;
    const btn = $('#view3d');
    if (!btn || !m3 || !m3.src || !CM.MapView3D || !CM.MapView3D.supported()) return;
    btn.hidden = false;
    btn.addEventListener('click', () => setMode(mode === '3d' ? '2d' : '3d', true));
    let want = params.get('view');
    if (want !== '2d' && want !== '3d') try { want = localStorage.getItem(MODE_KEY); } catch (e) { want = null; }
    if (want === '3d') setMode('3d');
  }

  async function setMode(next, remember) {
    if (next === mode || modeBusy) return;
    const btn = $('#view3d');
    if (remember) try { localStorage.setItem(MODE_KEY, next); } catch (e) {}
    if (next === '3d' && !mv3) {
      modeBusy = true;
      btn.classList.add('is-busy');
      els.status.hidden = false;
      els.status.classList.remove('is-error');
      els.statusText.textContent = 'กำลังโหลดโมเดล 3 มิติ…';
      const host = $('#map3d');                    // ซ่อนไว้จนโหลดเสร็จ — ระหว่างนี้ยังใช้แผนผัง 2 มิติได้
      const m3 = state.data.meta.map3d;
      const v = new CM.MapView3D(host, {
        model: m3, padding: mapPadding, onBackgroundClick: onMapClick, onViewChange,
        onProgress: p => { els.statusText.textContent = `กำลังโหลดโมเดล 3 มิติ… ${Math.round(p * 100)}%`; }
      });
      try {
        await v.load(D.safeUrl(m3.src));
        mv3 = CM.view3d = v;                         // CM.view3d: ไว้ตรวจจาก console
      } catch (err) {
        host.innerHTML = '';
        els.status.hidden = true;
        modeBusy = false;
        btn.classList.remove('is-busy');
        toast(err.message + ' — แสดงแผนผัง 2 มิติแทน');
        return;
      }
      modeBusy = false;
      btn.classList.remove('is-busy');
      els.status.hidden = true;
    }
    mode = next;
    const to = mode === '3d' ? mv3 : mv2;
    $('#map').hidden = mode === '3d';
    $('#map3d').hidden = mode !== '3d';
    if (mv3) mv3.setActive(mode === '3d');
    if (mode === '2d') mv2._measure();              // ตอนซ่อนอยู่วัดขนาดได้ 0 — วัดใหม่ก่อน fit/flyTo
    // ย้ายหมุดไปยังมุมมองใหม่ (สร้างหมุดใหม่ทั้งชุด — event และสถานะเลือก/ตัวกรองมาจาก state เหมือนเดิม)
    if (markers) markers.clear();
    mv = to;
    markers = mv.layer('markers');
    setLabels($('#labelsToggle').getAttribute('aria-pressed') === 'true');
    renderMarkers();
    app.dataset.mode = mode;
    btn.setAttribute('aria-pressed', String(mode === '3d'));
    btn.querySelector('span').textContent = mode === '3d' ? '2D' : '3D';
    btn.title = mode === '3d' ? 'กลับไปดูแผนผัง 2 มิติ' : 'ดูโมเดล 3 มิติ (หมุน/เอียงได้)';
    btn.setAttribute('aria-label', btn.title);
    // คงสิ่งที่กำลังดูอยู่ไว้
    if (state.view === 'route') renderRoute();
    else if (state.selected) {
      const a = state.idx.anchor(state.idx.get(state.selected));
      highlightAnchor(a);
      if (a) mv.flyTo(a.position.x, a.position.y, 2.6);
    } else {
      highlightAnchor(null);
      mv.fitAll(mode === '3d');
    }
    if (mode === '3d') toast('โหมด 3 มิติ — ลากเพื่อเลื่อน · คลิกขวาหรือสองนิ้วเพื่อหมุน/เอียง');
  }

  /** ไฮไลต์อาคารของสถานที่ (2 มิติ: รูปใน SVG ตาม shape · 3 มิติ: อาคารที่หมุดตั้งอยู่) */
  function highlightAnchor(a) {
    mv.highlightShapes(a && a.shape);
    if (mv.highlightAt) mv.highlightAt(a ? a.position : null);
  }

  function readPreview() {
    try { return JSON.parse(localStorage.getItem(PREVIEW_KEY) || 'null'); } catch (e) { return null; }
  }

  function fatal(err) {
    const fileHint = location.protocol === 'file:'
      ? '<p>เบราว์เซอร์ไม่อนุญาตให้อ่านไฟล์ข้อมูลเมื่อเปิดจากเครื่องโดยตรง กรุณาเปิดผ่านเว็บเซิร์ฟเวอร์ (http:// หรือ https://)</p>' : '';
    showView('list');
    els.list.innerHTML = `<div class="empty is-error">${icon('alert')}<h3>โหลดข้อมูลแผนผังไม่สำเร็จ</h3>
      <p>${esc(err.message)}</p>${fileHint}<button class="btn" type="button" onclick="location.reload()">ลองใหม่</button></div>`;
    els.statusText.textContent = 'โหลดข้อมูลไม่สำเร็จ';
    els.status.classList.add('is-error');
  }

  // ═══════════════════════════════════════ meta / theme
  function applyMeta() {
    const m = state.data.meta;
    document.title = m.title;
    $('#appTitle').textContent = m.title;
    $('#appSubtitle').textContent = m.subtitle || '';
    const home = D.safeUrl(m.campus.website) || '/';
    $('#homeLink').href = home;
    $('#homeLinkMobile').href = home;
    if (m.theme.brand && /^#[0-9a-f]{6}$/i.test(m.theme.brand)) applyBrand(m.theme.brand);
  }

  /** สร้างเฉดสีจากสีหลักตัวเดียว (อ่อน/เข้ม) แล้วตั้งเป็นตัวแปร CSS */
  function applyBrand(hex) {
    const mix = (a, b, t) => '#' + [0, 2, 4].map(i => {
      const x = parseInt(a.substr(i + 1, 2), 16), y = parseInt(b.substr(i + 1, 2), 16);
      return Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
    }).join('');
    const r = document.documentElement.style;
    r.setProperty('--cm-brand', hex);
    r.setProperty('--cm-brand-600', mix(hex, '#000000', 0.18));
    r.setProperty('--cm-brand-tint', mix(hex, '#ffffff', 0.84));
    r.setProperty('--cm-brand-soft', mix(hex, '#ffffff', 0.94));
    r.setProperty('--cm-brand-hover', mix(hex, '#ffffff', 0.9));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = hex;
  }

  // ═══════════════════════════════════════ chips (กรองประเภท)
  function buildChips() {
    const used = new Set(state.data.locations.map(l => l.type));
    const cats = state.data.categories.filter(c => used.has(c.id));
    els.chips.innerHTML =
      `<button type="button" class="chip" data-type="all" aria-pressed="true">${icon('layers')}<span>ทั้งหมด</span></button>` +
      cats.map(c => `<button type="button" class="chip" data-type="${esc(c.id)}" aria-pressed="false" style="--c:${esc(c.color)}">
        ${icon(c.icon)}<span>${esc(c.label)}</span></button>`).join('');
  }

  function setType(type) {
    // กด "ทั้งหมด" ซ้ำ = เปิด/ปิดรายการสถานที่ทั้งหมด
    if (type === 'all' && state.type === 'all') return toggleBrowse();
    state.type = state.type === type && type !== 'all' ? 'all' : type;   // กดซ้ำ = ยกเลิกตัวกรอง
    syncChips();
    const chip = els.chips.querySelector(`[data-type="${CSS.escape(state.type)}"]`);
    if (chip) els.chips.scrollTo({ left: chip.offsetLeft - (els.chips.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
    if (state.type === 'all') return refreshList();
    if (state.view !== 'list') { state.selected = null; mv.highlightShapes([]); showView('list'); }
    renderList();
    if (isMobile() && state.sheet === 'peek') setSheet('half');   // เปิดการ์ดก่อน fit — padding จะนับส่วนที่การ์ดบัง
    const pts = state.idx.pinned().filter(l => state.idx.matchesType(l, state.type)).map(l => l.position);
    if (pts.length) mv.fitPoints(pts);
  }

  function syncChips() {
    els.chips.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.type === state.type)));
  }

  /** แสดงรายการตามคำค้น/ตัวกรองปัจจุบัน — ไม่มีอะไรให้แสดงก็ซ่อนการ์ด */
  function refreshList() {
    if (!state.q.trim() && state.type === 'all' && !state.browse) return goIdle();
    if (state.view !== 'list') { state.selected = null; mv.highlightShapes([]); showView('list'); }
    renderList();
  }

  function openBrowse() {
    state.browse = true;
    state.selected = null;
    mv.highlightShapes([]);
    showView('list');
    renderList();
    if (isMobile()) setSheet('half');
  }

  function toggleBrowse() {
    if (state.view === 'list' && !state.q.trim() && state.type === 'all') goIdle();
    else openBrowse();
  }

  /** ปิดการ์ด กลับไปดูแผนผังอย่างเดียว */
  function goIdle() {
    state.browse = false;
    state.selected = null;
    state.stack = [];
    if (mv) mv.highlightShapes([]);
    state.sheet = 'peek';
    showView('idle');
    updateMarkerStates();
  }

  /** ปุ่มปิดบนรายการ: ล้างคำค้นและตัวกรองด้วย เพราะรายการนี้คือผลของสิ่งเหล่านั้น */
  function closeList() {
    els.q.value = ''; state.q = ''; els.qClear.hidden = true;
    state.type = 'all';
    syncChips();
    goIdle();
  }

  // ═══════════════════════════════════════ markers
  function renderMarkers() {
    markers.clear();
    state.idx.pinned().forEach(loc => {
      const cat = state.idx.catOf(loc);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cm-marker ' + (cat.marker === 'dot' ? 'is-dot' : 'is-pin') + (BUILDING_TYPES.has(cat.id) ? ' is-bldg' : '');
      b.dataset.id = loc.id;
      b.style.zIndex = String(Math.round(loc.position.y * 10) + (cat.marker === 'dot' ? 0 : 1000));
      b.setAttribute('aria-label', (loc.number ? `หมายเลข ${loc.number} ` : '') + loc.name);
      b.innerHTML = `<span class="cm-pin" style="--c:${esc(cat.color)}">${icon(state.idx.iconOf(loc))}</span>` +
        (loc.number ? `<span class="cm-num">${esc(loc.number)}</span>` : '') +
        `<span class="cm-label">${esc(loc.name)}</span>`;
      b.addEventListener('click', () => select(loc.id));
      markers.set(loc.id, b, loc.position.x, loc.position.y);
    });
    updateMarkerStates();
  }

  /** ซ่อนหมุดที่ไม่ตรงตัวกรอง, จางหมุดที่ไม่อยู่ในผลค้นหา, เน้นหมุดที่เลือก */
  function updateMarkerStates() {
    if (!markers) return;
    const hits = state.q.trim() ? new Set(state.results.map(r => (state.idx.anchor(r.loc) || {}).id)) : null;
    const sel = state.selected ? state.idx.anchor(state.idx.get(state.selected)) : null;
    markers.items.forEach((it, id) => {
      const loc = state.idx.get(id);
      const isSel = sel && sel.id === id;
      it.el.classList.toggle('is-hidden', !isSel && !state.idx.matchesType(loc, state.type));
      it.el.classList.toggle('is-faded', !!hits && !isSel && !hits.has(id));
      it.el.classList.toggle('is-selected', !!isSel);
      if (isSel) it.el.setAttribute('aria-current', 'true'); else it.el.removeAttribute('aria-current');
    });
    scheduleDeclutter();
  }

  // ─────────── ป้ายชื่อไม่ทับกัน
  // map.css แสดงป้ายตามระดับซูม (เทียบกับขนาดพอดีจอ) โดยไม่ดูว่าบนจอมีที่พอไหม — จอแคบอย่างมือถือป้ายจึงทับกันจนบังแผนผัง
  // ที่นี่ไล่ป้ายตามความสำคัญ ป้ายไหนจะชนหมุดอื่นหรือป้ายที่ได้ที่ไปแล้ว → ใส่ .is-crowded (campus.css ซ่อนไว้ ชี้ที่หมุดยังเห็นชื่อ)
  function scheduleDeclutter() {
    if (!declutterRaf) declutterRaf = requestAnimationFrame(() => { declutterRaf = 0; declutter(); });
  }

  /** เรียกทุกเฟรมที่แผนผังขยับ — เลื่อนเฉย ๆ ป้ายไม่ได้ขยับเทียบกันจึงข้าม ซูมแล้วค่อยคำนวณตอนหยุดนิ้ว (ไม่วัดกรอบทุกเฟรม) */
  function onViewChange(view) {
    if (view.s === declutterScale) return;
    clearTimeout(declutterT);
    declutterT = setTimeout(() => { declutterScale = view.s; scheduleDeclutter(); }, 120);
  }

  function declutter() {
    if (!markers) return;
    const vp = mv.vp, zoom = Number(vp.getAttribute('data-zoom')) || 1, bldgMode = vp.hasAttribute('data-labels');
    const shown = [], boxes = [];
    markers.items.forEach((it, id) => {
      const el = it.el, cl = el.classList;
      if (cl.contains('is-hidden')) return;
      const pin = el.querySelector('.cm-pin').getBoundingClientRect();
      pin.owner = el;                                 // ป้ายห้ามทับหมุดของที่อื่น (หมุดตัวเองไม่นับ)
      boxes.push(pin);
      // เงื่อนไขเดียวกับกฎแสดงป้ายใน core/map.css
      const wants = cl.contains('is-selected') || (bldgMode && cl.contains('is-bldg'))
        || (zoom >= 2 && cl.contains('is-pin')) || zoom >= 3;
      if (wants) shown.push({ el, loc: state.idx.get(id) });
      else cl.remove('is-crowded');
    });
    // ลำดับ: ที่เลือก → ไม่จาง (ตรงผลค้นหา) → อาคารที่มีเลข (เลขน้อยก่อน) → หมุด pin → จุด dot
    const rank = m => (m.el.classList.contains('is-selected') ? 0 : 8) + (m.el.classList.contains('is-faded') ? 4 : 0)
      + (m.loc.number ? 0 : m.el.classList.contains('is-pin') ? 1 : 2);
    shown.sort((a, b) => rank(a) - rank(b) || byNumber(a.loc, b.loc));
    const pad = 3;
    const hit = (r, b) => r.left - pad < b.right && r.right + pad > b.left && r.top - pad < b.bottom && r.bottom + pad > b.top;
    shown.forEach(m => {
      const lab = m.el.querySelector('.cm-label');
      const r = lab.getBoundingClientRect();      // วัดได้แม้ป้ายยัง visibility:hidden
      const crowded = !m.el.classList.contains('is-selected') && boxes.some(b => b.owner !== m.el && hit(r, b));
      m.el.classList.toggle('is-crowded', crowded);
      if (!crowded) boxes.push(r);
    });
  }

  function onMapClick(e) {
    if (e.pin && state.idx.get(e.pin)) return select(e.pin);   // 3 มิติ: คลิกโดนอาคารที่มีหมุด
    if (e.shape) {
      const loc = state.data.locations.find(l => Array.isArray(l.shape) && l.shape.includes(e.shape) && l.position);
      if (loc) return select(loc.id);
    }
    if (state.view === 'list' && !state.q.trim() && state.type === 'all') return goIdle();
    if (isMobile() && state.sheet !== 'peek') setSheet('peek');
  }

  /** พื้นที่ที่แถบบน / dock / การ์ดบังอยู่ — flyTo และ fitPoints จะจัดหมุดไว้นอกพื้นที่นี้ */
  function mapPadding() {
    const H = window.innerHeight;
    const top = els.topbar.getBoundingClientRect().bottom + 8;
    const bottom = Math.max(0, H - els.dock.getBoundingClientRect().top) + 8;
    if (!isMobile()) {
      const right = state.view === 'idle' ? 0 : els.sheet.offsetWidth + 24;
      return { top, right, bottom, left: 0 };
    }
    return { top, right: 0, bottom: bottom + Math.min(sheetVisible(), H * 0.56), left: 0 };
  }

  // ═══════════════════════════════════════ views
  function showView(view) {
    state.view = view;
    app.dataset.view = view;
    els.list.hidden = view !== 'list';
    els.detail.hidden = view !== 'detail';
    els.route.hidden = view !== 'route';
    if (view !== 'route') mv && mv.clearRoute();
    els.scroll.scrollTop = 0;
    if (isMobile()) setSheet(state.sheet);          // ซ่อน/แสดงการ์ดตาม view — ผู้เรียกเปลี่ยนระดับต่อได้
  }

  // ─────────── list / search results
  function renderList() {
    const q = state.q.trim(), idx = state.idx, data = state.data;
    let html = `<div class="view-bar"><span class="view-bar-title">${icon('layers', 'i-sm')} รายการสถานที่</span>
      <button type="button" class="icon-btn" data-act="close-list" aria-label="ปิดรายการ">${icon('x')}</button></div>`;
    state.active = -1;

    if (q) {
      state.results = D.search(idx, q, { type: state.type });
      const typeNote = state.type !== 'all' ? ` ในหมวด “${esc(idx.category(state.type).label)}”` : '';
      html += `<div class="list-head"><h2>ผลการค้นหา</h2><span class="count">${state.results.length} รายการ${typeNote}</span></div>`;
      if (state.results.length) {
        html += `<div class="places" role="listbox" id="resultList" aria-label="ผลการค้นหา">` +
          state.results.map((r, i) => placeItem(r.loc, { q, via: r.via, i })).join('') + '</div>';
      } else {
        html += `<div class="empty">${icon('search')}<h3>ไม่พบ “${esc(q)}”</h3>
          <p>ลองพิมพ์คำอื่น เช่น เลขอาคาร (“อาคาร 3”), ชื่อหน่วยงาน (“การเงิน”) หรือสิ่งที่ต้องการ (“ห้องน้ำ”)</p>
          ${state.type !== 'all' ? '<button type="button" class="btn btn-ghost" data-act="clear-type">ค้นหาในทุกประเภท</button>' : ''}</div>`;
        html += popularBlock();
      }
    } else {
      state.results = [];
      if (state.type === 'all') {
        html += popularBlock();
        const pinned = idx.pinned();
        html += `<div class="list-head"><h2>สถานที่ทั้งหมด</h2><span class="count">${pinned.length} แห่ง</span></div>`;
        data.categories.forEach(c => {
          const group = pinned.filter(l => l.type === c.id).sort(byNumber);
          if (!group.length) return;
          html += `<h3 class="group-title"><span class="dot" style="--c:${esc(c.color)}"></span>${esc(c.label)}<span>${group.length}</span></h3>
            <div class="places">${group.map(l => placeItem(l)).join('')}</div>`;
        });
      } else {
        const cat = idx.category(state.type);
        const group = data.locations.filter(l => l.type === state.type).sort(byNumber);
        html += `<div class="list-head"><h2>${esc(cat.label)}</h2><span class="count">${group.length} รายการ</span>
          <button type="button" class="link-btn" data-act="clear-type">ดูทั้งหมด</button></div>`;
        html += `<div class="places">${group.map(l => placeItem(l)).join('')}</div>`;
      }
      html += campusCard();
    }
    els.list.innerHTML = html;
    els.q.setAttribute('aria-expanded', String(!!q));
    updateMarkerStates();
  }

  function byNumber(a, b) {
    const na = parseFloat(a.number), nb = parseFloat(b.number);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
    if (isNaN(na) !== isNaN(nb)) return isNaN(na) ? 1 : -1;
    return a.name.localeCompare(b.name, 'th');
  }

  const VIA = { keyword: 'คำที่เกี่ยวข้อง', room: 'ห้อง/ชั้น', dept: 'สังกัด', description: 'รายละเอียด', category: 'ประเภท' };

  function placeItem(loc, opt = {}) {
    const idx = state.idx, cat = idx.catOf(loc);
    const kids = idx.children(loc.id).length;
    // หน่วยงานในอาคาร → บอกว่าอยู่ที่ไหน (ตอบคำถาม "งานทะเบียนอยู่ตรงไหน") / สถานที่มีหมุด → ประเภท
    let sub = loc.within
      ? icon('map-pin', 'sub-ico') + esc(idx.where(loc))
      : esc(cat.label + (kids ? ` · ${kids} หน่วยงาน/ห้อง` : ''));
    if (opt.via && VIA[opt.via]) {
      const kw = opt.via === 'keyword' ? (loc.keywords || []).find(k => D.norm(k).includes(D.norm(opt.q))) : '';
      sub += ` <span class="via">· ${VIA[opt.via]}${kw ? ': ' + esc(kw) : ''}</span>`;
    }
    const id = opt.i !== undefined ? ` id="res-${opt.i}" role="option" aria-selected="false"` : '';
    return `<button type="button" class="place" data-id="${esc(loc.id)}"${id}>
      <span class="place-ico" style="--c:${esc(cat.color)}">${icon(idx.iconOf(loc))}</span>
      <span class="place-main"><span class="place-name">${highlight(loc.name, opt.q)}</span><span class="place-sub">${sub}</span></span>
      ${loc.number ? `<span class="place-num" title="หมายเลขบนแผนผัง">${esc(loc.number)}</span>` : ''}
      ${icon('chevron-right', 'place-go')}</button>`;
  }

  function highlight(text, q) {
    if (!q) return esc(text);
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
  }

  function popularBlock() {
    const pop = (state.data.meta.popular || []).map(id => state.idx.get(id)).filter(Boolean);
    if (!pop.length) return '';
    return `<div class="popular"><h3>${icon('star')}ค้นหาบ่อย</h3><div class="popular-list">` +
      pop.map(l => `<button type="button" class="pop" data-id="${esc(l.id)}" style="--c:${esc(state.idx.catOf(l).color)}">
        ${icon(state.idx.iconOf(l))}${esc(l.name)}</button>`).join('') + '</div></div>';
  }

  function campusCard() {
    const m = state.data.meta, c = m.campus;
    const tel = D.telHref(c.phone);
    return `<div class="campus-card">
      <h3>${esc(c.name || m.title)}</h3>
      ${c.address ? `<p>${icon('map-pin')}<span>${esc(c.address)}</span></p>` : ''}
      ${c.phone ? `<p>${icon('phone')}<span>${tel ? `<a href="${esc(tel)}">${esc(c.phone)}</a>` : esc(c.phone)}</span></p>` : ''}
      <a class="btn btn-block" href="${esc(D.mapsUrl(state.data, null))}" target="_blank" rel="noopener">
        ${icon('navigation')}นำทางมาวิทยาลัยด้วย Google Maps</a>
      ${m.notice ? `<p class="notice">${icon('info')}<span>${esc(m.notice)}</span></p>` : ''}
      ${m.updated ? `<p class="updated">ปรับปรุงข้อมูล ${esc(thaiDate(m.updated))}</p>` : ''}
    </div>`;
  }

  function thaiDate(iso) {
    const d = new Date(iso + 'T00:00:00');
    return isNaN(d) ? iso : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  // ─────────── detail
  function select(id, opt = {}) {
    const loc = state.idx.get(id);
    if (!loc) return;
    if (!opt.silent && state.selected && state.selected !== id && state.view === 'detail') state.stack.push(state.selected);
    if (!opt.silent && state.view !== 'detail') state.stack = [];
    state.selected = id;
    renderDetail(loc);
    showView('detail');
    const a = state.idx.anchor(loc);
    highlightAnchor(a);
    updateMarkerStates();
    if (isMobile()) setSheet('half', true);
    if (a) mv.flyTo(a.position.x, a.position.y, Math.max(2.4, Math.min(mv.zoomLevel(), 4)));
    if (!opt.keepHash) history.replaceState(null, '', '#' + encodeURIComponent(id));
  }

  function renderDetail(loc) {
    const idx = state.idx, cat = idx.catOf(loc), parent = idx.parent(loc);
    const kids = idx.children(loc.id);
    const campus = state.data.meta.campus;
    const phone = loc.phone || '';
    const tel = D.telHref(phone);
    const img = D.safeUrl(loc.image);
    const link = D.safeUrl(loc.link);
    const hasBack = state.stack.length > 0 || state.q.trim() || state.type !== 'all' || state.browse;

    const hero = img
      ? `<figure class="hero"><img src="${esc(img)}" alt="${esc(loc.name)}" loading="lazy" data-fallback></figure>`
      : heroFallback(loc, cat);

    const eyebrow = [cat.label, loc.number ? `หมายเลข ${loc.number} บนแผนผัง` : ''].filter(Boolean).join(' · ');
    const where = parent
      ? `<p class="where">${icon('map-pin')}<span>ตั้งอยู่ที่ <button type="button" class="inline-link" data-id="${esc(parent.id)}">${esc(parent.name)}</button>
         ${loc.floor ? ` · ชั้น ${esc(loc.floor)}` : ''}${loc.room ? ` · ${esc(loc.room)}` : ''}</span></p>` : '';

    const facts = [
      !parent && loc.floors ? ['stairs', 'จำนวนชั้น', `${esc(loc.floors)} ชั้น`] : null,
      !parent && loc.floor ? ['stairs', 'ชั้น', esc(loc.floor)] : null,
      loc.hours ? ['clock', 'เวลาทำการ', esc(loc.hours)] : null,
      phone ? ['phone', 'โทรศัพท์', tel ? `<a href="${esc(tel)}">${esc(phone)}</a>` : esc(phone)] : null,
      loc.department ? ['users', 'สังกัด', esc(loc.department)] : null,
      loc.accessibility ? ['accessible', 'การเข้าถึง', esc(loc.accessibility)] : null,
      link ? ['globe', 'เว็บไซต์', `<a href="${esc(link)}" target="_blank" rel="noopener">เปิดหน้าเว็บ ${icon('external', 'i-sm')}</a>`] : null
    ].filter(Boolean);

    let unitsHtml = '';
    if (kids.length) {
      const floors = new Map();
      kids.forEach(k => {
        const f = k.floor ? `ชั้น ${k.floor}` : 'ไม่ระบุชั้น';
        if (!floors.has(f)) floors.set(f, []);
        floors.get(f).push(k);
      });
      unitsHtml = `<section class="d-section"><h3>หน่วยงานและห้องในอาคาร <span class="count">${kids.length}</span></h3>` +
        [...floors].map(([f, list]) => `<div class="floor"><span class="floor-label">${esc(f)}</span><div class="floor-items">` +
          list.map(k => `<button type="button" class="unit" data-id="${esc(k.id)}">
            <span class="unit-ico" style="--c:${esc(idx.catOf(k).color)}">${icon(idx.iconOf(k))}</span>
            <span><strong>${esc(k.name)}</strong>${k.room ? `<small>${esc(k.room)}</small>` : ''}</span>${icon('chevron-right', 'place-go')}</button>`).join('') +
          '</div></div>').join('') + '</section>';
    }

    const near = idx.nearby(loc, 5).filter(n => n.id !== (parent && parent.id));
    const nearHtml = near.length ? `<section class="d-section"><h3>สถานที่ใกล้เคียง</h3><div class="near">` +
      near.slice(0, 4).map(n => `<button type="button" class="pop" data-id="${esc(n.id)}" style="--c:${esc(idx.catOf(n).color)}">
        ${icon(idx.iconOf(n))}${esc(n.name)}</button>`).join('') + '</div></section>' : '';

    const contact = !phone && campus.phone && (loc.type === 'office' || kids.some(k => k.type === 'office'))
      ? `<p class="hint">${icon('phone')}<span>ติดต่อผ่านเบอร์กลางของวิทยาลัย <a href="${esc(D.telHref(campus.phone))}">${esc(campus.phone)}</a></span></p>` : '';

    els.detail.innerHTML = `
      <div class="view-bar">
        ${hasBack ? `<button type="button" class="icon-btn" data-act="back" aria-label="ย้อนกลับ">${icon('arrow-left')}</button>` : ''}
        <span class="view-bar-title">${esc(cat.label)}</span>
        <button type="button" class="icon-btn" data-act="share" aria-label="แชร์ลิงก์สถานที่นี้" title="แชร์ / คัดลอกลิงก์">${icon('share')}</button>
        <button type="button" class="icon-btn" data-act="close" aria-label="ปิด">${icon('x')}</button>
      </div>
      <article class="detail" aria-labelledby="dTitle">
        ${hero}
        <header class="d-head">
          <p class="eyebrow" style="--c:${esc(cat.color)}">${icon(idx.iconOf(loc))}${esc(eyebrow)}</p>
          <h2 id="dTitle">${esc(loc.name)}</h2>
          ${where}
        </header>
        <div class="actions">
          <button type="button" class="act act-primary" data-act="route">${icon('route')}<span>เส้นทางเดิน</span></button>
          <a class="act" href="${esc(D.mapsUrl(state.data, loc))}" target="_blank" rel="noopener">${icon('navigation')}<span>Google Maps</span></a>
          ${tel ? `<a class="act" href="${esc(tel)}">${icon('phone')}<span>โทร</span></a>` : ''}
          <button type="button" class="act" data-act="share">${icon('link')}<span>คัดลอกลิงก์</span></button>
        </div>
        ${loc.description ? `<p class="desc">${esc(loc.description)}</p>` : ''}
        ${facts.length ? `<dl class="facts">${facts.map(f => `<div>${icon(f[0])}<dt>${f[1]}</dt><dd>${f[2]}</dd></div>`).join('')}</dl>` : ''}
        ${contact}
        ${unitsHtml}
        ${nearHtml}
        ${loc.sample ? `<p class="sample">${icon('alert')}<span>ข้อมูลตัวอย่าง — อยู่ระหว่างตรวจสอบกับหน่วยงาน</span></p>` : ''}
      </article>`;

    const im = els.detail.querySelector('img[data-fallback]');
    if (im) im.addEventListener('error', () => { im.closest('figure').outerHTML = heroFallback(loc, cat); }, { once: true });
  }

  function heroFallback(loc, cat) {
    const a = state.idx.anchor(loc) || loc;
    return `<figure class="hero hero-fallback" style="--c:${esc(cat.color)}" aria-hidden="true">
      <span class="hero-icon">${icon(state.idx.iconOf(loc))}</span>
      ${a.number ? `<span class="hero-num"><small>อาคาร/จุดที่</small>${esc(a.number)}</span>` : ''}
    </figure>`;
  }

  function goBack() {
    const prev = state.stack.pop();
    if (prev && state.idx.get(prev)) return select(prev, { silent: true });
    closeDetail();
  }

  /** ปิดข้อมูลสถานที่ — คงคำค้นและตัวกรองไว้ ผู้ใช้กลับไปเลือกผลอื่นต่อได้ทันที */
  function closeDetail() {
    state.selected = null;
    state.stack = [];
    mv.highlightShapes([]);
    history.replaceState(null, '', location.pathname + location.search);
    if (!state.q.trim() && state.type === 'all' && !state.browse) return goIdle();
    showView('list');
    renderList();
    if (isMobile()) setSheet('half');
  }

  // ─────────── route (เส้นทางเดินภายในวิทยาลัย)
  function openRoute(toId) {
    const meta = state.data.meta;
    state.routeTo = toId;
    const start = meta.routeStart && state.idx.get(meta.routeStart) ? meta.routeStart : '';
    state.routeFrom = start && start !== toId ? start : (state.routeFrom !== toId ? state.routeFrom : '');
    showView('route');
    renderRoute();
    if (isMobile()) setSheet('half');
  }

  function routeOptions(selected) {
    const idx = state.idx, groups = [];
    state.data.categories.forEach(c => {
      const list = state.data.locations.filter(l => l.type === c.id && idx.anchor(l)).sort(byNumber);
      if (!list.length) return;
      groups.push(`<optgroup label="${esc(c.label)}">` + list.map(l =>
        `<option value="${esc(l.id)}"${l.id === selected ? ' selected' : ''}>${esc((l.number ? l.number + ' · ' : '') + l.name)}${l.within ? ' (' + esc(idx.parent(l).name) + ')' : ''}</option>`).join('') + '</optgroup>');
    });
    return groups.join('');
  }

  function renderRoute() {
    const idx = state.idx;
    const from = idx.get(state.routeFrom), to = idx.get(state.routeTo);
    let result = '';
    mv.clearRoute();
    if (from && to) {
      const r = D.route(idx, from, to);
      if (r) {
        mv.drawRoute(r.points);
        mv.fitPoints(r.points);
        const toAnchor = idx.anchor(to);
        highlightAnchor(toAnchor);
        state.selected = to.id;
        updateMarkerStates();
        const mins = r.meters ? Math.max(1, Math.round(r.meters / 70)) : 0;   // เดินเฉลี่ย ~70 ม./นาที
        const summary = r.meters
          ? `<strong>${r.meters.toLocaleString('th-TH')} ม.</strong><span>เดินประมาณ ${mins} นาที</span>`
          : `<strong>เส้นทางเดิน</strong><span>ตามเส้นสีบนแผนผัง</span>`;
        const steps = [`<li class="s-start"><b>เริ่มที่</b> ${esc(from.name)}${from.within ? ` <small>${esc(idx.where(from))}</small>` : ''}</li>`]
          .concat(r.via.map(v => `<li><b>ผ่าน</b> ${esc(v.name)}</li>`))
          .concat([`<li class="s-end"><b>ถึง</b> ${esc(to.name)}${to.within ? ` <small>${esc(idx.where(to))}</small>` : ''}</li>`]);
        result = `<div class="route-summary">${icon('route')}<div>${summary}</div></div><ol class="route-steps">${steps.join('')}</ol>
          ${!r.meters ? '' : '<p class="hint">ระยะทางและเวลาเป็นค่าประมาณจากแผนผัง</p>'}`;
      }
    } else {
      result = `<p class="hint">${icon('info')}<span>เลือกจุดเริ่มต้นและปลายทาง ระบบจะแสดงเส้นทางเดินภายในวิทยาลัยบนแผนผัง</span></p>`;
    }
    els.route.innerHTML = `
      <div class="view-bar">
        <button type="button" class="icon-btn" data-act="route-back" aria-label="ย้อนกลับ">${icon('arrow-left')}</button>
        <span class="view-bar-title">เส้นทางภายในวิทยาลัย</span>
        <button type="button" class="icon-btn" data-act="close" aria-label="ปิด">${icon('x')}</button>
      </div>
      <div class="route">
        <div class="route-form">
          <label class="route-field"><span class="route-dot is-start"></span><span class="sr">จาก</span>
            <select id="routeFrom" aria-label="จุดเริ่มต้น"><option value="">— เลือกจุดเริ่มต้น —</option>${routeOptions(state.routeFrom)}</select></label>
          <label class="route-field"><span class="route-dot is-end"></span><span class="sr">ไปยัง</span>
            <select id="routeTo" aria-label="ปลายทาง"><option value="">— เลือกปลายทาง —</option>${routeOptions(state.routeTo)}</select></label>
          <button type="button" class="icon-btn route-swap" data-act="swap" aria-label="สลับจุดเริ่มต้นกับปลายทาง" title="สลับ">${icon('swap')}</button>
        </div>
        ${result}
        <a class="btn btn-ghost btn-block" href="${esc(D.mapsUrl(state.data, to))}" target="_blank" rel="noopener">
          ${icon('navigation')}มาจากนอกวิทยาลัย? นำทางด้วย Google Maps</a>
      </div>`;
  }

  // ═══════════════════════════════════════ events
  function bindUi() {
    els.q.addEventListener('input', () => {
      state.q = els.q.value;
      els.qClear.hidden = !state.q;
      if (state.q.trim()) state.browse = true;         // ลบคำค้นจนหมดแล้วยังเห็นรายการ ไม่ให้การ์ดหายกลางคัน
      refreshList();
      if (isMobile() && state.view === 'list') setSheet('full');
    });
    // แตะช่องค้นหา = เปิดการ์ด "ค้นหาบ่อย" + รายการทั้งหมดรอไว้
    els.q.addEventListener('focus', () => {
      if (state.view === 'idle') openBrowse();
      if (isMobile() && state.view === 'list') setSheet('full');
    });
    els.q.addEventListener('keydown', onSearchKey);
    els.qClear.addEventListener('click', () => {
      els.q.value = ''; state.q = ''; els.qClear.hidden = true;
      refreshList(); els.q.focus();
    });
    $('#browseBtn').addEventListener('click', toggleBrowse);

    els.chips.addEventListener('click', e => {
      const b = e.target.closest('.chip');
      if (b) setType(b.dataset.type);
    });
    // เลื่อนแถบตัวกรองแนวนอนด้วยล้อเมาส์
    els.chips.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { els.chips.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });

    els.sheet.addEventListener('click', e => {
      const t = e.target.closest('[data-id], [data-act]');
      if (!t) return;
      if (t.dataset.act) return action(t.dataset.act, t);
      if (state.view === 'route') return;
      select(t.dataset.id);
    });
    els.sheet.addEventListener('change', e => {
      if (e.target.id === 'routeFrom') { state.routeFrom = e.target.value; renderRoute(); }
      if (e.target.id === 'routeTo') { state.routeTo = e.target.value; renderRoute(); }
    });

    $('#zoomIn').addEventListener('click', () => mv.zoomBy(1.6, undefined, undefined, true));
    $('#zoomOut').addEventListener('click', () => mv.zoomBy(1 / 1.6, undefined, undefined, true));
    $('#zoomFit').addEventListener('click', () => mv.fitAll(true));
    let labelsOn = false;
    try { labelsOn = localStorage.getItem(LABELS_KEY) === '1'; } catch (e) {}
    setLabels(labelsOn);
    $('#labelsToggle').addEventListener('click', () => setLabels(!mv.vp.hasAttribute('data-labels'), true));

    document.addEventListener('keydown', e => {
      const typing = /^(input|textarea|select)$/i.test(e.target.tagName);
      if (e.key === '/' && !typing) { e.preventDefault(); els.q.focus(); els.q.select(); }
      else if ((e.key === 'l' || e.key === 'L') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) setLabels(!mv.vp.hasAttribute('data-labels'), true);
      else if (e.key === 'Escape' && !typing && state.view === 'list') { e.preventDefault(); closeList(); }
      else if (e.key === 'Escape' && !typing && state.view !== 'idle') { e.preventDefault(); state.view === 'route' ? action('route-back') : goBack(); }
    });
  }

  /** ปุ่ม "แสดงชื่ออาคารทั้งหมด" — โชว์ชื่อเฉพาะหมุดประเภทอาคาร (BUILDING_TYPES) ทุกระดับซูม */
  function setLabels(on, remember) {
    const btn = $('#labelsToggle');
    [mv2, mv3].forEach(v => { if (v) on ? v.vp.setAttribute('data-labels', 'bldg') : v.vp.removeAttribute('data-labels'); });
    btn.setAttribute('aria-pressed', String(on));
    btn.title = (on ? 'ซ่อนชื่ออาคาร' : 'แสดงชื่ออาคารทั้งหมด') + ' (L)';
    btn.setAttribute('aria-label', on ? 'ซ่อนชื่ออาคาร' : 'แสดงชื่ออาคารทั้งหมด');
    if (remember) try { localStorage.setItem(LABELS_KEY, on ? '1' : '0'); } catch (e) {}
    scheduleDeclutter();
  }

  function action(act) {
    if (act === 'back') goBack();
    else if (act === 'close') { mv.clearRoute(); closeDetail(); }
    else if (act === 'share') share();
    else if (act === 'route') openRoute(state.selected);
    else if (act === 'route-back') { const id = state.routeTo || state.selected; id ? select(id, { silent: true }) : closeDetail(); }
    else if (act === 'swap') { [state.routeFrom, state.routeTo] = [state.routeTo, state.routeFrom]; renderRoute(); }
    else if (act === 'clear-type') setType('all');
    else if (act === 'close-list') closeList();
  }

  function onSearchKey(e) {
    const items = [...els.list.querySelectorAll('#resultList .place')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      state.active = (state.active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((b, i) => b.setAttribute('aria-selected', String(i === state.active)));
      items[state.active].scrollIntoView({ block: 'nearest' });
      els.q.setAttribute('aria-activedescendant', items[state.active].id);
    } else if (e.key === 'Enter') {
      const b = items[Math.max(0, state.active)];
      if (b) { e.preventDefault(); select(b.dataset.id); if (isMobile()) els.q.blur(); }
    } else if (e.key === 'Escape') {
      if (els.q.value) { els.q.value = ''; state.q = ''; els.qClear.hidden = true; refreshList(); }
      else { els.q.blur(); if (state.view === 'list' && state.type === 'all') goIdle(); }
    }
  }

  async function share() {
    const loc = state.idx.get(state.selected);
    const url = location.href.split('#')[0] + (loc ? '#' + encodeURIComponent(loc.id) : '');
    if (navigator.share && isMobile()) {
      try { await navigator.share({ title: loc ? loc.name : document.title, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch (e) {
      const t = document.createElement('textarea');
      t.value = url; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } catch (err) { /* ไม่รองรับ */ }
      t.remove();
    }
    toast('คัดลอกลิงก์ของสถานที่นี้แล้ว');
  }

  let toastT = 0;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('is-on');
    clearTimeout(toastT);
    toastT = setTimeout(() => els.toast.classList.remove('is-on'), 2400);
  }

  function openFromHash() {
    // รับทั้ง #รหัส และแบบเดิม #place=รหัส
    const m = location.hash.match(/^#(?:place=)?([^&=]+)$/);
    if (!m) return;
    const id = decodeURIComponent(m[1]);
    if (state.idx.get(id) && id !== state.selected) select(id, { keepHash: true });
  }

  // ═══════════════════════════════════════ bottom sheet (มือถือ)
  function sheetOffsets() {
    const H = els.sheet.offsetHeight;
    return { full: 0, half: Math.max(0, H - Math.round(app.clientHeight * 0.5)), peek: Math.max(0, H - PEEK) };
  }

  function sheetVisible() {
    if (!isMobile() || state.view === 'idle') return 0;
    return els.sheet.offsetHeight - (sheetOffsets()[state.sheet] || 0);
  }

  function setSheet(s, animate = true) {
    if (!isMobile()) return;
    state.sheet = s;
    app.dataset.sheet = s;
    els.sheet.classList.toggle('no-anim', !animate);
    const idle = state.view === 'idle';
    const y = idle ? els.sheet.offsetHeight + 24 : sheetOffsets()[s];   // idle = เลื่อนพ้นขอบล่าง
    els.sheet.style.transform = `translateY(${y}px)`;
    app.style.setProperty('--sheet-visible', (idle ? 0 : els.sheet.offsetHeight - y) + 'px');
    els.sheet.setAttribute('aria-expanded', String(!idle && s !== 'peek'));
  }

  function setupSheet() {
    const handle = $('#sheetHandle');
    let drag = null;

    const start = e => {
      if (!isMobile() || state.view === 'idle') return;
      // ลากได้จากที่จับ หรือจากเนื้อหาเมื่อเลื่อนอยู่บนสุดแล้ว (ไม่แย่งการเลื่อนรายการ)
      const fromHandle = e.target.closest('#sheetHandle, .view-bar, .list-head');
      if (!fromHandle && (state.sheet === 'full' && els.scroll.scrollTop > 0)) return;
      if (!fromHandle && state.sheet === 'full') return;
      if (e.target.closest('button, a, select, input') && !fromHandle) return;
      drag = { y: e.clientY, base: sheetOffsets()[state.sheet], last: e.clientY, t: performance.now(), v: 0, moved: false, id: e.pointerId };
    };
    const move = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dy) < 6) return;
      if (!drag.moved) { drag.moved = true; els.sheet.classList.add('no-anim'); try { els.sheet.setPointerCapture(e.pointerId); } catch (err) { /* */ } }
      const now = performance.now();
      drag.v = (e.clientY - drag.last) / Math.max(1, now - drag.t);
      drag.last = e.clientY; drag.t = now;
      const off = sheetOffsets();
      const y = Math.min(off.peek, Math.max(0, drag.base + dy));
      els.sheet.style.transform = `translateY(${y}px)`;
      e.preventDefault();
    };
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      if (!d.moved) return;
      const off = sheetOffsets();
      const y = Math.min(off.peek, Math.max(0, d.base + (e.clientY - d.y)));
      let target;
      if (Math.abs(d.v) > 0.5) {                           // ปัดเร็ว → ไปขั้นถัดไปตามทิศ
        const order = ['full', 'half', 'peek'];
        const cur = order.indexOf(state.sheet);
        target = order[Math.max(0, Math.min(2, cur + (d.v > 0 ? 1 : -1)))];
        if (d.v > 0 && y > off.half) target = 'peek';
        if (d.v < 0 && y < off.half) target = 'full';
      } else {
        target = Object.keys(off).reduce((a, b) => Math.abs(off[a] - y) < Math.abs(off[b] - y) ? a : b);
      }
      setSheet(target);
      // ปล่อยนิ้วหลังลากแผง ไม่ให้กลายเป็นการคลิกรายการที่อยู่ใต้นิ้ว
      // (click ถ้ามีจะตามมาทันทีใน task เดียวกัน — ถอดตัวดักออกหลังจากนั้น ไม่ให้ค้างไปกินการแตะครั้งถัดไป)
      const swallow = ev => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    };
    els.sheet.addEventListener('pointerdown', start);
    els.sheet.addEventListener('pointermove', move);
    els.sheet.addEventListener('pointerup', end);
    els.sheet.addEventListener('pointercancel', end);

    const toggle = () => setSheet(state.sheet === 'peek' ? 'half' : state.sheet === 'half' ? 'full' : 'peek');
    handle.addEventListener('click', e => { if (!drag) toggle(); e.stopPropagation(); });
    handle.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });

    const apply = () => {
      if (isMobile()) setSheet(state.sheet, false);
      else { els.sheet.style.transform = ''; app.style.removeProperty('--sheet-visible'); }
    };
    mobile.addEventListener('change', apply);
    window.addEventListener('resize', () => { if (isMobile()) setSheet(state.sheet, false); });
    apply();
  }
})();
