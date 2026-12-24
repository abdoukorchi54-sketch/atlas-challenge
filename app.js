'use strict';
/* ========== البيانات ========== */
const CONTS = { F:'أفريقيا', A:'آسيا', E:'أوروبا', N:'أمريكا الشمالية', S:'أمريكا الجنوبية', O:'أوقيانوسيا' };
const COUNTRIES = window.RAW.trim().split('\n').map(line => {
  const [id, code, name, cap, cont, pop, area, cur, lang, note] = line.split('|');
  return { id, code, name, cap, cont, pop: +pop, area: +area, cur, lang, note };
});
const BY_ID = new Map(COUNTRIES.map(c => [c.id, c]));
const OTHER_NAMES = { '732':'الصحراء الغربية', '304':'غرينلاند', '630':'بورتوريكو', '010':'القارة القطبية الجنوبية', '540':'كاليدونيا الجديدة', '238':'جزر فوكلاند' };
const WELL_KNOWN = new Set('012 818 504 788 682 784 634 368 760 400 422 275 792 364 356 156 392 410 643 250 276 826 380 724 620 300 528 756 752 578 840 124 484 076 032 152 170 192 036 554 710 566 586 360'.split(' '));
const flagURL = c => `https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3/${c.code}.svg`;
const MAP_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';

/* ========== الحفظ ========== */
function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* التخزين ممتلئ أو معطل */ }
}
const state = Object.assign(
  { xp:0, mastery:{}, games:0, correct:0, total:0, bestStreak:0, best:{}, days:0, lastDay:'', sound:true, theme:'dark' },
  load('atlas2', {})
);
// نقل تقدم النسخة القديمة
load('atlas_mastered', []).forEach(id => { if (BY_ID.has(id) && state.mastery[id] === undefined) state.mastery[id] = 3; });
const save = () => store('atlas2', state);
const isMastered = id => (state.mastery[id] || 0) >= 3;
const masteredCount = () => COUNTRIES.filter(c => isMastered(c.id)).length;

/* ========== أدوات عامة ========== */
const $ = s => document.querySelector(s);
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  });
  node.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return node;
}
const shuffle = a => d3.shuffle([...a]);
const fmt = n => new Intl.NumberFormat('ar-DZ', { maximumFractionDigits: 3 }).format(n);
const popText = c => c.pop >= 1000 ? `${fmt(c.pop / 1000)} مليار` : c.pop >= 1 ? `${fmt(c.pop)} مليون` : `${fmt(Math.round(c.pop * 1e6))} نسمة`;
const areaText = c => c.area >= 1 ? `${fmt(Math.round(c.area * 1000))} كم²` : `${fmt(+(c.area * 1000).toFixed(2))} كم²`;
const norm = s => s.trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u0652]/g, '');

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}
let audio;
function beep(good) {
  if (navigator.vibrate) navigator.vibrate(good ? 25 : [60, 40, 60]);
  if (!state.sound) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    (good ? [660, 880] : [220, 160]).forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .09;
      o.frequency.value = f; o.type = good ? 'sine' : 'triangle';
      g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .16);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .17);
    });
  } catch { /* لا صوت */ }
}
function confetti() {
  for (let i = 0; i < 70; i++) {
    const p = el('div', { class:'confetti' });
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = ['#ffdc8f', '#35d0ba', '#ff6b6b', '#3ddc84', '#6aa8ff'][i % 5];
    p.style.animationDelay = Math.random() * .5 + 's';
    document.body.append(p); setTimeout(() => p.remove(), 2600);
  }
}

/* ========== المستويات ========== */
const RANKS = [[0,'مسافر مبتدئ'],[200,'مستكشف'],[600,'رحّالة'],[1500,'ملّاح'],[3000,'جغرافي'],[6000,'ابن بطوطة']];
function refreshHeader() {
  const rank = [...RANKS].reverse().find(r => state.xp >= r[0]);
  $('#rankLabel').textContent = rank[1];
  $('#xpChip').textContent = `⭐ ${state.xp}`;
  $('#streakChip').textContent = `🔥 ${state.days}`;
  $('#streakChip').title = 'أيام متتالية';
  $('#soundBtn').textContent = state.sound ? '🔊' : '🔇';
  document.documentElement.dataset.theme = state.theme;
}
function touchDay() {
  const day = d => d.toLocaleDateString('en-CA');
  const today = day(new Date()), y = new Date(); y.setDate(y.getDate() - 1);
  if (state.lastDay === today) return;
  state.days = state.lastDay === day(y) ? state.days + 1 : 1;
  state.lastDay = today;
}

/* ========== الخريطة ========== */
const svg = d3.select('#map');
const defs = svg.append('defs');
const root = svg.append('g');
const layers = {};
['sphere','grat','countries','flags','selflag','draw','dots','labels'].forEach(n => layers[n] = root.append('g'));
const map = {
  features: [], byId: new Map(), neighbors: new Map(), ready: false,
  globe: false, allFlags: false, selected: null, cont: 'all', onPick: null, k: 1
};
let projection = d3.geoNaturalEarth1();
const path = d3.geoPath(projection);
let width = 360, height = 500, baseScale = 100, lastT = d3.zoomIdentity;
const draw = { on:false, tool:'pen', color:'#ff6b6b', size:4, strokes: load('atlas_strokes', []), paint: load('atlas_paint', {}), current:null };

const zoom = d3.zoom().scaleExtent([1, 60]).clickDistance(9)
  .filter(e => (!draw.on || draw.tool === 'move' || draw.tool === 'fill' || e.type === 'wheel') && !e.button)
  .on('zoom', e => {
    const t = e.transform;
    map.k = t.k;
    if (map.globe) {
      if (Math.abs(t.k - lastT.k) < 1e-6) {
        const r = projection.rotate(), s = 75 / projection.scale();
        projection.rotate([r[0] + (t.x - lastT.x) * s, Math.max(-85, Math.min(85, r[1] - (t.y - lastT.y) * s))]);
      }
      projection.scale(baseScale * t.k);
      lastT = t; map.moving = true; scheduleRender();
    } else {
      root.attr('transform', t); lastT = t; sizeByZoom();
    }
  });
zoom.on('end', () => { if (map.moving) { map.moving = false; scheduleRender(); } });
svg.call(zoom).on('dblclick.zoom', null);

let frame = 0;
function scheduleRender() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); }); }

function fitProjection() {
  const box = svg.node().getBoundingClientRect();
  if (!box.width || !box.height) return;
  width = box.width; height = box.height;
  if (map.globe) {
    projection = d3.geoOrthographic().rotate([-10, -20]).clipAngle(90);
    projection.fitExtent([[18, 70], [width - 18, height - 20]], { type:'Sphere' });
  } else {
    projection = d3.geoNaturalEarth1();
    projection.fitExtent([[4, 60], [width - 4, height - 10]], { type:'Sphere' });
  }
  baseScale = projection.scale();
  path.projection(projection);
  root.attr('transform', null);
  svg.classed('globe', map.globe);
}
function resetView() {
  lastT = d3.zoomIdentity; svg.node().__zoom = d3.zoomIdentity; map.k = 1;
  fitProjection(); render();
}

function render() {
  if (!map.ready) return;
  layers.sphere.selectAll('path').data([{ type:'Sphere' }]).join('path').attr('class','sphere').attr('d', path);
  layers.grat.selectAll('path').data([d3.geoGraticule10()]).join('path').attr('class','grat').attr('d', path);
  layers.countries.selectAll('path').data(map.features, d => d.key).join(
    enter => enter.append('path').on('click', (e, d) => pick(d))
  ).attr('d', path);
  styleCountries();
  renderFlags();
  renderDots();
  renderDraw();
  renderLabel();
}

function styleCountries() {
  layers.countries.selectAll('path')
    .attr('class', d => {
      const c = BY_ID.get(d.key);
      let cls = 'country';
      if (map.cont !== 'all' && (!c || c.cont !== map.cont)) cls += ' dim';
      if (!map.onPick && c && isMastered(c.id)) cls += ' done';
      if (map.selected === d.key) cls += ' sel';
      if (d.mark) cls += ' ' + d.mark;
      return cls;
    })
    .style('fill', d => (!d.mark && !map.onPick && draw.paint[d.key]) || null);
}
function mark(key, cls) {
  const f = map.byId.get(key); if (!f) return;
  f.mark = cls; styleCountries(); renderDots();
}
function clearMarks() { map.features.forEach(f => delete f.mark); styleCountries(); renderDots(); }

/* العلم داخل حدود الدولة: قصّ صورة العلم بشكل كل جزء من أجزائها */
function flagParts(f, limit) {
  const geom = f.geometry;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  return polys.map((coordinates, i) => {
    const g = { type:'Polygon', coordinates };
    return { g, i, area: d3.geoArea(g) };
  }).sort((a, b) => b.area - a.area).slice(0, limit);
}
function drawFlag(layer, f, c, limit) {
  flagParts(f, limit).forEach(part => {
    const d = path(part.g); if (!d) return;
    const [[x0, y0], [x1, y1]] = path.bounds(part.g);
    const w = x1 - x0, h = y1 - y0;
    if (!(w > 0 && h > 0)) return;
    const clip = `clip-${layer.attr('data-n')}-${c.id}-${part.i}`;
    defs.append('clipPath').attr('id', clip).attr('data-n', layer.attr('data-n')).append('path').attr('d', d);
    layer.append('image').attr('class','flagimg').attr('href', flagURL(c))
      .attr('x', x0).attr('y', y0).attr('width', w).attr('height', h)
      .attr('preserveAspectRatio','xMidYMid slice').attr('clip-path', `url(#${clip})`);
  });
}
layers.flags.attr('data-n','all');
layers.selflag.attr('data-n','sel');
function renderFlags() {
  layers.flags.selectAll('*').remove(); layers.selflag.selectAll('*').remove();
  defs.selectAll('clipPath').remove();
  if (map.allFlags && !map.onPick && !(map.globe && map.moving)) {
    map.features.forEach(f => {
      const c = BY_ID.get(f.key);
      if (c && (map.cont === 'all' || c.cont === map.cont)) drawFlag(layers.flags, f, c, 4);
    });
  }
  const f = map.byId.get(map.selected), c = BY_ID.get(map.selected);
  if (f && c && !map.onPick) {
    drawFlag(layers.selflag, f, c, 30);
    layers.selflag.append('path').attr('class','outline').attr('d', path(f));
  }
}

const isFront = lonlat => !map.globe || d3.geoDistance(lonlat, [-projection.rotate()[0], -projection.rotate()[1]]) < Math.PI / 2;
function renderDots() {
  const small = map.features.filter(f => {
    const c = BY_ID.get(f.key);
    return c && c.area < 12 && isFront(f.center) && (map.cont === 'all' || c.cont === map.cont);
  });
  layers.dots.selectAll('circle').data(small, d => d.key).join(
    enter => enter.append('circle').on('click', (e, d) => pick(d))
  )
    .attr('class', d => `dot ${d.mark || (!map.onPick && isMastered(d.key) ? 'done' : '')}`)
    .attr('cx', d => projection(d.center)[0]).attr('cy', d => projection(d.center)[1]);
  sizeByZoom();
}
function sizeByZoom() {
  const z = map.globe ? 1 : map.k;
  layers.dots.selectAll('circle').attr('r', 4 / z);
  layers.labels.selectAll('text').style('font-size', `${15 / z}px`).style('stroke-width', `${3 / z}px`);
}
function renderLabel() {
  const f = map.byId.get(map.selected), c = BY_ID.get(map.selected);
  const data = f && c && !map.onPick && isFront(f.center) ? [f] : [];
  layers.labels.selectAll('text').data(data).join('text').attr('class','label')
    .attr('x', d => projection(d.center)[0]).attr('y', d => projection(d.center)[1])
    .text(() => c.name);
  sizeByZoom();
}

function focusOn(geo, center, maxK = 14) {
  if (!map.ready) return;
  if (map.globe) {
    projection.rotate([-center[0], -center[1]]);
    const k = Math.max(1, Math.min(maxK, 1.6));
    lastT = d3.zoomIdentity.scale(k); svg.node().__zoom = lastT; map.k = k;
    projection.scale(baseScale * k); render(); return;
  }
  const [[x0, y0], [x1, y1]] = path.bounds(geo);
  const k = Math.max(1, Math.min(maxK, .7 / Math.max((x1 - x0) / width, (y1 - y0) / (height * .55))));
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  svg.transition().duration(800).call(zoom.transform,
    d3.zoomIdentity.translate(width / 2 - k * cx, height * (game ? .34 : .3) - k * cy).scale(k));
}
const CONT_VIEW = { F:[20,3], A:[90,35], E:[15,53], N:[-95,42], S:[-60,-20], O:[145,-25] };
const CONT_ZOOM = { F:2.4, A:2.1, E:4, N:2, S:2.4, O:2.6 };
function focusCont(key) {
  if (!map.ready) return;
  if (key === 'all') return resetView();
  const center = CONT_VIEW[key], k = CONT_ZOOM[key];
  if (map.globe) return focusOn(null, center);
  const [x, y] = projection(center);
  svg.transition().duration(800).call(zoom.transform,
    d3.zoomIdentity.translate(width / 2 - k * x, height / 2 - k * y).scale(k));
}

function pick(f) {
  if (draw.on) {
    if (draw.tool === 'fill') {
      draw.paint[f.key] = draw.color; store('atlas_paint', draw.paint); styleCountries();
    }
    return;
  }
  if (map.onPick) return map.onPick(f);
  select(f.key, false);
}

function select(key, fly) {
  map.selected = key;
  const f = map.byId.get(key), c = BY_ID.get(key);
  styleCountries(); renderFlags(); renderLabel();
  if (f && fly) focusOn(f.main, f.center);
  showSheet(c, f);
}
function closeSheet() {
  map.selected = null; $('#sheet').classList.add('hidden');
  if (map.ready) { styleCountries(); renderFlags(); renderLabel(); }
}
function showSheet(c, f) {
  const sheet = $('#sheet');
  sheet.replaceChildren();
  sheet.classList.remove('hidden');
  sheet.scrollTop = 0;
  const x = el('button', { class:'x', onclick: closeSheet, 'aria-label':'إغلاق' }, '✕');
  if (!c) {
    const name = OTHER_NAMES[f.key] || f.properties.name;
    sheet.append(el('div', { class:'shead' }, el('div', {}, el('h2', {}, name)), x),
      el('p', { class:'note' }, 'هذه المنطقة غير مدرجة ضمن بيانات التطبيق.'));
    return;
  }
  const near = [...(map.neighbors.get(c.id) || [])].map(id => BY_ID.get(id)).filter(Boolean);
  const fact = (k, v) => el('div', { class:'fact' }, el('span', {}, k), el('b', {}, v));
  sheet.append(
    el('div', { class:'shead' },
      el('img', { src: flagURL(c), alt:`علم ${c.name}`, crossorigin:'anonymous' }),
      el('div', {}, el('h2', {}, c.name), el('small', {}, CONTS[c.cont] + (isMastered(c.id) ? ' • ✅ متقنة' : ''))), x),
    el('div', { class:'facts' },
      fact('🏛️ العاصمة', c.cap), fact('👥 السكان (تقريباً)', popText(c)),
      fact('📐 المساحة (تقريباً)', areaText(c)), fact('💰 العملة', c.cur), fact('🗣️ اللغة', c.lang)),
    el('p', { class:'note' }, c.note),
    near.length ? el('div', { class:'sub' }, 'الجيران على الخريطة:') : null,
    el('div', { class:'tags' }, ...near.map(n => el('button', { onclick: () => select(n.id, true) }, n.name))),
    el('div', { class:'row' },
      el('button', { class:'primary', onclick: () => startQuiz('about', c) }, '🎯 اختبرني فيها'),
      f ? el('button', { onclick: () => focusOn(f.main, f.center, 30) }, '🔍 تقريب') : null)
  );
}

/* ========== الرسم ========== */
function renderDraw() {
  layers.draw.style('display', map.onPick ? 'none' : null); // لا يظهر الرسم أثناء اللعب
  const items = draw.current ? [...draw.strokes, draw.current] : draw.strokes;
  layers.draw.selectAll('path').data(items).join('path').attr('class','stroke')
    .attr('stroke', d => d.color).attr('stroke-width', d => d.size)
    .attr('d', d => path({ type:'LineString', coordinates: d.pts.length > 1 ? d.pts : [d.pts[0], d.pts[0]] }));
}
function eventLonLat(e) {
  const [x, y] = d3.pointer(e, root.node());
  const p = projection.invert([x, y]);
  if (!p || !p.every(Number.isFinite)) return null;
  const back = projection(p); // تجاهل النقاط خارج حدود العالم
  return back && Math.hypot(back[0] - x, back[1] - y) < 2 ? p : null;
}
function eraseAt(e) {
  const [x, y] = d3.pointer(e, root.node()), tol = 16 / (map.globe ? 1 : map.k);
  const before = draw.strokes.length;
  draw.strokes = draw.strokes.filter(s => !s.pts.some(p => { const q = projection(p); return Math.hypot(q[0] - x, q[1] - y) < tol; }));
  if (before !== draw.strokes.length) { store('atlas_strokes', draw.strokes); renderDraw(); }
}
let erasing = false;
svg.on('pointerdown.draw', e => {
  if (!draw.on) return;
  if (draw.tool === 'erase') { erasing = true; eraseAt(e); return; }
  if (draw.tool !== 'pen' || !e.isPrimary) { draw.current = null; return; }
  const p = eventLonLat(e); if (!p) return;
  svg.node().setPointerCapture(e.pointerId);
  draw.current = { color: draw.color, size: draw.size, pts:[p] }; renderDraw();
}).on('pointermove.draw', e => {
  if (erasing) return eraseAt(e);
  if (!draw.current || !e.isPrimary) return;
  const p = eventLonLat(e); if (p) { draw.current.pts.push(p); renderDraw(); }
}).on('pointerup.draw pointercancel.draw', () => {
  erasing = false;
  if (!draw.current) return;
  draw.strokes.push(draw.current); draw.current = null; store('atlas_strokes', draw.strokes); renderDraw();
});

function buildDrawBar() {
  const bar = $('#drawBar'); bar.replaceChildren();
  const tool = (id, label) => el('button', { class: draw.tool === id ? 'on' : '', onclick: () => { draw.tool = id; buildDrawBar(); } }, label);
  bar.append(tool('pen','✏️ قلم'), tool('fill','🪣 تلوين'), tool('erase','🧽 ممحاة'), tool('move','✋ تحريك'));
  ['#ff6b6b','#ffd34d','#3ddc84','#4db8ff','#b98cff','#ffffff','#111827'].forEach(col => {
    const b = el('button', { class:'swatch' + (draw.color === col ? ' on' : ''), 'aria-label':'لون', onclick: () => { draw.color = col; buildDrawBar(); } });
    b.style.background = col; bar.append(b);
  });
  bar.append(
    el('button', { onclick: () => { draw.size = draw.size >= 12 ? 2 : draw.size + (draw.size < 4 ? 2 : 4); buildDrawBar(); } }, `السمك ${draw.size}`),
    el('button', { onclick: () => { draw.strokes.pop(); store('atlas_strokes', draw.strokes); renderDraw(); } }, '↩️ تراجع'),
    el('button', { onclick: () => {
      if (!confirm('مسح كل الرسم والتلوين؟')) return;
      draw.strokes = []; draw.paint = {}; store('atlas_strokes', []); store('atlas_paint', {}); renderDraw(); styleCountries();
    } }, '🗑️ مسح الكل')
  );
}

/* ========== تحميل الخريطة ========== */
async function initMap() {
  $('#retryBtn').classList.add('hidden');
  try {
    const res = await fetch(MAP_URL);
    if (!res.ok) throw new Error(res.status);
    const topo = await res.json();
    const geoms = topo.objects.countries.geometries;
    const keyOf = g => g.id !== undefined ? String(g.id).padStart(3, '0') : 'x-' + g.properties.name;
    const feats = topojson.feature(topo, topo.objects.countries).features;
    const groups = new Map();
    feats.forEach(f => {
      const key = keyOf(f);
      if (!f.geometry) return;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      if (!groups.has(key)) groups.set(key, { type:'Feature', key, properties: f.properties, polys: [] });
      groups.get(key).polys.push(...polys);
    });
    map.features = [...groups.values()].map(f => {
      f.geometry = { type:'MultiPolygon', coordinates: f.polys };
      const main = d3.greatest(f.polys, p => d3.geoArea({ type:'Polygon', coordinates:p }));
      f.main = { type:'Polygon', coordinates: main };
      f.center = d3.geoCentroid(f.main);
      delete f.polys;
      return f;
    });
    map.byId = new Map(map.features.map(f => [f.key, f]));
    topojson.neighbors(geoms).forEach((list, i) => {
      const a = keyOf(geoms[i]);
      if (!map.neighbors.has(a)) map.neighbors.set(a, new Set());
      list.forEach(j => { const b = keyOf(geoms[j]); if (b !== a) map.neighbors.get(a).add(b); });
    });
    map.ready = true;
    $('#loading').classList.add('hidden');
    resetView();
  } catch (err) {
    console.error(err);
    $('#loadingMsg').textContent = 'تعذّر تحميل الخريطة. تأكد من الإنترنت في أول تشغيل.';
    $('#retryBtn').classList.remove('hidden');
  }
}

/* ========== قسم التعلّم ========== */
let learnCont = 'all';
const inCont = key => COUNTRIES.filter(c => key === 'all' || c.cont === key);
function contSelect(value, onchange) {
  const s = el('select', { 'aria-label':'القارة', onchange: e => onchange(e.target.value) },
    el('option', { value:'all' }, '🌐 كل العالم'), ...Object.entries(CONTS).map(([k, v]) => el('option', { value:k }, v)));
  s.value = value; return s;
}
const lazyFlag = c => el('img', { src: flagURL(c), alt:'', loading:'lazy', crossorigin:'anonymous' });
function showOnMap(id) {
  go('map'); map.cont = 'all'; $('#contSelect').value = 'all';
  if (!map.ready) return toast('الخريطة لم تُحمّل بعد');
  render();
  if (map.byId.has(id)) select(id, true);
  else { map.selected = null; showSheet(BY_ID.get(id)); }
}
function renderLearn() {
  const view = $('#view-learn'); view.replaceChildren();
  const list = el('div', { class:'grid' });
  const search = el('input', { class:'search', type:'search', placeholder:'ابحث بالاسم أو العاصمة...' });
  const fill = () => {
    const q = norm(search.value);
    list.replaceChildren(...inCont(learnCont).filter(c => !q || norm(c.name).includes(q) || norm(c.cap).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
      .map(c => el('button', { class:'countrycard', onclick: () => showOnMap(c.id) },
        lazyFlag(c), el('div', {}, el('b', {}, c.name + (isMastered(c.id) ? ' ✅' : '')), el('span', {}, c.cap)))));
  };
  search.addEventListener('input', fill);
  view.append(el('div', { class:'wrap' },
    el('h2', { class:'title' }, 'موسوعة الدول'),
    el('div', { class:'row', style:'margin-bottom:10px' },
      contSelect(learnCont, v => { learnCont = v; fill(); }),
      el('button', { class:'primary', onclick: flashcards }, '🃏 بطاقات المراجعة'),
      el('button', { onclick: downloadOffline }, '⬇️ للعمل دون إنترنت')),
    search, list));
  fill();
}
function flashcards() {
  const view = $('#view-learn'); view.replaceChildren();
  // الأقل إتقاناً أولاً
  const deck = shuffle(inCont(learnCont)).sort((a, b) => (state.mastery[a.id] || 0) - (state.mastery[b.id] || 0));
  let i = 0, open = false;
  const show = () => {
    const c = deck[i];
    const card = el('div', { class:'flash', onclick: () => { open = !open; show(); } });
    card.append(lazyFlag(c));
    if (open) card.append(el('h2', { class:'title' }, c.name), el('b', {}, `العاصمة: ${c.cap}`), el('p', { class:'note' }, c.note));
    else card.append(el('p', { class:'sub' }, 'ما هذه الدولة وما عاصمتها؟ المس لكشف الإجابة'));
    view.replaceChildren(el('div', { class:'wrap' },
      el('div', { class:'row' }, el('button', { onclick: renderLearn }, '→ رجوع'), el('span', { class:'chip' }, `${i + 1} / ${deck.length}`)),
      card,
      el('div', { class:'row', style:'justify-content:center' },
        el('button', { onclick: () => next(false) }, '🔁 أحتاج مراجعة'),
        el('button', { class:'primary', onclick: () => next(true) }, '👍 أعرفها'))));
  };
  const next = known => {
    const c = deck[i];
    if (!known) deck.splice(Math.min(deck.length, i + 6), 0, c);
    i++; open = false;
    if (i >= deck.length) { toast('أنهيت البطاقات، أحسنت!'); renderLearn(); } else show();
  };
  show();
}
async function downloadOffline() {
  if (!navigator.serviceWorker?.controller) return toast('افتح التطبيق من رابطه ثم أعد تحميل الصفحة أولاً');
  toast('جاري تنزيل الأعلام...');
  let failed = 0;
  for (let i = 0; i < COUNTRIES.length; i += 8) {
    await Promise.all(COUNTRIES.slice(i, i + 8).map(c => fetch(flagURL(c)).then(r => { if (!r.ok) failed++; }).catch(() => failed++)));
  }
  toast(failed ? `تعذّر تنزيل ${failed} علماً، أعد المحاولة` : '✅ صار التطبيق جاهزاً دون إنترنت');
}

/* ========== اللعب ========== */
const MODES = [
  ['mix','🧠','التحدي الشامل','كل أنواع الأسئلة في جولة واحدة'],
  ['locate','📍','أين تقع؟','اعثر على الدولة في الخريطة'],
  ['identify','🏷️','ما اسمها؟','دولة مظللة على الخريطة'],
  ['flag','🚩','علم من؟','تعرّف على الدولة من علمها'],
  ['pickflag','🎌','اختر العلم','من بين أربعة أعلام'],
  ['capital','🏛️','العواصم','ما عاصمة الدولة؟'],
  ['shape','🧩','شكل الدولة','خمّنها من حدودها فقط'],
  ['neighbor','🤝','الجيران','من يشارك الدولة حدودها؟'],
  ['compare','⚖️','أيهما أكبر؟','السكان والمساحة'],
  ['blitz','⚡','سباق 60 ثانية','أكبر عدد من الإجابات'],
  ['review','🔁','مراجعة أخطائي','الدول التي أخطأت فيها']
];
const settings = { cont:'all', level:'easy' };
function renderPlay() {
  const view = $('#view-play'); view.replaceChildren();
  const level = el('select', { 'aria-label':'المستوى', onchange: e => settings.level = e.target.value },
    el('option', { value:'easy' }, '🟢 سهل'), el('option', { value:'medium' }, '🟡 متوسط'), el('option', { value:'hard' }, '🔴 خبير'));
  level.value = settings.level;
  view.append(el('div', { class:'wrap' },
    el('h2', { class:'title' }, 'اختر تحدّيك'),
    el('div', { class:'row', style:'margin-bottom:12px' }, contSelect(settings.cont, v => settings.cont = v), level),
    el('div', { class:'grid' }, ...MODES.map(([id, icon, name, desc]) =>
      el('button', { class:'mode' + (id === 'mix' ? ' hero' : ''), onclick: () => startQuiz(id) },
        el('i', {}, icon), el('b', {}, name),
        el('span', {}, desc + (state.best[id] ? ` • الأفضل: ${state.best[id]}` : '')))))));
}

function pool() {
  let list = inCont(settings.cont);
  if (settings.level === 'easy') list = list.filter(c => WELL_KNOWN.has(c.id));
  else if (settings.level === 'medium') list = list.filter(c => WELL_KNOWN.has(c.id) || c.pop >= 5);
  // قارات صغيرة العدد: نوسّع حتى تكفي الخيارات
  if (list.length < 6) list = [...inCont(settings.cont)].sort((a, b) => b.pop - a.pop).slice(0, 8);
  return list;
}
const onMapReady = c => map.ready && map.byId.has(c.id);
const landNeighbors = c => [...(map.neighbors.get(c.id) || [])].map(id => BY_ID.get(id)).filter(Boolean);
const others = (answer, list, n = 3, key = 'name') => {
  const same = shuffle(COUNTRIES.filter(c => c.cont === answer.cont && c.id !== answer.id));
  const all = [...shuffle(list.filter(c => c.id !== answer.id && c.cont === answer.cont)), ...same, ...shuffle(COUNTRIES)];
  const seen = new Set([answer[key]]), out = [];
  for (const c of all) if (c.id !== answer.id && c.id !== TWINS[answer.id] && !seen.has(c[key])) { seen.add(c[key]); out.push(c); if (out.length === n) break; }
  return out;
};
const TWINS = { '148':'642', '642':'148', '360':'492', '492':'360' }; // أعلام شبه متطابقة
const textOptions = (answer, wrong, key = 'name') => shuffle([answer, ...wrong]).map(c => ({ label: c[key], ok: c === answer, c }));

const MAKERS = {
  locate: c => onMapReady(c) && { map:'locate', c, title:`أين تقع ${c.name}؟` },
  identify: (c, l) => onMapReady(c) && { map:'identify', c, title:'ما اسم الدولة المظللة بالذهبي؟', options: textOptions(c, others(c, l)) },
  flag: (c, l) => ({ c, title:'لأي دولة هذا العلم؟', flag:true, options: textOptions(c, others(c, l)) }),
  pickflag: (c, l) => ({ c, title:`أي علم هو علم ${c.name}؟`, flags:true, options: textOptions(c, others(c, l)) }),
  capital: (c, l) => ({ c, title:`ما عاصمة ${c.name}؟`, options: textOptions(c, others(c, l, 3, 'cap'), 'cap') }),
  shape: (c, l) => onMapReady(c) && c.area > 12 && { c, title:'ما الدولة التي لها هذا الشكل؟', shape:true, options: textOptions(c, others(c, l)) },
  neighbor: c => {
    if (!map.ready) return null;
    const near = landNeighbors(c); if (!near.length) return null;
    const answer = shuffle(near)[0], ids = new Set([c.id, ...near.map(n => n.id)]);
    const wrong = shuffle(COUNTRIES.filter(x => x.cont === c.cont && !ids.has(x.id))).slice(0, 3);
    return wrong.length === 3 && { c, title:`أي هذه الدول تجاور ${c.name}؟`, options: textOptions(answer, wrong) };
  },
  compare: (c, l) => {
    const key = Math.random() < .5 ? 'pop' : 'area';
    const rival = shuffle(l.filter(x => x.id !== c.id && Math.max(x[key], c[key]) / Math.min(x[key], c[key]) > 1.3))[0];
    if (!rival) return null;
    const win = c[key] > rival[key] ? c : rival;
    return { c: win, title: key === 'pop' ? 'أيهما أكثر سكاناً؟' : 'أيهما أكبر مساحةً؟',
      options: shuffle([c, rival]).map(x => ({ label:x.name, ok:x === win, c:x })),
      explain: [c, rival].map(x => `${x.name}: ${key === 'pop' ? popText(x) : areaText(x)}`).join(' • ') };
  }
};

let game = null;
function startQuiz(mode, about) {
  if (['locate','identify','shape','neighbor'].includes(mode) && !map.ready) return toast('انتظر تحميل الخريطة أولاً');
  let list = about ? [about] : pool();
  if (mode === 'review') {
    list = inCont(settings.cont).filter(c => state.mastery[c.id] !== undefined && !isMastered(c.id));
    if (!list.length) return toast('لا توجد أخطاء للمراجعة، العب جولة أولاً');
  }
  closeSheet();
  draw.on = false; $('#drawBar').classList.add('hidden'); $('#drawBtn').classList.remove('on');
  game = {
    mode, list, about, i:0, score:0, combo:0, right:0, lives: mode === 'blitz' || about ? Infinity : 3,
    total: about ? 4 : mode === 'blitz' ? Infinity : Math.min(10, mode === 'review' ? list.length : 10),
    queue: [], wrong: [], timer:null, wait:null, time:60, locked:false
  };
  if (mode === 'blitz') game.timer = setInterval(() => {
    game.time--; const t = $('#clock'); if (t) t.textContent = `⏱️ ${game.time}`;
    if (game.time <= 0) finish();
  }, 1000);
  nextQuestion();
}
function makeQuestion() {
  const types = game.mode === 'blitz' ? ['flag','capital','identify','flag']
    : game.about ? ['pickflag','capital','locate','neighbor']
    : game.mode === 'mix' || game.mode === 'review' ? shuffle(['locate','identify','flag','pickflag','capital','shape','neighbor','compare'])
    : [game.mode];
  for (let tries = 0; tries < 300; tries++) {
    if (!game.queue.length) game.queue = shuffle(game.list);
    const c = game.queue.pop();
    const type = game.about ? types[(game.i + tries) % types.length] : types[(tries + (game.mode === 'blitz' ? game.i : 0)) % types.length];
    const q = MAKERS[type](c, game.about ? COUNTRIES : game.list);
    if (q) return q;
  }
  return null;
}
function leaveGame() {
  if (game) { clearInterval(game.timer); clearTimeout(game.wait); game = null; }
  map.onPick = null;
  $('main').classList.remove('playing');
  $('#game').classList.add('hidden'); $('#game').classList.remove('onmap');
  if (map.ready) { clearMarks(); render(); }
}
function nextQuestion() {
  if (!game) return;
  if (game.i >= game.total || game.lives <= 0) return finish();
  const q = makeQuestion();
  if (!q) { toast('لا توجد أسئلة كافية لهذا الاختيار'); return leaveGame(); }
  game.q = q; game.locked = false; game.tries = 3;

  const box = $('#game'); box.replaceChildren(); box.className = q.map ? 'onmap' : '';
  map.onPick = q.map ? () => {} : null;
  $('main').classList.toggle('playing', !!q.map);
  if (q.map) {
    go('map', true);
    clearMarks(); map.cont = settings.cont; $('#contSelect').value = settings.cont; render();
    if (q.map === 'identify') { mark(q.c.id, 'hi'); focusOn(map.byId.get(q.c.id).main, map.byId.get(q.c.id).center, 7); }
    else focusCont(settings.cont);
  }

  const hud = el('div', { class:'hud' },
    el('button', { onclick: () => { leaveGame(); go('play'); }, 'aria-label':'خروج' }, '✕'),
    game.mode === 'blitz' ? el('span', { class:'chip', id:'clock' }, `⏱️ ${game.time}`)
      : el('div', { class:'bar' }, el('div', { style:`width:${game.i / game.total * 100}%` })),
    el('span', { class:'chip' }, `${game.score} نقطة`),
    Number.isFinite(game.lives) ? el('span', { class:'lifes' }, '❤️'.repeat(game.lives)) : null);

  const qbox = el('div', { class:'qbox' }, hud);
  if (q.flag) qbox.append(el('img', { class:'qflag', src: flagURL(q.c), alt:'علم', crossorigin:'anonymous' }));
  if (q.shape) qbox.append(shapeSVG(map.byId.get(q.c.id)));
  qbox.append(el('h3', {}, q.title));
  if (q.options) {
    const grid = el('div', { class:'choices' });
    q.options.forEach(o => {
      const b = el('button', { onclick: () => answer(o.ok, b, o) });
      if (q.flags) b.append(el('img', { src: flagURL(o.c), alt:'علم', crossorigin:'anonymous' }));
      else b.textContent = o.label;
      o.button = b; grid.append(b);
    });
    qbox.append(grid);
  }
  qbox.append(el('div', { class:'feedback', id:'feedback', 'aria-live':'polite' }));
  const helps = el('div', { class:'row', style:'justify-content:center' });
  if (q.options && q.options.length > 2) helps.append(el('button', { onclick: e => {
    shuffle(q.options.filter(o => !o.ok)).slice(0, 2).forEach(o => o.button.style.visibility = 'hidden');
    game.helped = true; e.currentTarget.remove();
  } }, '✂️ حذف إجابتين'));
  if (q.map === 'locate') {
    helps.append(el('button', { onclick: e => {
      game.helped = true; e.currentTarget.remove();
      const f = map.byId.get(q.c.id); focusCont(q.c.cont);
      $('#feedback').textContent = `💡 في ${CONTS[q.c.cont]}، عاصمتها ${q.c.cap}`;
    } }, '💡 تلميح'));
    map.onPick = f => pickOnMap(f);
  }
  qbox.append(helps);
  box.append(qbox);
  game.helped = false;
}
function shapeSVG(f) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 240 200'); s.setAttribute('class', 'shape');
  const p = document.createElementNS(ns, 'path');
  const proj = d3.geoMercator().rotate([-f.center[0], 0]).fitExtent([[8, 8], [232, 192]], f.main);
  p.setAttribute('d', d3.geoPath(proj)(f.main)); s.append(p); return s;
}
function pickOnMap(f) {
  if (!game || game.locked) return;
  const c = game.q.c;
  if (f.key === c.id) { mark(f.key, 'ok'); return answer(true); }
  mark(f.key, 'no'); beep(false); game.tries--;
  const name = BY_ID.get(f.key)?.name || OTHER_NAMES[f.key] || f.properties.name;
  if (game.tries > 0 && game.mode !== 'blitz') {
    $('#feedback').textContent = `❌ هذه ${name} — بقيت ${game.tries} محاولات`;
    setTimeout(() => { if (game && game.q.c === c && !game.locked) mark(f.key, ''); }, 700);
  } else answer(false);
}
function answer(ok, button, option) {
  if (!game || game.locked) return;
  game.locked = true;
  const q = game.q, c = q.c;
  game.i++; state.total++; touchDay();
  const fb = $('#feedback');
  if (ok) {
    game.combo++; game.right++; state.correct++;
    const clean = !game.helped && (!q.map || q.map !== 'locate' || game.tries === 3);
    const points = (clean ? 10 : 5) + Math.min(10, (game.combo - 1) * 2);
    game.score += points; state.xp += points;
    state.bestStreak = Math.max(state.bestStreak, game.combo);
    if (clean) state.mastery[c.id] = Math.min(3, (state.mastery[c.id] || 0) + 1);
    fb.textContent = `✅ صحيح! +${points}${game.combo > 2 ? ` 🔥×${game.combo}` : ''}`;
  } else {
    game.combo = 0; game.lives--; game.wrong.push(c);
    state.mastery[c.id] = 0;
    fb.textContent = `❌ الإجابة: ${q.options ? q.options.find(o => o.ok).label : c.name}`;
    if (q.map === 'locate') { mark(c.id, 'hi'); focusOn(map.byId.get(c.id).main, map.byId.get(c.id).center, 8); }
  }
  if (q.explain) fb.append(el('div', { class:'sub' }, q.explain));
  else if (!ok && !q.map) fb.append(el('div', { class:'sub' }, c.note));
  if (button) {
    button.classList.add(ok ? 'ok' : 'no');
    q.options.find(o => o.ok).button.classList.add('ok');
    q.options.find(o => o.ok).button.style.visibility = '';
  }
  if (!q.map || q.map !== 'locate' || ok) beep(ok);
  save(); refreshHeader();
  game.wait = setTimeout(nextQuestion, game.mode === 'blitz' ? 700 : ok ? 1100 : 2600);
}
function finish() {
  if (!game) return;
  clearInterval(game.timer); clearTimeout(game.wait);
  const { mode, score, right, i, wrong, about } = game;
  map.onPick = null; $('main').classList.remove('playing'); if (map.ready) { clearMarks(); render(); }
  state.games++;
  const record = !about && score > (state.best[mode] || 0);
  if (record) state.best[mode] = score;
  save(); refreshHeader();
  if (record || (i && right === i)) confetti();
  const box = $('#game'); box.className = ''; box.replaceChildren(
    el('div', { class:'qbox result' },
      el('h2', { class:'title' }, record ? '🏆 رقم قياسي جديد!' : 'انتهت الجولة'),
      el('div', { class:'big' }, String(score)),
      el('p', { class:'sub' }, `${right} إجابة صحيحة من ${i}`),
      el('div', { class:'row', style:'justify-content:center' },
        el('button', { class:'primary', onclick: () => { leaveGame(); startQuiz(mode, about); } }, '🔄 إعادة'),
        el('button', { onclick: () => { leaveGame(); go('play'); } }, 'قائمة الألعاب')),
      wrong.length ? el('p', { class:'sub', style:'margin-top:18px' }, 'راجع هذه الدول (المس لعرضها):') : null,
      el('div', { class:'grid' }, ...[...new Set(wrong)].map(c => el('button', { class:'countrycard', onclick: () => { leaveGame(); showOnMap(c.id); } },
        lazyFlag(c), el('div', {}, el('b', {}, c.name), el('span', {}, c.cap)))))));
  game = null;
}

/* ========== التقدّم ========== */
function renderProgress() {
  const view = $('#view-progress'); view.replaceChildren();
  const m = masteredCount();
  const stat = (v, k) => el('div', { class:'stat' }, el('b', {}, String(v)), el('span', {}, k));
  const badges = [
    ['🌱','البداية','أول إجابة صحيحة', state.correct >= 1],
    ['🔥','سلسلة نارية','10 إجابات متتالية', state.bestStreak >= 10],
    ['📅','المواظب','7 أيام متتالية', state.days >= 7],
    ['🧭','المستكشف','إتقان 25 دولة', m >= 25],
    ['🌍','ابن أفريقيا','إتقان كل أفريقيا', inCont('F').every(c => isMastered(c.id))],
    ['🕌','المشرق والمغرب','الجزائر ومصر والمغرب وتونس والعراق', ['012','818','504','788','368'].every(isMastered)],
    ['⚡','البرق','150 نقطة في السباق', (state.best.blitz || 0) >= 150],
    ['👑','سيّد الأطلس','إتقان كل الدول', m === COUNTRIES.length]
  ];
  view.append(el('div', { class:'wrap' },
    el('h2', { class:'title' }, 'تقدّمي'),
    el('div', { class:'stats' },
      stat(`${m}/${COUNTRIES.length}`, 'دولة متقنة'), stat(state.total ? Math.round(state.correct / state.total * 100) + '%' : '—', 'دقة الإجابات'),
      stat(state.games, 'جولة'), stat(state.xp, 'نقطة خبرة'), stat(state.bestStreak, 'أطول سلسلة'), stat(state.days, 'أيام متتالية')),
    el('p', { class:'sub' }, 'تصبح الدولة «متقنة» بعد 3 إجابات صحيحة دون مساعدة، ويعيدها الخطأ إلى الصفر.'),
    ...Object.entries(CONTS).map(([k, name]) => {
      const all = inCont(k), done = all.filter(c => isMastered(c.id)).length;
      return el('div', { class:'prog' }, el('div', {}, el('span', {}, name), el('span', {}, `${done}/${all.length}`)),
        el('div', { class:'bar' }, el('div', { style:`width:${done / all.length * 100}%` })));
    }),
    el('h2', { class:'title' }, 'الأوسمة'),
    el('div', { class:'grid' }, ...badges.map(([i, n, d, got]) =>
      el('div', { class:'badge' + (got ? '' : ' locked') }, el('i', {}, i), el('b', {}, n), el('span', {}, d)))),
    el('div', { class:'row', style:'margin:18px 0' }, el('button', { onclick: () => {
      if (!confirm('حذف كل التقدم والنقاط نهائياً؟')) return;
      try { localStorage.removeItem('atlas2'); localStorage.removeItem('atlas_mastered'); } catch { /* تجاهل */ }
      location.reload();
    } }, 'تصفير التقدم'))));
}

/* ========== التنقل والأحداث ========== */
function go(name, keepGame) {
  if (!keepGame && game) leaveGame();
  else if (!keepGame) { $('#game').classList.add('hidden'); map.onPick = null; }
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'view-' + name));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.view === (keepGame ? 'play' : name)));
  ({ learn: renderLearn, play: renderPlay, progress: renderProgress })[name]?.();
}
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => {
  leaveGame(); go(b.dataset.view);
}));
$('#themeBtn').onclick = () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; save(); refreshHeader(); };
$('#soundBtn').onclick = () => { state.sound = !state.sound; save(); refreshHeader(); };
$('#zoomIn').onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1.6);
$('#zoomOut').onclick = () => svg.transition().duration(250).call(zoom.scaleBy, .62);
$('#resetView').onclick = () => { closeSheet(); resetView(); };
$('#globeBtn').onclick = e => { map.globe = !map.globe; e.currentTarget.classList.toggle('on', map.globe); resetView(); };
$('#flagsBtn').onclick = e => {
  map.allFlags = !map.allFlags; e.currentTarget.classList.toggle('on', map.allFlags);
  if (map.ready) renderFlags();
};
$('#drawBtn').onclick = e => {
  draw.on = !draw.on; e.currentTarget.classList.toggle('on', draw.on);
  $('#drawBar').classList.toggle('hidden', !draw.on);
  if (draw.on) { closeSheet(); draw.tool = 'pen'; buildDrawBar(); toast('ارسم بإصبعك، واختر ✋ لتحريك الخريطة'); }
};
$('#retryBtn').onclick = initMap;
const top_ = contSelect('all', v => { map.cont = v; closeSheet(); if (map.ready) { render(); focusCont(v); } });
top_.id = 'contSelect'; $('#contSelect').replaceWith(top_);
$('#countryList').append(...COUNTRIES.map(c => el('option', { value: c.name })));
$('#mapSearch').addEventListener('change', e => {
  const q = norm(e.target.value); if (!q) return;
  const c = COUNTRIES.find(x => norm(x.name) === q) || COUNTRIES.find(x => norm(x.name).includes(q) || norm(x.cap) === q);
  if (c) { e.target.value = ''; e.target.blur(); showOnMap(c.id); } else toast('لم أجد هذه الدولة');
});
let resizeTimer, lastSize = '';
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const b = svg.node().getBoundingClientRect(), size = `${Math.round(b.width)}x${Math.round(b.height / 150)}`;
    if (b.width && size !== lastSize) { lastSize = size; if (map.ready) resetView(); }
  }, 150);
}).observe(svg.node());

refreshHeader();
initMap();
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.warn));
