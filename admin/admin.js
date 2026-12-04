/*!
 * Campus Map — หน้าจัดการข้อมูล (ไม่มี backend)
 * แก้ไขในเบราว์เซอร์ → บันทึกร่างอัตโนมัติ (localStorage) → Export ได้ไฟล์ locations.json → อัปโหลดทับไฟล์บนเว็บ
 *
 * แท็บ: สถานที่ (เพิ่ม/แก้/ลบ/ลากหมุด) · ประเภท · ทางเดิน (เครือข่ายเส้นทาง) · ตั้งค่า (meta) · ตรวจข้อมูล
 * field ที่หน้านี้ไม่รู้จักจะถูกเก็บไว้ตามเดิมเมื่อ Export
 */
(() => {
  'use strict';

  const D = CM.data, esc = D.esc, icon = CM.icon;
  const BASE = '../';
  const DRAFT_KEY = 'cm-admin-draft';
  const PREVIEW_KEY = 'cm-preview-data';
  const MAPFILE_KEY = 'cm-admin-mapfile';
  const SERVER = BASE + '../admin/campus-map/';  // CampusMapController ของเว็บ sbtc (ไม่มี = บันทึกด้วย Export แทน)   // ภาพแผนผังที่นำเข้าแต่ยังไม่ได้อัปโหลด {path, dataUrl}
  const LOC_ORDER = ['id', 'name', 'type', 'number', 'icon', 'position', 'within', 'floor', 'room', 'floors', 'shape',
    'description', 'department', 'phone', 'hours', 'accessibility', 'image', 'link', 'geo', 'keywords', 'sample'];

  const $ = (s, r = document) => r.querySelector(s);
  const els = {
    panel: $('#panel'), status: $('#status'), hint: $('#hint'), draftBar: $('#draftBar'), dialog: $('#dialog'),
    toast: $('#toast'), undo: $('#btnUndo'), redo: $('#btnRedo'), issues: $('#issueCount'), file: $('#importFile'), ref: $('#refOpacity'),
    mapFile: $('#mapFile')
  };

  const S = {
    data: null, idx: null, serverPrint: '', exportedPrint: null, loadError: '',
    tab: 'places', selected: null, mode: null, filter: '',
    undo: [], redo: [], snapTaken: false,
    pathSel: null, connect: false, testFrom: '', testTo: '',
    shapeIds: new Set(),
    mapFile: null, quickAdd: false,
    server: null,            // null = ไม่มีระบบบันทึกบนเซิร์ฟเวอร์ · {loggedIn, canSave, csrf, revision, problem, user, maxPost}
    baseRevision: '',        // revision ของ locations.json ที่เปิดมาแก้ — ใช้กันบันทึกทับงานคนอื่น
    pendingImages: new Map(), // path ใน images/ → File ที่เลือกจากเครื่อง รออัปโหลดตอนบันทึก/Export
    saving: false
  };
  let mv, markers, nodes, edgesG;

  init();

  // ═══════════════════════════════════════ boot
  async function init() {
    CM.hydrateIcons();
    await probeServer();
    let raw;
    try {
      const res = await fetch(BASE + 'locations.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`โหลด locations.json ไม่สำเร็จ (HTTP ${res.status})`);
      const text = await res.text();
      raw = JSON.parse(text);
      // revision ของไฟล์ที่เปิดมาแก้จริง ๆ (sha1 แบบเดียวกับเซิร์ฟเวอร์) — ใช้กันบันทึกทับงานที่คนอื่นบันทึกระหว่างนี้
      const rev = await sha1(text);
      if (rev) S.baseRevision = rev;
    } catch (err) {
      S.loadError = err.message + ' — เริ่มจากข้อมูลว่าง หรือกด Import เพื่อเปิดไฟล์จากเครื่อง';
      raw = { locations: [] };
    }
    setData(D.normalize(raw));
    S.serverPrint = fingerprint(S.data);
    await restoreMapFile();

    mv = new CM.MapView($('#map'), { onBackgroundClick: onMapClick, maxZoom: 10 });
    markers = mv.layer('markers');
    nodes = mv.layer('nodes');
    edgesG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    edgesG.setAttribute('class', 'bo-edges');
    mv.overlay.appendChild(edgesG);

    bind();
    await loadMap();
    after();
    checkDraft();
    if (S.loadError) toast(S.loadError, 'warn', 8000);
  }

  function setData(data) {
    S.data = data;
    if (mv && mv.W) D.setMapRatio(S.data, mv.H / mv.W);
    S.idx = D.createIndex(S.data);
  }

  async function loadMap() {
    try {
      await mv.load(mapSrc());
      D.setMapRatio(S.data, mv.H / mv.W);
      S.shapeIds = mv.shapeIds();
    } catch (err) {
      toast(err.message, 'error', 8000);
    }
    applyReference();
  }

  /** ที่อยู่แผนผังที่ใช้แสดง — ภาพที่เพิ่งนำเข้า (ยังไม่ได้อัปโหลด) ใช้ข้อมูลในเครื่องแทนไฟล์บนเว็บ */
  function mapSrc() {
    const src = S.data.meta.map.src || 'campus.svg';
    return S.mapFile && S.mapFile.path === src ? S.mapFile.dataUrl : resolve(src);
  }

  /** เปิดหน้าใหม่แล้วยังเห็นภาพที่นำเข้าค้างไว้ — ทิ้งเมื่อไฟล์นั้นขึ้นเว็บแล้ว */
  async function restoreMapFile() {
    let mf = null;
    try { mf = JSON.parse(localStorage.getItem(MAPFILE_KEY) || 'null'); } catch (e) { mf = null; }
    if (!mf || !mf.path || !mf.dataUrl) return;
    try {
      const res = await fetch(resolve(mf.path), { method: 'HEAD', cache: 'no-cache' });
      if (res.ok) { localStorage.removeItem(MAPFILE_KEY); return; }
    } catch (e) { /* ออฟไลน์ — ใช้ภาพในเครื่องต่อ */ }
    S.mapFile = mf;
  }

  function readDataUrl(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.readAsDataURL(file);
    });
  }

  /** นำเข้าภาพแผนผัง PNG/JPG/SVG — หมุด ทางเดิน และข้อมูลอื่นคงเดิม (ตำแหน่งเป็น % จึงลากปรับให้ตรงภาพใหม่ได้) */
  async function importMap() {
    const file = els.mapFile.files && els.mapFile.files[0];
    els.mapFile.value = '';
    if (!file) return;
    const ext = (file.name.match(/\.(png|jpe?g|webp|svg)$/i) || [])[1];
    if (!ext) return toast('รองรับเฉพาะไฟล์ PNG, JPG, WebP หรือ SVG', 'error');
    let base = file.name.slice(0, -ext.length - 1).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!base) base = 'campus-plan';
    const path = `images/${base}.${ext.toLowerCase()}`;
    let dataUrl;
    try { dataUrl = await readDataUrl(file); } catch (err) { return toast('อ่านไฟล์ไม่ได้: ' + err.message, 'error'); }

    const prev = S.mapFile, oldSrc = S.data.meta.map.src;
    snapshot();
    S.mapFile = { path, dataUrl };
    S.data.meta.map.src = path;
    try {
      await mv.load(dataUrl);
    } catch (err) {
      S.data.meta.map.src = oldSrc;
      S.mapFile = prev;
      S.undo.pop();
      updateUndoButtons();
      await loadMap();
      return toast('เปิดภาพแผนผังไม่ได้: ' + err.message, 'error', 6000);
    }
    D.setMapRatio(S.data, mv.H / mv.W);
    S.shapeIds = mv.shapeIds();
    after();
    let kept = true;
    try { localStorage.setItem(MAPFILE_KEY, JSON.stringify(S.mapFile)); } catch (e) { kept = false; }
    ask({
      title: 'เปลี่ยนแผนผังแล้ว',
      body: `ใช้ภาพ “${file.name}” (${mv.W}×${mv.H}) เป็นแผนผัง — หมุดเดิมยังอยู่ครบ ให้ลากไปวางให้ตรงกับภาพใหม่ ` +
        'และมาร์กจุดเพิ่มด้วยปุ่ม “เพิ่มสถานที่” (คลิกจุด → พิมพ์ชื่อ → Enter แล้วคลิกจุดถัดไปได้เลย) · ' +
        `ตอน Export ระบบจะดาวน์โหลดไฟล์ภาพ “${path.slice(7)}” ให้ด้วย ให้อัปโหลดไปไว้ที่ campus-map/images/` +
        (kept ? '' : ' · ภาพใหญ่เกินกว่าจะจำไว้ในเบราว์เซอร์ ถ้าปิดหน้านี้ก่อน Export ต้องนำเข้าภาพใหม่อีกครั้ง') +
        (S.shapeIds.size ? '' : ' · ภาพแบบ PNG/JPG ไม่มีรูปอาคารให้ไฮไลต์ แต่หมุดและการค้นหาใช้ได้ตามปกติ'),
      ok: 'เริ่มจัดหมุด', cancel: ''
    });
  }

  /** ภาพแผนผังที่นำเข้าแล้วยังไม่ได้อัปโหลด (และยังเป็นแผนผังที่ใช้อยู่) */
  function pendingMap() {
    return S.mapFile && S.mapFile.path === S.data.meta.map.src ? S.mapFile : null;
  }

  /** path ในไฟล์ข้อมูลอ้างอิงจากโฟลเดอร์ campus-map/ — หน้านี้อยู่ใน admin/ จึงต้องเติม ../ */
  function resolve(u) {
    u = D.safeUrl(u);
    if (!u) return '';
    return /^(https?:|\/)/i.test(u) ? u : BASE + u;
  }

  // ═══════════════════════════════════════ state changes
  /** เรียกหลังข้อมูลเปลี่ยนทุกครั้ง — panel:false ตอนพิมพ์ในฟอร์ม (ไม่วาดฟอร์มใหม่ ไม่ให้เคอร์เซอร์หลุด) */
  function after(opt = {}) {
    S.idx = D.createIndex(S.data);
    if (S.selected && !S.idx.get(S.selected)) S.selected = null;
    renderMarkers();
    renderPaths();
    if (opt.panel !== false) renderPanel();
    highlightSelected();
    updateStatus();
    updateIssues();
    scheduleDraft();
  }

  function snapshot() {
    S.undo.push(serialize(S.data));
    if (S.undo.length > 100) S.undo.shift();
    S.redo = [];
    updateUndoButtons();
  }

  function mutate(fn, opt) {
    snapshot();
    fn();
    after(opt);
  }

  function undo(redo) {
    const from = redo ? S.redo : S.undo, to = redo ? S.undo : S.redo;
    if (!from.length) return;
    to.push(serialize(S.data));
    const prevSrc = S.data.meta.map.src;
    setData(D.normalize(JSON.parse(from.pop())));
    updateUndoButtons();
    after();
    if (S.data.meta.map.src !== prevSrc) loadMap();
    toast(redo ? 'ทำซ้ำแล้ว' : 'ย้อนกลับแล้ว');
  }

  function updateUndoButtons() {
    els.undo.disabled = !S.undo.length;
    els.redo.disabled = !S.redo.length;
  }

  // ═══════════════════════════════════════ serialize / draft / status
  function cleanLoc(l) {
    const o = {};
    const keys = LOC_ORDER.concat(Object.keys(l).filter(k => !LOC_ORDER.includes(k)));
    keys.forEach(k => {
      const v = l[k];
      if (v === undefined || v === null || v === '' || v === false) return;
      if (Array.isArray(v) && !v.length) return;
      o[k] = v;
    });
    return o;
  }

  function exportObject(data) {
    const out = { version: data.version || 1, meta: data.meta, categories: data.categories, locations: data.locations.map(cleanLoc), paths: data.paths };
    Object.keys(data).forEach(k => { if (!(k in out)) out[k] = data[k]; });
    return out;
  }

  function serialize(data) { return JSON.stringify(exportObject(data), null, 2) + '\n'; }

  /** ใช้เทียบว่าข้อมูลเปลี่ยนไหม (ไม่นับวันที่ปรับปรุง) */
  function fingerprint(data) {
    const o = exportObject(data);
    return JSON.stringify(Object.assign({}, o, { meta: Object.assign({}, o.meta, { updated: '' }) }));
  }

  let draftT = 0;
  function scheduleDraft() {
    clearTimeout(draftT);
    draftT = setTimeout(() => {
      try {
        if (fingerprint(S.data) === S.serverPrint) localStorage.removeItem(DRAFT_KEY);
        else localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), text: serialize(S.data) }));
      } catch (e) { /* โหมดส่วนตัว/พื้นที่เต็ม — ข้าม */ }
    }, 400);
  }

  function checkDraft() {
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { draft = null; }
    if (!draft || !draft.text) return;
    let data;
    try { data = D.normalize(JSON.parse(draft.text)); } catch (e) { return; }
    if (fingerprint(data) === S.serverPrint) return;
    const when = new Date(draft.savedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
    els.draftBar.innerHTML = `${icon('alert')}<span>พบงานที่แก้ค้างไว้ในเบราว์เซอร์นี้ (บันทึกเมื่อ ${esc(when)}) ซึ่งยังไม่ตรงกับไฟล์บนเว็บ</span>
      <button type="button" class="bo-btn bo-primary" data-draft="use">ใช้งานที่แก้ค้างไว้</button>
      <button type="button" class="bo-btn" data-draft="drop">ทิ้ง ใช้ไฟล์บนเว็บ</button>`;
    els.draftBar.hidden = false;
    els.draftBar.onclick = async e => {
      const b = e.target.closest('[data-draft]');
      if (!b) return;
      if (b.dataset.draft === 'use') {
        snapshot();
        const prevSrc = S.data.meta.map.src;
        setData(data);
        after();
        if (data.meta.map.src !== prevSrc) loadMap();
        toast('เปิดงานที่แก้ค้างไว้แล้ว');
      } else if (await ask({ title: 'ทิ้งงานที่แก้ค้างไว้?', body: 'การแก้ไขที่ยังไม่ได้ Export ในเบราว์เซอร์นี้จะหายไป', ok: 'ทิ้งงาน', danger: true })) {
        try { localStorage.removeItem(DRAFT_KEY); } catch (err) { /* */ }
      } else return;
      els.draftBar.hidden = true;
    };
  }

  function updateStatus() {
    const print = fingerprint(S.data);
    let cls = 'is-clean', text = 'ตรงกับไฟล์บนเว็บ';
    if (print !== S.serverPrint) {
      if (print === S.exportedPrint) { cls = 'is-exported'; text = 'Export แล้ว — รออัปโหลดขึ้นเว็บ'; }
      else { cls = 'is-dirty'; text = canSave() ? 'มีการแก้ไขที่ยังไม่ได้บันทึกขึ้นเว็บ' : 'มีการแก้ไขที่ยังไม่ได้ Export'; }
    }
    els.status.className = 'bo-status ' + cls;
    els.status.textContent = text;
  }

  function isDirty() {
    const p = fingerprint(S.data);
    return p !== S.serverPrint && p !== S.exportedPrint;
  }

  function updateIssues() {
    const issues = D.validate(S.data, S.shapeIds.size ? S.shapeIds : null);
    const errors = issues.filter(i => i.level === 'error').length;
    els.issues.hidden = !issues.length;
    els.issues.textContent = String(issues.length);
    els.issues.classList.toggle('is-error', errors > 0);
    return issues;
  }

  // ═══════════════════════════════════════ map: markers
  function renderMarkers() {
    markers.clear();
    S.idx.pinned().forEach(loc => {
      const cat = S.idx.catOf(loc);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cm-marker ' + (cat.marker === 'dot' ? 'is-dot' : 'is-pin');
      b.style.zIndex = String(Math.round(loc.position.y * 10) + (cat.marker === 'dot' ? 0 : 1000));
      b.setAttribute('aria-label', `${loc.name} — ลากเพื่อย้าย, ลูกศรเพื่อขยับทีละนิด`);
      b.innerHTML = `<span class="cm-pin" style="--c:${esc(cat.color)}">${icon(S.idx.iconOf(loc))}</span>` +
        (loc.number ? `<span class="cm-num">${esc(loc.number)}</span>` : '') + `<span class="cm-label">${esc(loc.name)}</span>`;
      draggable(b, {
        start: () => snapshot(),
        move: p => markers.move(loc.id, clamp(p.x), clamp(p.y)),
        end: p => { loc.position = { x: round(clamp(p.x)), y: round(clamp(p.y)) }; after({ panel: !isFormOpen() }); syncPositionInputs(loc); },
        click: () => select(loc.id)
      });
      b.addEventListener('keydown', e => {
        const step = e.shiftKey ? 1 : 0.1;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        mutate(() => { loc.position = { x: round(clamp(loc.position.x + d[0])), y: round(clamp(loc.position.y + d[1])) }; }, { panel: false });
        syncPositionInputs(loc);
        markers.get(loc.id).focus();
      });
      markers.set(loc.id, b, loc.position.x, loc.position.y);
    });
  }

  function highlightSelected() {
    const sel = S.selected && S.tab === 'places' ? S.idx.get(S.selected) : null;
    const anchor = sel ? S.idx.anchor(sel) : null;
    markers.items.forEach((it, id) => it.el.classList.toggle('is-selected', !!anchor && anchor.id === id));
    mv.highlightShapes(sel ? (sel.position ? sel.shape : anchor && anchor.shape) : []);
  }

  /** ลากได้ + คลิกได้ในปุ่มเดียว (คลิก = ไม่ขยับเกิน 4px) */
  function draggable(el, h) {
    el.setAttribute('data-nopan', '');
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const sx = e.clientX, sy = e.clientY;
      let moved = false;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* */ }
      const move = ev => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        if (!moved) { moved = true; el.classList.add('is-dragging'); h.start && h.start(); }
        h.move(mv.toMap(ev.clientX, ev.clientY));
      };
      const up = ev => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        el.classList.remove('is-dragging');
        if (moved) h.end(mv.toMap(ev.clientX, ev.clientY));
        else if (ev.type === 'pointerup') h.click(ev);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
    // Enter/Space จากคีย์บอร์ด (detail = 0) — คลิกเมาส์จัดการใน pointerup แล้ว
    el.addEventListener('click', e => { if (e.detail === 0) h.click(e); });
  }

  // ═══════════════════════════════════════ map: walkway network
  function renderPaths() {
    nodes.clear();
    edgesG.innerHTML = '';
    const on = S.tab === 'paths';
    document.body.classList.toggle('is-paths', on);
    if (!on) { mv.clearRoute(); return; }
    drawEdges();
    S.data.paths.nodes.forEach(n => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'bo-node' + (n.id === S.pathSel ? ' is-sel' : '');
      el.setAttribute('aria-label', 'จุดทางเดิน ' + n.id);
      draggable(el, {
        start: () => snapshot(),
        move: p => { n.x = round(clamp(p.x)); n.y = round(clamp(p.y)); nodes.move(n.id, n.x, n.y); drawEdges(); },
        end: () => after(),
        click: e => clickNode(n.id, e.shiftKey)
      });
      nodes.set(n.id, el, n.x, n.y);
    });
    drawTestRoute();
  }

  function drawEdges() {
    const byId = new Map(S.data.paths.nodes.map(n => [n.id, n]));
    edgesG.innerHTML = S.data.paths.edges.map(([a, b]) => {
      const p = byId.get(a), q = byId.get(b);
      if (!p || !q) return '';
      const [x1, y1] = mv.px(p), [x2, y2] = mv.px(q);
      return `<line class="bo-edge" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }).join('');
  }

  function clickNode(id, shift) {
    if ((shift || S.connect) && S.pathSel && S.pathSel !== id) {
      mutate(() => toggleEdge(S.pathSel, id));
      S.pathSel = id;
      renderPaths();
      return;
    }
    S.pathSel = S.pathSel === id ? null : id;
    renderPaths();
    renderPanel();
  }

  function toggleEdge(a, b) {
    const edges = S.data.paths.edges;
    const i = edges.findIndex(e => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a));
    if (i > -1) edges.splice(i, 1); else edges.push([a, b]);
  }

  function addNode(x, y) {
    const ids = new Set(S.data.paths.nodes.map(n => n.id));
    let i = S.data.paths.nodes.length + 1, id;
    do { id = 'n' + String(i++).padStart(2, '0'); } while (ids.has(id));
    const from = S.pathSel;
    mutate(() => {
      S.data.paths.nodes.push({ id, x: round(x), y: round(y) });
      if (from) S.data.paths.edges.push([from, id]);
    });
    S.pathSel = id;
    renderPaths();
    renderPanel();
  }

  function deleteNode(id) {
    mutate(() => {
      S.data.paths.nodes = S.data.paths.nodes.filter(n => n.id !== id);
      S.data.paths.edges = S.data.paths.edges.filter(e => e[0] !== id && e[1] !== id);
    });
    S.pathSel = null;
    renderPaths();
    renderPanel();
  }

  function drawTestRoute() {
    mv.clearRoute();
    const a = S.idx.get(S.testFrom), b = S.idx.get(S.testTo);
    if (!a || !b) return;
    const r = D.route(S.idx, a, b);
    if (r) mv.drawRoute(r.points);
  }

  // ═══════════════════════════════════════ map clicks & modes
  function onMapClick(e) {
    const inside = e.x >= 0 && e.x <= 100 && e.y >= 0 && e.y <= 100;
    if (S.tab === 'paths') {
      if (!inside) return;
      return addNode(e.x, e.y);
    }
    if (S.mode === 'new') {
      if (!inside) return toast('ตำแหน่งอยู่นอกแผนผัง', 'warn');
      setMode(null);
      return addLocation({ position: { x: round(e.x), y: round(e.y) } });
    }
    if (S.mode === 'relocate') {
      const loc = S.idx.get(S.selected);
      if (!loc || !inside) return;
      setMode(null);
      mutate(() => { loc.position = { x: round(e.x), y: round(e.y) }; delete loc.within; });
      return;
    }
    if (S.mode === 'shape') {
      const loc = S.idx.get(S.selected);
      if (!loc) return setMode(null);
      if (!e.shape) return toast('คลิกที่รูปอาคารบนแผนผัง (พื้นที่ที่เป็นรูปทรง)', 'warn');
      mutate(() => {
        const list = Array.isArray(loc.shape) ? loc.shape : [];
        loc.shape = list.includes(e.shape) ? list.filter(s => s !== e.shape) : list.concat(e.shape);
      });
      return;
    }
    if (e.shape) {
      const loc = S.data.locations.find(l => l.position && Array.isArray(l.shape) && l.shape.includes(e.shape));
      if (loc) select(loc.id);
    }
  }

  const HINTS = {
    new: 'คลิกบนแผนผังตรงจุดที่ต้องการ แล้วพิมพ์ชื่อ → Enter เพื่อมาร์กจุดถัดไป',
    relocate: 'คลิกบนแผนผังเพื่อวางหมุดของสถานที่นี้',
    shape: 'คลิกรูปอาคารบนแผนผังเพื่อผูก/ยกเลิกการผูกกับสถานที่นี้ — เสร็จแล้วกด Esc หรือปุ่ม "เสร็จ"'
  };

  function setMode(mode) {
    S.mode = mode;
    document.body.dataset.mode = mode || '';
    if (mode) {
      els.hint.innerHTML = `${icon('crosshair')}<span>${HINTS[mode]}</span><button type="button" class="bo-btn bo-sm" data-hint="cancel">${mode === 'shape' ? 'เสร็จ' : 'ยกเลิก'} (Esc)</button>`;
      els.hint.hidden = false;
    } else if (S.tab === 'paths') {
      showPathHint();
    } else {
      els.hint.hidden = true;
    }
  }

  function showPathHint() {
    els.hint.innerHTML = `${icon('route')}<span>คลิกพื้นที่ว่าง = เพิ่มจุด (ต่อเส้นจากจุดที่เลือก) · ${S.connect ? '<b>โหมดเชื่อมเส้น:</b> คลิกจุดอื่นเพื่อเชื่อม/ตัด' : 'Shift+คลิกจุด = เชื่อม/ตัดเส้น'} · ลากจุดเพื่อย้าย</span>`;
    els.hint.hidden = false;
  }

  // ═══════════════════════════════════════ location CRUD
  function uniqueId(base) {
    base = (base || 'place').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'place';
    let i = 1, id;
    do { id = `${base}-${String(i++).padStart(2, '0')}`; } while (S.idx.get(id));
    return id;
  }

  function addLocation(props) {
    const type = props.type || (props.within ? 'office' : (S.data.categories[0] || {}).id || 'other');
    const loc = Object.assign({ id: uniqueId(type), name: props.within ? 'หน่วยงานใหม่' : 'สถานที่ใหม่', type, sample: false }, props);
    if (!S.idx.category(type) || S.idx.category(type) === D.DEFAULT_CATEGORY) loc.type = (S.data.categories[0] || {}).id || 'other';
    mutate(() => S.data.locations.push(loc), { panel: false });
    select(loc.id, { fly: false });
    const name = $('[data-f="name"]', els.panel);
    if (name) { name.focus(); name.select(); }
    toast(S.quickAdd && !props.within
      ? 'พิมพ์ชื่อจุดนี้ แล้วกด Enter เพื่อมาร์กจุดถัดไป (Esc = เลิกมาร์ก)'
      : 'เพิ่มแล้ว — ตั้งชื่อและรายละเอียดได้เลย ระบบบันทึกร่างให้อัตโนมัติ', '', 5000);
  }

  async function deleteLocation(loc) {
    const all = descendants(loc.id);
    const body = all.length
      ? `“${loc.name}” มีหน่วยงาน/ห้องภายใน ${all.length} รายการ ซึ่งจะถูกลบไปด้วย`
      : `ลบ “${loc.name}” ออกจากแผนผัง (ย้อนกลับได้ด้วยปุ่ม Undo)`;
    if (!await ask({ title: 'ลบสถานที่นี้?', body, ok: 'ลบ', danger: true })) return;
    const gone = new Set([loc.id].concat(all.map(l => l.id)));
    mutate(() => {
      S.data.locations = S.data.locations.filter(l => !gone.has(l.id));
      S.data.meta.popular = (S.data.meta.popular || []).filter(id => !gone.has(id));
      if (gone.has(S.data.meta.routeStart)) delete S.data.meta.routeStart;
    }, { panel: false });
    S.selected = null;
    renderPanel();
    highlightSelected();
    toast(`ลบแล้ว ${gone.size} รายการ`);
  }

  function descendants(id) {
    const out = [];
    S.idx.children(id).forEach(c => { out.push(c); out.push(...descendants(c.id)); });
    return out;
  }

  function duplicateLocation(loc) {
    const copy = JSON.parse(JSON.stringify(loc));
    copy.id = uniqueId(loc.id.replace(/-\d+$/, ''));
    copy.name = loc.name + ' (สำเนา)';
    if (copy.position) copy.position = { x: round(clamp(copy.position.x + 2)), y: round(clamp(copy.position.y + 2)) };
    delete copy.shape;
    mutate(() => S.data.locations.push(copy), { panel: false });
    select(copy.id, { fly: false });
    toast('ทำสำเนาแล้ว');
  }

  function renameId(loc, nid) {
    nid = nid.trim();
    if (nid === loc.id) return true;
    if (!D.ID_RE.test(nid)) { toast('รหัสใช้ได้เฉพาะ a-z 0-9 และ - เท่านั้น', 'error'); return false; }
    if (S.idx.get(nid)) { toast(`รหัส "${nid}" มีอยู่แล้ว`, 'error'); return false; }
    const old = loc.id, m = S.data.meta;
    S.data.locations.forEach(l => { if (l.within === old) l.within = nid; });
    m.popular = (m.popular || []).map(id => id === old ? nid : id);
    if (m.routeStart === old) m.routeStart = nid;
    loc.id = nid;
    S.selected = nid;
    return true;
  }

  function select(id, opt = {}) {
    const loc = S.idx.get(id);
    if (!loc) return;
    if (S.tab !== 'places') switchTab('places', true);
    S.selected = id;
    setMode(null);
    renderPanel();
    highlightSelected();
    const a = S.idx.anchor(loc);
    if (a && opt.fly !== false) mv.flyTo(a.position.x, a.position.y, Math.max(1.8, Math.min(mv.zoomLevel(), 4)));
  }

  // ═══════════════════════════════════════ panel
  function isFormOpen() { return S.tab === 'places' && !!S.selected; }

  function switchTab(tab, silent) {
    S.tab = tab;
    document.querySelectorAll('.bo-tabs [role="tab"]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    if (tab !== 'paths') { S.pathSel = null; }
    setMode(null);
    renderPaths();
    highlightSelected();
    if (!silent) renderPanel();
  }

  function renderPanel() {
    const t = S.tab;
    if (t === 'places') els.panel.innerHTML = S.selected ? formHtml(S.idx.get(S.selected)) : placesHtml();
    else if (t === 'categories') els.panel.innerHTML = categoriesHtml();
    else if (t === 'paths') els.panel.innerHTML = pathsHtml();
    else if (t === 'settings') els.panel.innerHTML = settingsHtml();
    else if (t === 'check') els.panel.innerHTML = checkHtml();
    if (t === 'places' && !S.selected) renderPlaceList();
  }

  // ─────────── places list
  function placesHtml() {
    return `<div class="bo-head">
        <button type="button" class="bo-btn bo-primary" data-act="add">${icon('plus')}เพิ่มสถานที่</button>
        <label class="bo-search">${icon('search')}<input type="search" data-list-filter placeholder="กรองตามชื่อ หมายเลข หรือรหัส" value="${esc(S.filter)}"></label>
      </div>
      <p class="bo-note">${icon('info')}<span>คลิกหมุดหรือรายการเพื่อแก้ไข · <b>ลากหมุด</b>เพื่อย้ายตำแหน่ง · หน่วยงาน/ห้องที่อยู่ในอาคาร เพิ่มได้จากหน้าแก้ไขของอาคารนั้น</span></p>
      <div id="placeList"></div>`;
  }

  function renderPlaceList() {
    const host = $('#placeList', els.panel);
    if (!host) return;
    const q = D.norm(S.filter);
    const match = l => !q || [l.name, l.id, l.number, (l.keywords || []).join(' ')].some(v => D.norm(v).includes(q));
    const idx = S.idx;
    let html = '';

    S.data.categories.forEach(c => {
      const group = idx.pinned().filter(l => l.type === c.id);
      const rows = group.map(l => {
        const kids = descendants(l.id);
        const kidRows = kids.filter(match).map(k => rowHtml(k, true)).join('');
        if (!match(l) && !kidRows) return '';
        return rowHtml(l, false) + kidRows;
      }).join('');
      if (rows) html += `<h3 class="bo-group"><span class="dot" style="--c:${esc(c.color)}"></span>${esc(c.label)}</h3>${rows}`;
    });
    const known = new Set(S.data.categories.map(c => c.id));
    const badType = idx.pinned().filter(l => !known.has(l.type) && match(l));
    if (badType.length) {
      html += `<h3 class="bo-group is-error">${icon('alert')}ประเภทไม่ถูกต้อง</h3>` + badType.map(l => rowHtml(l, false)).join('');
    }
    const orphans = S.data.locations.filter(l => !l.position && !idx.anchor(l) && match(l));
    if (orphans.length) {
      html += `<h3 class="bo-group is-error">${icon('alert')}ยังไม่มีตำแหน่ง</h3>` + orphans.map(l => rowHtml(l, false)).join('');
    }
    host.innerHTML = html || `<p class="bo-empty">${S.data.locations.length ? 'ไม่พบรายการที่ตรงกับคำกรอง' : 'ยังไม่มีสถานที่ — กด “เพิ่มสถานที่” แล้วคลิกบนแผนผัง'}</p>`;
  }

  function rowHtml(l, child) {
    const cat = S.idx.catOf(l);
    const sub = child ? [l.floor ? 'ชั้น ' + l.floor : '', l.room].filter(Boolean).join(' · ') || cat.label : cat.label + (l.sample ? ' · ตัวอย่าง' : '');
    return `<button type="button" class="bo-row${child ? ' is-child' : ''}" data-id="${esc(l.id)}">
      <span class="bo-row-ico" style="--c:${esc(cat.color)}">${icon(S.idx.iconOf(l))}</span>
      <span class="bo-row-main"><strong>${esc(l.name || '(ไม่มีชื่อ)')}</strong><small>${esc(sub)}</small></span>
      ${l.number ? `<span class="bo-num">${esc(l.number)}</span>` : ''}</button>`;
  }

  // ─────────── location form
  /** ช่องกรอก 1 ช่อง — o.bind: ชื่อ data-attribute ที่ตัวจัดการ event ใช้แยกชนิด (f = สถานที่, mf = meta) */
  function field(label, f, value, o = {}) {
    const id = 'f-' + f.replace(/[^\w-]/g, '-');
    const attrs = `id="${id}" data-${o.bind || 'f'}="${esc(f)}"${o.placeholder ? ` placeholder="${esc(o.placeholder)}"` : ''}${o.extra || ''}`;
    let input;
    if (o.type === 'textarea') input = `<textarea ${attrs} rows="${o.rows || 3}">${esc(value)}</textarea>`;
    else if (o.type === 'select') input = `<select ${attrs}>${o.options}</select>`;
    else input = `<input ${attrs} type="${o.type || 'text'}" value="${esc(value == null ? '' : value)}"${o.step ? ` step="${o.step}"` : ''}${o.min != null ? ` min="${o.min}"` : ''}${o.max != null ? ` max="${o.max}"` : ''}>`;
    return `<div class="bo-field${o.wide ? ' is-wide' : ''}"><label for="${id}">${label}${o.req ? ' <b class="req">*</b>' : ''}</label>${input}${o.help ? `<small>${o.help}</small>` : ''}</div>`;
  }

  function opt(value, label, sel) { return `<option value="${esc(value)}"${value === sel ? ' selected' : ''}>${esc(label)}</option>`; }

  function iconOptions(sel, allowEmpty) {
    const labels = CM.icons.labels;
    return (allowEmpty ? opt('', '— ตามประเภท —', sel || '') : '') +
      Object.keys(labels).map(k => opt(k, labels[k] + ' (' + k + ')', sel)).join('');
  }

  function formHtml(l) {
    const idx = S.idx, m = S.data.meta, cat = idx.catOf(l);
    const pinned = !!l.position;
    const kids = idx.children(l.id);
    const banned = new Set([l.id].concat(descendants(l.id).map(k => k.id)));
    const parents = S.data.locations.filter(p => p.position && !banned.has(p.id))
      .sort((a, b) => (parseFloat(a.number) || 999) - (parseFloat(b.number) || 999) || a.name.localeCompare(b.name, 'th'));
    const img = resolve(l.image);
    const popular = (m.popular || []).includes(l.id);

    return `<div class="bo-formbar">
        <button type="button" class="bo-icon" data-act="close" aria-label="กลับไปรายการ" title="กลับไปรายการ">${icon('arrow-left')}</button>
        <span class="bo-formtitle"><span class="bo-row-ico" style="--c:${esc(cat.color)}">${icon(idx.iconOf(l))}</span><strong>${esc(l.name || '(ไม่มีชื่อ)')}</strong></span>
        <button type="button" class="bo-icon" data-act="preview-one" title="ดูสถานที่นี้ในหน้าแผนผัง" aria-label="ดูตัวอย่าง">${icon('eye')}</button>
      </div>
      <form class="bo-form" autocomplete="off" onsubmit="return false">
        <fieldset><legend>ข้อมูลหลัก</legend>
          ${field('ชื่อสถานที่', 'name', l.name, { req: true, wide: true })}
          ${field('ประเภท', 'type', '', { type: 'select', req: true, options: S.data.categories.map(c => opt(c.id, c.label, l.type)).join('') })}
          ${field('หมายเลขบนแผนผัง', 'number', l.number, { placeholder: 'เช่น 5, 18, C' })}
          ${field('ไอคอนเฉพาะ', 'icon', '', { type: 'select', options: iconOptions(l.icon || '', true), help: 'ไม่เลือก = ใช้ไอคอนของประเภท' })}
          ${field('คำค้นเพิ่มเติม', 'keywords', (l.keywords || []).join(', '), { wide: true, placeholder: 'คั่นด้วย , เช่น ตึก 1, อาคารอำนวยการ', help: 'ชื่อเรียกอื่น ๆ ที่คนมักใช้ค้นหา' })}
        </fieldset>

        <fieldset><legend>ตำแหน่ง</legend>
          <div class="bo-seg" role="radiogroup" aria-label="รูปแบบตำแหน่ง">
            <label><input type="radio" name="posmode" value="pin"${pinned ? ' checked' : ''}><span>${icon('map-pin')}มีหมุดบนแผนผัง</span></label>
            <label><input type="radio" name="posmode" value="within"${pinned ? '' : ' checked'}><span>${icon('building')}อยู่ภายในอาคาร</span></label>
          </div>
          ${pinned ? `
            <div class="bo-grid2">
              ${field('X (%)', 'x', l.position.x, { type: 'number', step: '0.1', min: 0, max: 100 })}
              ${field('Y (%)', 'y', l.position.y, { type: 'number', step: '0.1', min: 0, max: 100 })}
            </div>
            <div class="bo-inline">
              <button type="button" class="bo-btn bo-sm" data-act="relocate">${icon('crosshair')}คลิกบนผังเพื่อย้ายหมุด</button>
              <span class="bo-muted">หรือลากหมุดบนแผนผังได้เลย</span>
            </div>
            <div class="bo-field is-wide"><label>รูปอาคารที่ไฮไลต์</label>
              <div class="bo-shapes">${(l.shape || []).map(s => `<span class="bo-chip${S.shapeIds.size && !S.shapeIds.has(s) ? ' is-bad' : ''}">${esc(s)}<button type="button" data-act="unshape" data-shape="${esc(s)}" aria-label="เอาออก">${icon('x')}</button></span>`).join('') || '<span class="bo-muted">ยังไม่ได้ผูก</span>'}
                <button type="button" class="bo-btn bo-sm${S.mode === 'shape' ? ' is-on' : ''}" data-act="pick-shape">${icon('pointer')}เลือกบนผัง</button></div>
              <small>อาคารที่ผูกไว้จะถูกไฮไลต์เมื่อผู้ใช้เลือกสถานที่นี้ และคลิกรูปอาคารแล้วเปิดสถานที่นี้ได้</small></div>`
          : `
            ${field('อยู่ในอาคาร/สถานที่', 'within', '', { type: 'select', req: true, wide: true, options: '<option value="">— เลือก —</option>' + parents.map(p => opt(p.id, (p.number ? p.number + ' · ' : '') + p.name, l.within)).join('') })}`}
          <div class="bo-grid2">
            ${field(pinned ? 'ชั้น (ถ้ามี)' : 'ชั้น', 'floor', l.floor, { placeholder: 'เช่น 1, 2–3' })}
            ${field('ห้อง', 'room', l.room, { placeholder: 'เช่น ห้อง 101' })}
          </div>
          ${pinned ? field('จำนวนชั้นของอาคาร', 'floors', l.floors, { type: 'number', min: 1, max: 50 }) : ''}
        </fieldset>

        <fieldset><legend>รายละเอียด</legend>
          ${field('รายละเอียด', 'description', l.description, { type: 'textarea', wide: true })}
          ${field('สังกัด/ฝ่าย', 'department', l.department, { wide: true })}
          <div class="bo-grid2">
            ${field('โทรศัพท์', 'phone', l.phone, { placeholder: '036-xxx-xxx ต่อ 12' })}
            ${field('เวลาทำการ', 'hours', l.hours, { placeholder: 'จันทร์–ศุกร์ 08:30–16:30 น.' })}
          </div>
          ${field('การเข้าถึง/สิ่งอำนวยความสะดวก', 'accessibility', l.accessibility, { wide: true, placeholder: 'เช่น มีทางลาด, ลิฟต์' })}
          ${field('ลิงก์เว็บไซต์', 'link', l.link, { wide: true, placeholder: 'https://… หรือ /page/…' })}
        </fieldset>

        <fieldset><legend>รูปภาพ</legend>
          <div class="bo-image">
            <div class="bo-thumb">${img ? `<img src="${esc(img)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'ไม่พบไฟล์รูป'}))">` : icon('image')}</div>
            <div>
              ${field('ไฟล์รูป', 'image', l.image, { placeholder: 'images/building-01.jpg', help: 'ไฟล์ต้องอยู่ในโฟลเดอร์ campus-map/images/' })}
              <label class="bo-btn bo-sm">${icon('image')}เลือกรูปจากเครื่อง<input type="file" accept="image/*" data-pick-image hidden></label>
            </div>
          </div>
        </fieldset>

        <fieldset><legend>นำทางด้วย Google Maps</legend>
          <div class="bo-grid2">
            ${field('ละติจูด', 'lat', l.geo ? l.geo.lat : '', { type: 'number', step: 'any', placeholder: '14.87…' })}
            ${field('ลองจิจูด', 'lng', l.geo ? l.geo.lng : '', { type: 'number', step: 'any', placeholder: '100.40…' })}
          </div>
          <small class="bo-muted">ไม่ใส่ = ปุ่ม Google Maps พาไปที่วิทยาลัย · หาพิกัดได้โดยคลิกขวาที่จุดใน Google Maps แล้วคัดลอกตัวเลข</small>
        </fieldset>

        <fieldset><legend>อื่น ๆ</legend>
          <label class="bo-check"><input type="checkbox" data-f="popular"${popular ? ' checked' : ''}><span>แสดงใน “ค้นหาบ่อย” หน้าแรกของแผนผัง</span></label>
          <label class="bo-check"><input type="checkbox" data-f="sample"${l.sample ? ' checked' : ''}><span>เป็นข้อมูลตัวอย่าง (แสดงป้าย “รอตรวจสอบ”)</span></label>
          ${field('รหัส (id)', 'id', l.id, { wide: true, extra: ' spellcheck="false"', help: 'ใช้ในลิงก์ #รหัส — a-z 0-9 และ - เปลี่ยนแล้วระบบแก้การอ้างอิงให้เอง' })}
        </fieldset>

        ${pinned ? `<section class="bo-kids"><div class="bo-kids-head"><h3>หน่วยงาน/ห้องภายใน <span>${kids.length}</span></h3>
            <button type="button" class="bo-btn bo-sm" data-act="add-child">${icon('plus')}เพิ่มหน่วยงาน/ห้อง</button></div>
            ${kids.map(k => rowHtml(k, true)).join('') || '<p class="bo-muted">ยังไม่มี — เช่น งานทะเบียน, ห้องประชุม, แผนกวิชาที่อยู่ในอาคารนี้</p>'}</section>` : ''}

        <div class="bo-formfoot">
          <button type="button" class="bo-btn bo-danger" data-act="delete">${icon('trash')}ลบ</button>
          <button type="button" class="bo-btn" data-act="duplicate">${icon('copy')}ทำสำเนา</button>
          <button type="button" class="bo-btn bo-primary" data-act="close">${icon('check')}เสร็จ</button>
        </div>
      </form>`;
  }

  function syncPositionInputs(loc) {
    if (S.selected !== loc.id) return;
    const x = $('[data-f="x"]', els.panel), y = $('[data-f="y"]', els.panel);
    if (x && loc.position) x.value = loc.position.x;
    if (y && loc.position) y.value = loc.position.y;
  }

  /** เขียนค่าจากช่องในฟอร์มลงข้อมูล */
  function applyField(loc, el) {
    const f = el.dataset.f, v = el.type === 'checkbox' ? el.checked : el.value;
    const str = typeof v === 'string' ? v : '';
    const setStr = key => { if (str.trim()) loc[key] = str; else delete loc[key]; };
    switch (f) {
      case 'name': loc.name = str; break;
      case 'type': loc.type = str; break;
      case 'icon': setStr('icon'); break;
      case 'keywords': loc.keywords = str.split(',').map(s => s.trim()).filter(Boolean); break;
      case 'x': case 'y': {
        const n = parseFloat(str);
        if (!isNaN(n) && loc.position) loc.position[f] = round(clamp(n));
        break;
      }
      case 'floors': { const n = parseInt(str, 10); if (n > 0) loc.floors = n; else delete loc.floors; break; }
      case 'lat': case 'lng': {
        const g = Object.assign({}, loc.geo);
        const n = parseFloat(str);
        if (isNaN(n)) delete g[f]; else g[f] = n;
        if (g.lat !== undefined && g.lng !== undefined) loc.geo = g; else if (g.lat === undefined && g.lng === undefined) delete loc.geo; else loc.geo = g;
        break;
      }
      case 'sample': loc.sample = !!v; break;
      case 'popular': {
        const m = S.data.meta, list = (m.popular || []).filter(id => id !== loc.id);
        if (v) list.push(loc.id);
        m.popular = list;
        break;
      }
      case 'within': loc.within = str; break;
      case 'id': break;                        // จัดการตอน change (renameId)
      default: setStr(f);
    }
  }

  // ─────────── categories
  function categoriesHtml() {
    const used = new Map();
    S.data.locations.forEach(l => used.set(l.type, (used.get(l.type) || 0) + 1));
    return `<div class="bo-head"><h2>ประเภทสถานที่</h2>
        <button type="button" class="bo-btn bo-primary" data-act="add-cat">${icon('plus')}เพิ่มประเภท</button></div>
      <p class="bo-note">${icon('info')}<span>ประเภทจะกลายเป็นปุ่มกรองในหน้าแผนผัง (แสดงเฉพาะประเภทที่มีสถานที่) — ลำดับที่นี่คือลำดับของปุ่ม · <b>หมุด</b> = หมุดใหญ่มีหาง เหมาะกับอาคาร, <b>จุด</b> = วงกลมเล็ก เหมาะกับห้องน้ำ/ที่จอดรถ</span></p>
      <div class="bo-cats">${S.data.categories.map((c, i) => `
        <div class="bo-cat" data-cat="${esc(c.id)}">
          <span class="bo-row-ico" style="--c:${esc(c.color)}">${icon(c.icon)}</span>
          <div class="bo-cat-main">
            <div class="bo-cat-row">
              <input data-cf="label" value="${esc(c.label)}" aria-label="ชื่อประเภท">
              <input type="color" data-cf="color" value="${esc(/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#64748b')}" aria-label="สี">
            </div>
            <div class="bo-cat-row">
              <select data-cf="icon" aria-label="ไอคอน">${iconOptions(c.icon)}</select>
              <select data-cf="marker" aria-label="รูปแบบหมุด">${opt('pin', 'หมุด', c.marker)}${opt('dot', 'จุด', c.marker)}</select>
            </div>
            <small>รหัส: <code>${esc(c.id)}</code> · ใช้อยู่ ${used.get(c.id) || 0} รายการ</small>
          </div>
          <div class="bo-cat-tools">
            <button type="button" class="bo-icon" data-act="cat-up" ${i === 0 ? 'disabled' : ''} aria-label="เลื่อนขึ้น">${icon('chevron-up')}</button>
            <button type="button" class="bo-icon" data-act="cat-down" ${i === S.data.categories.length - 1 ? 'disabled' : ''} aria-label="เลื่อนลง">${icon('chevron-down')}</button>
            <button type="button" class="bo-icon" data-act="cat-del" ${used.get(c.id) ? 'disabled title="ยังมีสถานที่ใช้ประเภทนี้อยู่"' : ''} aria-label="ลบ">${icon('trash')}</button>
          </div>
        </div>`).join('')}</div>`;
  }

  // ─────────── paths
  function pathsHtml() {
    const p = S.data.paths, sel = S.pathSel;
    const deg = sel ? p.edges.filter(e => e[0] === sel || e[1] === sel).length : 0;
    const opts = s => '<option value="">— เลือก —</option>' + S.data.locations.filter(l => S.idx.anchor(l))
      .map(l => opt(l.id, (l.number ? l.number + ' · ' : '') + l.name, s)).join('');
    return `<div class="bo-head"><h2>ทางเดินภายในวิทยาลัย</h2></div>
      <p class="bo-note">${icon('info')}<span>เส้นเหล่านี้ใช้คำนวณปุ่ม “เส้นทางเดิน” ในหน้าแผนผัง — ระบบเลือกทางที่สั้นที่สุดตามเส้น แล้วเดินลัดจากจุดที่ใกล้ที่สุดเข้าหาหมุด
        วาดตามถนน/ทางเท้าจริง และให้ทุกเส้นเชื่อมถึงกัน</span></p>
      <div class="bo-stats"><div><strong>${p.nodes.length}</strong><span>จุด</span></div><div><strong>${p.edges.length}</strong><span>เส้น</span></div></div>
      <ol class="bo-howto">
        <li>คลิกพื้นที่ว่างบนแผนผัง = เพิ่มจุด และต่อเส้นจากจุดที่เลือกอยู่</li>
        <li>คลิกจุด = เลือก · คลิกซ้ำ = ยกเลิกเลือก (จะเริ่มเส้นใหม่)</li>
        <li><b>Shift</b>+คลิกจุดอื่น = เชื่อม/ตัดเส้น (บนแท็บเล็ตใช้ปุ่มด้านล่าง)</li>
        <li>ลากจุดเพื่อย้าย · กด <b>Delete</b> เพื่อลบจุดที่เลือก</li>
      </ol>
      <div class="bo-inline">
        <button type="button" class="bo-btn bo-sm${S.connect ? ' is-on' : ''}" data-act="connect">${icon('link')}โหมดเชื่อมเส้น: ${S.connect ? 'เปิด' : 'ปิด'}</button>
        ${sel ? `<button type="button" class="bo-btn bo-sm bo-danger" data-act="del-node">${icon('trash')}ลบจุด ${esc(sel)} (${deg} เส้น)</button>` : ''}
      </div>
      <fieldset class="bo-test"><legend>ทดสอบเส้นทาง</legend>
        ${field('จาก', 'test-from', '', { type: 'select', wide: true, options: opts(S.testFrom) })}
        ${field('ไปยัง', 'test-to', '', { type: 'select', wide: true, options: opts(S.testTo) })}
      </fieldset>
      <div class="bo-formfoot"><button type="button" class="bo-btn bo-danger" data-act="clear-paths" ${p.nodes.length ? '' : 'disabled'}>${icon('trash')}ลบทางเดินทั้งหมด</button></div>`;
  }

  // ─────────── settings (meta)
  function settingsHtml() {
    const m = S.data.meta, c = m.campus, map = m.map;
    const mf = (label, key, value, o = {}) => field(label, key, value, Object.assign({ bind: 'mf' }, o));
    const locOpts = '<option value="">— ไม่กำหนด —</option>' + S.data.locations.filter(l => l.position)
      .map(l => opt(l.id, (l.number ? l.number + ' · ' : '') + l.name, m.routeStart)).join('');
    return `<div class="bo-head"><h2>ตั้งค่าแผนผัง</h2></div>
      <form class="bo-form" autocomplete="off" onsubmit="return false">
        <fieldset><legend>หัวเรื่อง</legend>
          ${mf('ชื่อหน้า', 'title', m.title, { wide: true })}
          ${mf('คำอธิบายใต้ชื่อ', 'subtitle', m.subtitle, { wide: true })}
          ${mf('ประกาศ/หมายเหตุ (แสดงท้ายรายการ)', 'notice', m.notice, { type: 'textarea', wide: true, rows: 2 })}
          ${mf('สีหลัก', 'theme.brand', m.theme.brand || '#b0175e', { type: 'color' })}
        </fieldset>
        <fieldset><legend>ข้อมูลวิทยาลัย</legend>
          ${mf('ชื่อสถานศึกษา', 'campus.name', c.name, { wide: true })}
          ${mf('ที่อยู่', 'campus.address', c.address, { wide: true })}
          <div class="bo-grid2">
            ${mf('โทรศัพท์กลาง', 'campus.phone', c.phone)}
            ${mf('ลิงก์กลับหน้าเว็บ', 'campus.website', c.website, { placeholder: '/' })}
          </div>
          <div class="bo-grid2">
            ${mf('ละติจูด', 'campus.geo.lat', c.geo ? c.geo.lat : '', { type: 'number', step: 'any' })}
            ${mf('ลองจิจูด', 'campus.geo.lng', c.geo ? c.geo.lng : '', { type: 'number', step: 'any' })}
          </div>
          <small class="bo-muted">พิกัดของวิทยาลัยใช้กับปุ่ม “นำทางมาวิทยาลัยด้วย Google Maps”</small>
        </fieldset>
        <fieldset><legend>แผนผัง</legend>
          ${mf('ไฟล์แผนผัง', 'map.src', map.src, { wide: true, help: 'ไฟล์ในโฟลเดอร์ campus-map/ — .svg (ไฮไลต์อาคารได้) หรือ .png / .jpg / .webp · เปลี่ยนแล้วกดออกจากช่องเพื่อโหลดใหม่' })}
          <div class="bo-inline"><button type="button" class="bo-btn bo-sm" data-act="import-map">${icon('upload')}นำเข้าภาพแผนผังจากเครื่อง</button>
            <span class="bo-muted">${pendingMap() ? 'ภาพที่นำเข้ายังไม่ได้อัปโหลด — จะได้ไฟล์ตอน Export' : 'PNG / JPG / SVG'}</span></div>
          ${mf('ภาพผังต้นฉบับสำหรับวางหมุด', 'map.reference', map.reference, { wide: true, help: 'แสดงเฉพาะหน้านี้ ใช้แถบ “ภาพผังต้นฉบับ” มุมขวาบนของแผนผังปรับความเข้ม' })}
          ${mf('ความกว้างจริงของพื้นที่ในแผนผัง (เมตร)', 'map.widthMeters', map.widthMeters, { type: 'number', min: 1, help: 'ใส่เมื่อวัดได้แล้ว หน้าแผนผังจะแสดงระยะทางและเวลาเดินโดยประมาณ (วัดจาก Google Maps: คลิกขวา → วัดระยะทาง จากขอบซ้ายถึงขวาของแผนผัง)' })}
        </fieldset>
        <fieldset><legend>เส้นทางเดิน</legend>
          ${mf('จุดเริ่มต้นของการนำทาง', 'routeStart', '', { type: 'select', wide: true, options: locOpts, help: 'ค่าตั้งต้นของช่อง “จาก” เช่น ป้อมยาม/ประตูทางเข้าหลัก' })}
        </fieldset>
      </form>`;
  }

  function setMeta(path, raw, el) {
    const m = S.data.meta;
    const parts = path.split('.');
    let o = m;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
      o = o[parts[i]];
    }
    const key = parts[parts.length - 1];
    let v = raw;
    if (el.type === 'number') v = raw === '' ? null : parseFloat(raw);
    if (v === '' || v === null || (typeof v === 'number' && isNaN(v))) delete o[key]; else o[key] = v;
    if (path.startsWith('campus.geo.')) {
      const g = m.campus.geo || {};
      if (g.lat === undefined && g.lng === undefined) m.campus.geo = null;
    }
    if (path === 'map.widthMeters' && o[key] === undefined) m.map.widthMeters = null;
  }

  // ─────────── check
  function checkHtml() {
    const issues = updateIssues();
    const samples = S.data.locations.filter(l => l.sample).length;
    const errs = issues.filter(i => i.level === 'error'), warns = issues.filter(i => i.level === 'warn');
    const list = arr => arr.map(i => `<li>${i.id && S.idx.get(i.id) ? `<button type="button" class="bo-link" data-id="${esc(i.id)}">${esc(i.msg)}</button>` : esc(i.msg)}</li>`).join('');
    return `<div class="bo-head"><h2>ตรวจความถูกต้องของข้อมูล</h2></div>
      <div class="bo-stats">
        <div><strong>${S.data.locations.length}</strong><span>สถานที่ทั้งหมด</span></div>
        <div><strong>${S.idx.pinned().length}</strong><span>มีหมุด</span></div>
        <div><strong>${S.data.categories.length}</strong><span>ประเภท</span></div>
      </div>
      ${!issues.length ? `<p class="bo-ok">${icon('check')}ไม่พบปัญหา พร้อม Export</p>` : ''}
      ${errs.length ? `<h3 class="bo-group is-error">${icon('alert')}ต้องแก้ก่อน Export (${errs.length})</h3><ul class="bo-issues">${list(errs)}</ul>` : ''}
      ${warns.length ? `<h3 class="bo-group is-warn">${icon('info')}ควรตรวจสอบ (${warns.length})</h3><ul class="bo-issues">${list(warns)}</ul>` : ''}
      ${samples ? `<p class="bo-note">${icon('info')}<span>มีข้อมูลที่ติดป้าย “ตัวอย่าง” อยู่ ${samples} รายการ — เมื่อตรวจสอบกับหน่วยงานแล้ว ให้เอาเครื่องหมายออกในหน้าแก้ไขของแต่ละรายการ</span></p>` : ''}`;
  }

  // ═══════════════════════════════════════ events
  function bind() {
    document.querySelector('.bo-tabs').addEventListener('click', e => {
      const b = e.target.closest('[data-tab]');
      if (b) { if (b.dataset.tab === 'places') S.selected = null; switchTab(b.dataset.tab); }
    });

    const panel = els.panel;
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('input', onPanelInput);
    panel.addEventListener('change', onPanelChange);
    panel.addEventListener('focusout', () => { S.snapTaken = false; });
    // มาร์กต่อเนื่อง: พิมพ์ชื่อจุดแล้วกด Enter → กลับไปโหมดคลิกวางจุดถัดไป
    panel.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || !e.target.matches('[data-f="name"]') || e.isComposing) return;
      e.preventDefault();
      e.target.blur();
      if (S.quickAdd) setMode('new');
    });
    $('#btnMap').addEventListener('click', () => els.mapFile.click());
    els.mapFile.addEventListener('change', importMap);

    els.hint.addEventListener('click', e => { if (e.target.closest('[data-hint]')) setMode(null); });
    $('#zoomIn').addEventListener('click', () => mv.zoomBy(1.6, undefined, undefined, true));
    $('#zoomOut').addEventListener('click', () => mv.zoomBy(1 / 1.6, undefined, undefined, true));
    $('#zoomFit').addEventListener('click', () => mv.fitAll(true));
    els.ref.addEventListener('input', applyReference);

    els.undo.addEventListener('click', () => undo(false));
    els.redo.addEventListener('click', () => undo(true));
    $('#btnExport').addEventListener('click', exportFile);
    $('#btnSave').addEventListener('click', () => saveToServer());
    // เข้าสู่ระบบในแท็บอื่นแล้วกลับมาหน้านี้ → ตรวจสิทธิ์ใหม่ ปุ่มบันทึกขึ้นมาเอง
    window.addEventListener('focus', () => { if (S.server && !S.server.loggedIn) probeServer(); });
    $('#btnBackup').addEventListener('click', backupFile);
    $('#btnPreview').addEventListener('click', () => preview());
    $('#btnImport').addEventListener('click', () => els.file.click());
    els.file.addEventListener('change', importFile);

    document.addEventListener('keydown', e => {
      const typing = /^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(e.shiftKey); }
      else if (mod && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); undo(true); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); canSave() ? saveToServer() : exportFile(); }
      else if (e.key === 'Escape') {
        S.quickAdd = false;
        if (S.mode) setMode(null);
        else if (S.tab === 'paths' && S.pathSel) { S.pathSel = null; renderPaths(); renderPanel(); }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && S.tab === 'paths' && S.pathSel) {
        e.preventDefault();
        deleteNode(S.pathSel);
      }
    });

    window.addEventListener('beforeunload', e => {
      if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  function onPanelClick(e) {
    const t = e.target.closest('[data-act], [data-id]');
    if (!t) return;
    const act = t.dataset.act;
    const loc = S.selected ? S.idx.get(S.selected) : null;
    if (!act) return select(t.dataset.id);
    switch (act) {
      case 'add': S.quickAdd = true; setMode('new'); break;
      case 'import-map': els.mapFile.click(); break;
      case 'close': S.selected = null; setMode(null); renderPanel(); highlightSelected(); break;
      case 'relocate': setMode('relocate'); break;
      case 'pick-shape': setMode(S.mode === 'shape' ? null : 'shape'); renderPanel(); break;
      case 'unshape': mutate(() => { loc.shape = (loc.shape || []).filter(s => s !== t.dataset.shape); }); break;
      case 'add-child': addLocation({ within: loc.id }); break;
      case 'delete': deleteLocation(loc); break;
      case 'duplicate': duplicateLocation(loc); break;
      case 'preview-one': preview(loc.id); break;
      case 'add-cat': {
        let i = S.data.categories.length + 1, id;
        do { id = 'cat-' + i++; } while (S.data.categories.some(c => c.id === id));
        mutate(() => S.data.categories.push({ id, label: 'ประเภทใหม่', icon: 'map-pin', color: '#475569', marker: 'pin' }));
        break;
      }
      case 'cat-up': case 'cat-down': {
        const id = t.closest('[data-cat]').dataset.cat, list = S.data.categories;
        const i = list.findIndex(c => c.id === id), j = i + (act === 'cat-up' ? -1 : 1);
        if (j < 0 || j >= list.length) return;
        mutate(() => { [list[i], list[j]] = [list[j], list[i]]; });
        break;
      }
      case 'cat-del': {
        const id = t.closest('[data-cat]').dataset.cat;
        mutate(() => { S.data.categories = S.data.categories.filter(c => c.id !== id); });
        break;
      }
      case 'connect': S.connect = !S.connect; showPathHint(); renderPanel(); break;
      case 'del-node': deleteNode(S.pathSel); break;
      case 'clear-paths':
        ask({ title: 'ลบทางเดินทั้งหมด?', body: 'จุดและเส้นทางเดินทั้งหมดจะถูกลบ ปุ่ม “เส้นทางเดิน” จะแสดงเป็นเส้นตรงแทน (ย้อนกลับได้ด้วย Undo)', ok: 'ลบทั้งหมด', danger: true })
          .then(ok => { if (ok) { S.pathSel = null; mutate(() => { S.data.paths = { nodes: [], edges: [] }; }); } });
        break;
    }
  }

  /** ถ่าย snapshot ครั้งเดียวต่อการแก้ช่องหนึ่งช่อง (พิมพ์ทั้งคำ = Undo ครั้งเดียว) */
  function snapOnce() {
    if (!S.snapTaken) { snapshot(); S.snapTaken = true; }
  }

  function onPanelInput(e) {
    const el = e.target;
    if (el.matches('[data-list-filter]')) { S.filter = el.value; return renderPlaceList(); }
    if (el.matches('[data-f]') && S.tab === 'places') {
      const loc = S.idx.get(S.selected);
      if (!loc || el.dataset.f === 'id' || el.type === 'radio' || el.type === 'file') return;
      if (el.tagName === 'SELECT' || el.type === 'checkbox') return;        // จัดการใน change
      snapOnce();
      applyField(loc, el);
      after({ panel: false });
      if (el.dataset.f === 'name') { const t = $('.bo-formtitle strong', els.panel); if (t) t.textContent = loc.name || '(ไม่มีชื่อ)'; }
      if (el.dataset.f === 'x' || el.dataset.f === 'y') markers.move(loc.id, loc.position.x, loc.position.y);
      return;
    }
    if (el.matches('[data-cf]')) {
      const cat = S.data.categories.find(c => c.id === el.closest('[data-cat]').dataset.cat);
      if (!cat || el.tagName === 'SELECT') return;
      snapOnce();
      cat[el.dataset.cf] = el.value;
      after({ panel: false });
      const ico = el.closest('.bo-cat').querySelector('.bo-row-ico');
      if (ico) ico.style.setProperty('--c', cat.color);
      return;
    }
    if (el.matches('[data-mf]') && el.tagName !== 'SELECT') {
      snapOnce();
      setMeta(el.dataset.mf, el.value, el);
      after({ panel: false });
    }
  }

  function onPanelChange(e) {
    const el = e.target;
    if (S.tab === 'places' && S.selected) {
      const loc = S.idx.get(S.selected);
      if (!loc) return;
      if (el.name === 'posmode') return changePosMode(loc, el.value);
      if (el.matches('[data-pick-image]')) return pickImage(loc, el);
      const f = el.dataset.f;
      if (f === 'id') {
        snapOnce();
        if (renameId(loc, el.value)) after(); else el.value = loc.id;
        return;
      }
      if (el.tagName === 'SELECT' || el.type === 'checkbox') {
        snapshot();
        applyField(loc, el);
        after({ panel: f === 'type' || f === 'icon' || f === 'within' });
        return;
      }
      if (f === 'name' && loc.name !== loc.name.trim()) { loc.name = loc.name.trim(); el.value = loc.name; after({ panel: false }); }
      if (f === 'image') renderPanel();
      return;
    }
    if (el.matches('[data-cf]') && el.tagName === 'SELECT') {
      const cat = S.data.categories.find(c => c.id === el.closest('[data-cat]').dataset.cat);
      mutate(() => { cat[el.dataset.cf] = el.value; });
      return;
    }
    if (el.matches('[data-mf]')) {
      const key = el.dataset.mf;
      if (el.tagName === 'SELECT') { snapshot(); setMeta(key, el.value, el); after({ panel: false }); }
      if (key === 'map.src') loadMap().then(() => after());
      if (key === 'map.reference') applyReference();
      return;
    }
    if (el.dataset.f === 'test-from' || el.dataset.f === 'test-to') {
      if (el.dataset.f === 'test-from') S.testFrom = el.value; else S.testTo = el.value;
      drawTestRoute();
    }
  }

  function changePosMode(loc, mode) {
    if (mode === 'within') {
      const near = S.idx.nearby(loc, 8).find(p => p.id !== loc.id && ['building', 'workshop', 'department'].includes(p.type));
      mutate(() => {
        loc.within = near ? near.id : '';
        delete loc.position;
        delete loc.shape;
      });
      toast(near ? `ย้ายเข้าไปอยู่ใน “${near.name}” — เปลี่ยนอาคารได้ในช่อง “อยู่ในอาคาร/สถานที่”` : 'เลือกอาคารที่สถานที่นี้อยู่');
    } else {
      const a = S.idx.anchor(loc);
      mutate(() => {
        loc.position = a ? { x: round(clamp(a.position.x + 1.5)), y: round(clamp(a.position.y + 1.5)) } : { x: 50, y: 50 };
        delete loc.within;
      });
      setMode('relocate');
    }
  }

  function pickImage(loc, input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const ext = ((file.name.match(/\.(png|jpe?g|webp|gif|svg)$/i) || [])[1] || 'jpg').toLowerCase();
    const base = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || loc.id;
    const safe = `${base}.${ext}`;
    snapshot();
    loc.image = 'images/' + safe;
    S.pendingImages.set(loc.image, file);
    after({ panel: false });
    const imgField = $('[data-f="image"]', els.panel);
    if (imgField) imgField.value = loc.image;
    const thumb = $('.bo-thumb', els.panel);
    if (thumb) thumb.innerHTML = `<img src="${URL.createObjectURL(file)}" alt="">`;
    if (canSave()) return toast(`เลือกรูป “${safe}” แล้ว — จะอัปโหลดให้ตอนกด “บันทึกขึ้นเว็บ”`, '', 5000);
    ask({
      title: 'อย่าลืมอัปโหลดไฟล์รูป',
      body: `ตอน Export ระบบจะดาวน์โหลดรูป “${safe}” ให้ด้วย — อัปโหลดไปไว้ที่โฟลเดอร์ campus-map/images/ บนโฮสติ้ง พร้อมกับ locations.json (รูปจำไว้เฉพาะตอนเปิดหน้านี้อยู่ ถ้าปิดหน้าก่อน ต้องเลือกรูปใหม่)`,
      ok: 'เข้าใจแล้ว', cancel: ''
    });
  }

  function applyReference() {
    const v = Number(els.ref.value) / 100;
    const src = S.data && S.data.meta.map.reference ? resolve(S.data.meta.map.reference) : '';
    els.ref.disabled = !src;
    els.ref.closest('label').title = src ? 'ซ้อนภาพผังต้นฉบับ เพื่อวางหมุดให้ตรงตำแหน่งจริง' : 'ยังไม่ได้กำหนดภาพผังต้นฉบับ (แท็บตั้งค่า)';
    mv.setReference(src, src ? v : 0);
  }

  // ═══════════════════════════════════════ บันทึกขึ้นเว็บ (เว็บ sbtc: CampusMapController)
  function canSave() { return !!(S.server && S.server.loggedIn && S.server.canSave); }

  /** sha1 เป็น hex — crypto.subtle ใช้ได้เฉพาะ https/localhost; ใช้ไม่ได้ = '' แล้วใช้ revision จากเซิร์ฟเวอร์แทน */
  async function sha1(text) {
    try {
      const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {
      return '';
    }
  }

  /** ถามเซิร์ฟเวอร์ว่ามีระบบบันทึกไหม/ล็อกอินอยู่ไหม — โฮสติ้ง static ตอบ 404 หรือ HTML → ใช้ Export ตามเดิม */
  async function probeServer() {
    try {
      const res = await fetch(SERVER + 'session', { credentials: 'same-origin', cache: 'no-store' });
      const json = res.ok && /json/.test(res.headers.get('content-type') || '') ? await res.json() : null;
      S.server = json && json.ok ? json : null;
    } catch (e) {
      S.server = null;
    }
    if (S.server && S.server.loggedIn && !S.baseRevision) S.baseRevision = S.server.revision || '';
    renderServerUi();
  }

  function renderServerUi() {
    const sv = S.server, save = $('#btnSave'), login = $('#btnLogin'), exp = $('#btnExport');
    save.hidden = !canSave();
    login.hidden = !(sv && !sv.loggedIn);
    if (sv && !sv.loggedIn) login.href = sv.loginUrl;
    exp.classList.toggle('bo-primary', !sv);                 // มีระบบบันทึก → Export เป็นปุ่มรอง
    exp.querySelector('span').textContent = sv ? 'Export' : 'Export locations.json';
    if (canSave()) save.title = `บันทึกขึ้นเว็บทันทีในชื่อ ${sv.user} (Ctrl+S) — ไม่ต้องอัปโหลดไฟล์เอง`;
    if (S.data) updateStatus();
  }

  /** รูปที่เลือกจากเครื่องซึ่งยังมีสถานที่ใช้อยู่ */
  function usedPendingImages() {
    const used = new Set(S.data.locations.map(l => l.image).filter(Boolean));
    return [...S.pendingImages].filter(([path]) => used.has(path));
  }

  async function saveToServer(opt = {}) {
    if (S.saving || !canSave()) return;
    if (S.server.problem) return ask({ title: 'บันทึกขึ้นเว็บไม่ได้', body: S.server.problem, ok: 'ปิด', cancel: '' });
    const issues = D.validate(S.data, S.shapeIds.size ? S.shapeIds : null).filter(i => i.level === 'error');
    if (issues.length && !await ask({
      title: `พบข้อผิดพลาด ${issues.length} รายการ`,
      body: 'ข้อมูลที่ผิดอาจทำให้บางสถานที่ไม่แสดงบนแผนผัง แนะนำให้แก้ในแท็บ “ตรวจ” ก่อน — ต้องการบันทึกต่อหรือไม่?',
      ok: 'บันทึกต่อ', cancel: 'กลับไปแก้'
    })) { switchTab('check'); return; }

    const fd = new FormData();
    fd.append('_csrf', S.server.csrf);
    fd.append('base', S.baseRevision);
    if (opt.force) fd.append('force', '1');
    const updatedBefore = S.data.meta.updated;
    S.data.meta.updated = today();
    fd.append('data', serialize(S.data));
    const map = pendingMap();
    const files = [];
    if (map) files.push([map.path, await (await fetch(map.dataUrl)).blob()]);
    usedPendingImages().forEach(f => files.push(f));
    files.forEach(([path, blob]) => fd.append('images[]', blob, path.split('/').pop()));
    const total = files.reduce((n, [, b]) => n + b.size, 0);
    if (S.server.maxPost && total > S.server.maxPost * 0.95) {
      S.data.meta.updated = updatedBefore;
      return ask({ title: 'ไฟล์ภาพรวมกันใหญ่เกินไป', body: `เซิร์ฟเวอร์รับได้ไม่เกิน ${Math.round(S.server.maxPost / 1048576)} MB ต่อครั้ง — ย่อขนาดภาพแผนผัง/รูปสถานที่ก่อนบันทึก`, ok: 'ปิด', cancel: '' });
    }

    const btn = $('#btnSave'), label = btn.querySelector('span');
    S.saving = true;
    btn.disabled = true;
    label.textContent = files.length ? 'กำลังอัปโหลด…' : 'กำลังบันทึก…';
    let res, json;
    try {
      res = await fetch(SERVER + 'save', { method: 'POST', body: fd, credentials: 'same-origin' });
      json = await res.json().catch(() => null);
    } catch (e) {
      json = null;
    } finally {
      S.saving = false;
      btn.disabled = false;
      label.textContent = 'บันทึกขึ้นเว็บ';
    }

    if (json && json.ok) {
      S.baseRevision = json.revision;
      S.serverPrint = fingerprint(S.data);
      S.exportedPrint = null;
      if (map) { S.mapFile = null; try { localStorage.removeItem(MAPFILE_KEY); } catch (e) { /* */ } }
      files.forEach(([path]) => S.pendingImages.delete(path));
      try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* */ }
      updateStatus();
      return toast('บันทึกขึ้นเว็บแล้ว — ผู้ชมเห็นข้อมูลใหม่ทันที' + (json.files && json.files.length ? ` (อัปโหลดภาพ ${json.files.length} ไฟล์)` : ''), 'ok', 4000);
    }

    S.data.meta.updated = updatedBefore;
    if (res && res.status === 409 && json && json.conflict) {
      const ok = await ask({
        title: 'ข้อมูลบนเว็บเปลี่ยนไปแล้ว',
        body: json.error + ' — ถ้าบันทึกทับ การแก้ไขของอีกคนจะหายไปจากหน้าเว็บ (เซิร์ฟเวอร์สำรองไฟล์เดิมไว้ให้) · ถ้าไม่แน่ใจ ให้กด Backup เก็บงานของคุณไว้ แล้วโหลดหน้านี้ใหม่เพื่อดูข้อมูลล่าสุดก่อน',
        ok: 'บันทึกทับ', cancel: 'ยกเลิก', danger: true
      });
      if (ok) saveToServer({ force: true });
      return;
    }
    if (res && res.status === 401) {
      S.server.loggedIn = false;
      renderServerUi();
      return ask({ title: 'ต้องเข้าสู่ระบบใหม่', body: (json && json.error) || 'เซสชันหมดอายุ', ok: 'ตกลง', cancel: '' });
    }
    ask({
      title: 'บันทึกขึ้นเว็บไม่สำเร็จ',
      body: (json && json.error) || 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่ (งานที่แก้ยังอยู่ในหน้านี้ หรือกด Export เพื่อเก็บไฟล์ไว้ก่อน)',
      ok: 'ปิด', cancel: ''
    });
  }

  // ═══════════════════════════════════════ files
  async function exportFile() {
    const issues = D.validate(S.data, S.shapeIds.size ? S.shapeIds : null);
    const errs = issues.filter(i => i.level === 'error');
    if (errs.length && !await ask({
      title: `พบข้อผิดพลาด ${errs.length} รายการ`,
      body: 'ข้อมูลที่ผิดอาจทำให้บางสถานที่ไม่แสดงบนแผนผัง แนะนำให้แก้ในแท็บ “ตรวจ” ก่อน — ต้องการ Export ต่อหรือไม่?',
      ok: 'Export ต่อ', cancel: 'กลับไปแก้'
    })) { switchTab('check'); return; }
    S.data.meta.updated = today();
    const text = serialize(S.data);
    download('locations.json', text);
    const map = pendingMap();
    const mapName = map ? map.path.split('/').pop() : '';
    if (map) download(mapName, await (await fetch(map.dataUrl)).blob());
    usedPendingImages().forEach(([path, file]) => download(path.split('/').pop(), file));
    S.exportedPrint = fingerprint(S.data);
    updateStatus();
    ask({
      title: map ? 'ดาวน์โหลด locations.json และภาพแผนผังแล้ว' : 'ดาวน์โหลด locations.json แล้ว',
      body: 'ขั้นต่อไป: อัปโหลด locations.json ทับ campus-map/locations.json บนโฮสติ้ง (File Manager / FTP)' +
        (map ? ` และอัปโหลดภาพ “${mapName}” ไปไว้ที่ campus-map/images/` : '') +
        ' — ถ้าเพิ่มรูปสถานที่ใหม่ ให้อัปโหลดไปที่ campus-map/images/ ด้วย แล้วเปิดหน้าแผนผังเพื่อตรวจดู',
      ok: 'เข้าใจแล้ว', cancel: ''
    });
  }

  function backupFile() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = `locations-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
    download(name, serialize(S.data));
    toast('ดาวน์โหลดไฟล์สำรองแล้ว: ' + name);
  }

  async function importFile() {
    const file = els.file.files && els.file.files[0];
    els.file.value = '';
    if (!file) return;
    let data, legacy = false;
    try {
      const parsed = JSON.parse(await file.text());
      // ไฟล์แบบเก่า = array ของสถานที่อย่างเดียว → ใช้ประเภท/ตั้งค่า/ทางเดินชุดปัจจุบัน แทนที่เฉพาะรายการสถานที่
      legacy = Array.isArray(parsed);
      const cur = JSON.parse(serialize(S.data));
      data = D.normalize(legacy ? { meta: cur.meta, categories: cur.categories, paths: cur.paths, locations: parsed } : parsed);
    } catch (err) {
      return ask({ title: 'เปิดไฟล์ไม่ได้', body: 'ไฟล์นี้ไม่ใช่ JSON ที่ถูกต้อง: ' + err.message, ok: 'ปิด', cancel: '' });
    }
    const errs = D.validate(data).filter(i => i.level === 'error').length;
    const ok = await ask({
      title: `นำเข้า “${file.name}”?`,
      body: (legacy
        ? `ไฟล์นี้มีเฉพาะรายการสถานที่ ${data.locations.length} รายการ — จะใช้ประเภท ตั้งค่า และทางเดินชุดเดิม`
        : `พบสถานที่ ${data.locations.length} รายการ, ประเภท ${data.categories.length} ประเภท, จุดทางเดิน ${data.paths.nodes.length} จุด`) +
        (errs ? ` · มีข้อผิดพลาด ${errs} รายการ (แก้ได้ในแท็บ “ตรวจ”)` : '') +
        ' — ข้อมูลที่กำลังแก้อยู่จะถูกแทนที่ (ย้อนกลับได้ด้วย Undo)',
      ok: 'นำเข้า'
    });
    if (!ok) return;
    snapshot();
    const prevSrc = S.data.meta.map.src;
    S.selected = null;
    setData(data);
    after();
    if (data.meta.map.src !== prevSrc) loadMap();
    toast('นำเข้าแล้ว — ตรวจดูแล้วกด Export เพื่อนำขึ้นเว็บ');
  }

  function preview(id) {
    try {
      const data = JSON.parse(serialize(S.data));
      const map = pendingMap();
      if (map) data.meta.map.src = map.dataUrl;      // ภาพยังไม่ขึ้นเว็บ → ส่งตัวภาพไปให้หน้าตัวอย่างด้วย
      localStorage.setItem(PREVIEW_KEY, JSON.stringify(data));
    } catch (e) {
      return toast('บันทึกข้อมูลตัวอย่างไม่ได้ (เบราว์เซอร์ปิด localStorage)', 'error');
    }
    window.open(BASE + '?preview=1' + (id ? '#' + encodeURIComponent(id) : ''), 'campus-map-preview');
  }

  function download(name, content) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type: 'application/json;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  // ═══════════════════════════════════════ ui helpers
  function ask({ title, body, ok = 'ตกลง', cancel = 'ยกเลิก', danger = false }) {
    return new Promise(res => {
      const dlg = els.dialog;
      dlg.innerHTML = `<form method="dialog">
        <h2>${esc(title)}</h2><p>${esc(body)}</p>
        <div class="bo-dialog-actions">
          ${cancel ? `<button class="bo-btn" value="cancel">${esc(cancel)}</button>` : ''}
          <button class="bo-btn ${danger ? 'bo-danger-solid' : 'bo-primary'}" value="ok" autofocus>${esc(ok)}</button>
        </div></form>`;
      dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'), { once: true });
      dlg.showModal();
    });
  }

  let toastT = 0;
  function toast(msg, tone = '', ms = 3200) {
    els.toast.textContent = msg;
    els.toast.className = 'bo-toast is-on' + (tone ? ' is-' + tone : '');
    clearTimeout(toastT);
    toastT = setTimeout(() => { els.toast.className = 'bo-toast'; }, ms);
  }

  function today() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function clamp(v) { return Math.min(100, Math.max(0, v)); }
  function round(v) { return Math.round(v * 100) / 100; }
})();
