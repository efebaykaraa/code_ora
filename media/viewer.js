'use strict';

const vscode = acquireVsCodeApi();
const byId = id => document.getElementById(id);
const viewport = byId('viewport');
const surface = byId('surface');
const canvas = byId('image');
const renderComposite = createCompositor(canvas);
const images = new Map();
const rows = new Map();
const parents = new Map();
const previous = vscode.getState() || {};
const visibility = new Map();
const collapsed = new Set();
const number = new Intl.NumberFormat('tr-TR');
const layerList = byId('layers');
let model;
let pending;
let restoring = true;
let fit = true;
let checker = true;
let panel = true;
let merged = false;
let defaultMerged = false;
let solo = null;
let zoom = 1;
let renderFrame;
let focusPoint;

function saveState() {
  vscode.setState({ fit, checker, panel, merged, solo, zoom, visibility: [...visibility], collapsed: [...collapsed] });
}

function setNotice(title, detail) {
  byId('notice-title').textContent = title;
  byId('notice-detail').textContent = detail || '';
  byId('notice-detail').hidden = !detail;
}

function visibilityOf(node) {
  return visibility.get(node.id) ?? node.visible;
}

function updateView() {
  const forced = new Set();
  for (let id = solo; id != null; id = parents.get(id)) forced.add(id);

  function visit(nodes, parentVisible, inSolo) {
    for (const node of nodes) {
      const row = rows.get(node.id);
      const included = inSolo || forced.has(node.id);
      const visible = visibilityOf(node);
      const effective = parentVisible && included && (visible || forced.has(node.id));
      row.line.classList.toggle('muted', !effective || merged);
      row.line.classList.toggle('solo', node.id === solo && !merged);
      row.eye.setAttribute('aria-pressed', String(visible));
      row.eye.disabled = merged;
      row.solo.setAttribute('aria-pressed', String(node.id === solo && !merged));
      if (row.branch) {
        row.branch.hidden = collapsed.has(node.id);
        row.disclosure.setAttribute('aria-expanded', String(!row.branch.hidden));
      }
      if (node.children) visit(node.children, effective, inSolo || node.id === solo);
    }
  }

  visit(model.nodes, true, solo === null);
  byId('reset').disabled = visibility.size === 0 && solo === null && merged === defaultMerged;
  byId('clear-solo').hidden = solo === null || merged;
  byId('merged').setAttribute('aria-pressed', String(merged));

  function allowed(node) {
    if (solo === null || forced.has(node.id)) return true;
    for (let parent = parents.get(node.id); parent != null; parent = parents.get(parent)) {
      if (parent === solo) return true;
    }
    return false;
  }

  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(() => renderComposite(
    model, images, allowed, node => forced.has(node.id) || visibilityOf(node), merged,
  ));
  saveState();
}

function button(className, label, glyph, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.title = label;
  element.setAttribute('aria-label', label);
  element.textContent = glyph;
  element.addEventListener('click', action);
  return element;
}

function makeThumbnail(image) {
  const thumb = document.createElement('canvas');
  const size = 64;
  thumb.width = size;
  thumb.height = size;
  thumb.setAttribute('aria-hidden', 'true');
  const scale = Math.min(size / image.width, size / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  thumb.getContext('2d').drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  return thumb;
}

function buildLayers(nodes, list, parent = null) {
  for (const node of nodes) {
    parents.set(node.id, parent);
    const item = document.createElement('li');
    const line = document.createElement('div');
    line.className = 'layer';
    const group = Boolean(node.children);
    const image = images.get(node.asset);
    const row = { line };
    rows.set(node.id, row);

    if (group) {
      row.disclosure = button('disclosure', `${node.name} grubunu aç veya kapat`, '›', () => {
        if (collapsed.has(node.id)) collapsed.delete(node.id);
        else collapsed.add(node.id);
        row.branch.hidden = collapsed.has(node.id);
        row.disclosure.setAttribute('aria-expanded', String(!row.branch.hidden));
        saveState();
      });
      row.disclosure.setAttribute('aria-controls', `group-${node.id}`);
      line.append(row.disclosure);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'disclosure';
      line.append(spacer);
    }

    const thumb = document.createElement('span');
    thumb.className = group ? 'thumb group-thumb' : 'thumb checker';
    if (image) thumb.append(makeThumbnail(image));
    else if (!group) {
      thumb.textContent = '!';
      thumb.classList.add('missing');
    }
    thumb.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'layer-label';
    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = node.name;
    name.title = node.name;
    const meta = document.createElement('span');
    meta.className = 'layer-meta';
    const opacity = number.format(Math.round(node.opacity * 100)) + '%';
    const mode = node.composite === 'svg:src-over' ? 'Normal' : node.composite;
    meta.textContent = group
      ? `${node.isolated ? mode : 'Geçişli'} · ${opacity}`
      : image ? `${mode} · ${opacity}` : 'Görüntü yok';
    meta.title = image
      ? `${meta.textContent} · ${image.width} × ${image.height} px · x ${node.x}, y ${node.y}`
      : meta.textContent;
    label.append(name, meta);

    row.eye = button('eye', `${node.name} görünürlüğü`, '', () => {
      const next = !visibilityOf(node);
      if (next === node.visible) visibility.delete(node.id);
      else visibility.set(node.id, next);
      if (next === false && solo === node.id) solo = null;
      updateView();
    });
    row.solo = button('solo-button', `Yalnızca ${node.name} öğesini göster`, '◉', () => {
      solo = solo === node.id && !merged ? null : node.id;
      merged = false;
      updateView();
    });
    row.solo.disabled = !group && !image;
    line.append(thumb, label, row.eye, row.solo);
    item.append(line);
    list.append(item);

    if (group) {
      row.branch = document.createElement('ul');
      row.branch.className = 'branch';
      row.branch.id = `group-${node.id}`;
      item.append(row.branch);
      buildLayers(node.children, row.branch, node.id);
    }
  }
}

function layout() {
  if (!model || restoring) return;
  if (fit) {
    const availableWidth = Math.max(1, viewport.clientWidth - 48);
    const availableHeight = Math.max(1, viewport.clientHeight - 48);
    zoom = Math.min(availableWidth / model.width, availableHeight / model.height, 1);
  }
  const old = surface.getBoundingClientRect();
  const frame = viewport.getBoundingClientRect();
  const anchor = focusPoint || { x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 };
  const relativeX = old.width ? (anchor.x - old.left) / old.width : 0.5;
  const relativeY = old.height ? (anchor.y - old.top) / old.height : 0.5;
  surface.style.width = `${Math.max(1, Math.round(model.width * zoom))}px`;
  surface.style.height = `${Math.max(1, Math.round(model.height * zoom))}px`;
  const next = surface.getBoundingClientRect();
  if (!fit) {
    viewport.scrollLeft += next.left + next.width * relativeX - anchor.x;
    viewport.scrollTop += next.top + next.height * relativeY - anchor.y;
  } else {
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
  }
  byId('actual').textContent = `${number.format(Number((zoom * 100).toPrecision(3)))}%`;
  byId('fit').setAttribute('aria-pressed', String(fit));
  byId('zoom-out').disabled = zoom <= 0.01;
  byId('zoom-in').disabled = zoom >= 16;
  focusPoint = undefined;
}

function setZoom(scale, point) {
  fit = false;
  zoom = Math.min(16, Math.max(0.01, scale));
  focusPoint = point;
  layout();
  saveState();
}

function showPanel() {
  byId('sidebar').hidden = !panel;
  byId('panel-toggle').setAttribute('aria-expanded', String(panel));
}

function showBackground() {
  surface.classList.toggle('checker', checker);
  byId('background').setAttribute('aria-pressed', String(checker));
}

function ready() {
  const list = document.createElement('ul');
  list.className = 'layer-list';
  buildLayers(model.nodes, list);
  if (model.nodes.length) layerList.append(list);
  else layerList.textContent = 'Katman bulunamadı.';

  fit = previous.fit ?? true;
  zoom = previous.zoom > 0 && previous.zoom <= 16 ? previous.zoom : 1;
  panel = previous.panel ?? true;
  checker = previous.checker ?? true;
  solo = rows.has(previous.solo) ? previous.solo : null;
  for (const [id, value] of previous.visibility || []) {
    if (rows.has(id)) visibility.set(id, value);
  }
  for (const id of previous.collapsed || []) {
    if (rows.get(id)?.branch) collapsed.add(id);
  }

  const hasMerged = images.has(model.merged);
  const hasLayers = [...rows.values()].some(row => !row.branch && !row.solo.disabled);
  defaultMerged = hasMerged && !hasLayers;
  merged = hasMerged && (previous.merged ?? defaultMerged);
  const warnings = [...model.warnings];
  if (pending.failed) warnings.push('Bazı PNG görüntüleri çözülemedi.');
  if (!hasLayers && !hasMerged) warnings.push('Görüntülenebilir PNG bulunamadı.');
  byId('warning').textContent = warnings.join(' ');
  byId('warning').hidden = !warnings.length;
  byId('merged').hidden = !hasMerged;
  byId('filename').textContent = model.name;
  byId('filename').title = model.name;
  byId('dimensions').textContent = `${number.format(model.width)} × ${number.format(model.height)} px`;
  byId('layer-count').textContent = number.format(model.layerCount);
  canvas.width = model.width;
  canvas.height = model.height;
  byId('notice').hidden = true;
  document.querySelector('.toolbar').hidden = false;
  document.querySelector('.layout').hidden = false;
  showBackground();
  showPanel();
  restoring = false;
  layout();
  updateView();
}

window.addEventListener('message', async ({ data }) => {
  if (data.type === 'error') setNotice('OpenRaster açılamadı', data.message);
  if (data.type === 'model') {
    model = data.model;
    pending = { remaining: data.assets, failed: 0 };
    if (!pending.remaining) ready();
  }
  if (data.type === 'asset') {
    const { id, data: base64 } = data.asset;
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    try {
      await image.decode();
      images.set(id, image);
    } catch {
      pending.failed++;
    }
    if (--pending.remaining === 0) ready();
  }
});

byId('zoom-out').addEventListener('click', () => setZoom(zoom / 1.25));
byId('zoom-in').addEventListener('click', () => setZoom(zoom * 1.25));
byId('actual').addEventListener('click', () => setZoom(1));
byId('fit').addEventListener('click', () => {
  fit = true;
  layout();
  saveState();
});
byId('background').addEventListener('click', () => {
  checker = !checker;
  showBackground();
  saveState();
});
byId('panel-toggle').addEventListener('click', () => {
  panel = !panel;
  showPanel();
  saveState();
});
byId('reset').addEventListener('click', () => {
  visibility.clear();
  solo = null;
  merged = defaultMerged;
  updateView();
});
byId('clear-solo').addEventListener('click', () => {
  solo = null;
  updateView();
});
byId('merged').addEventListener('click', () => {
  merged = !merged;
  updateView();
});
viewport.addEventListener('wheel', event => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  if (event.deltaY) setZoom(zoom * (event.deltaY < 0 ? 1.25 : 0.8), { x: event.clientX, y: event.clientY });
}, { passive: false });
new ResizeObserver(layout).observe(viewport);

vscode.postMessage({ type: 'ready' });
