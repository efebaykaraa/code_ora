'use strict';

const { DOMParser } = require('@xmldom/xmldom');
const yauzl = require('yauzl');

const MiB = 1024 * 1024;
const limits = {
  archive: 96 * MiB,
  entries: 8192,
  xml: 2 * MiB,
  png: 24 * MiB,
  pngTotal: 96 * MiB,
  pixels: 24_000_000,
  decodedPixels: 80_000_000,
  side: 16_384,
  nodes: 1500,
  depth: 32,
};
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const modes = new Map([
  ['src-over', 'source-over'], ['src-atop', 'source-atop'],
  ['dst-in', 'destination-in'], ['dst-out', 'destination-out'],
  ['dst-atop', 'destination-atop'], ['plus', 'lighter'],
  ...[
    'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge',
    'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion',
    'color', 'luminosity', 'hue', 'saturation',
  ].map(mode => [mode, mode]),
].map(([key, value]) => [`svg:${key}`, value]));

function openZip(bytes) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true, strictFileNames: true }, (error, zip) => {
      if (error) reject(new Error('Dosya geçerli bir ZIP arşivi değil.', { cause: error }));
      else resolve(zip);
    });
  });
}

function indexZip(zip) {
  return new Promise((resolve, reject) => {
    const entries = new Map();
    zip.on('error', reject);
    zip.on('entry', entry => {
      if (entries.has(entry.fileName)) {
        reject(new Error('Arşivde aynı ada sahip birden fazla girdi var.'));
        return;
      }
      entries.set(entry.fileName, entry);
      zip.readEntry();
    });
    zip.once('end', () => resolve(entries));
    zip.readEntry();
  });
}

function readEntry(zip, entry, limit) {
  if (entry.uncompressedSize > limit) throw new Error('Arşiv girdisi boyut sınırını aşıyor.');
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) {
        reject(error);
        return;
      }
      const chunks = [];
      stream.on('data', chunk => chunks.push(chunk));
      stream.once('error', reject);
      stream.once('end', () => resolve(Buffer.concat(chunks, entry.uncompressedSize)));
    });
  });
}

function validDimensions(width, height) {
  return Number.isInteger(width) && Number.isInteger(height) &&
    width > 0 && height > 0 && width <= limits.side && height <= limits.side &&
    width * height <= limits.pixels;
}

function readPngSize(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(pngSignature) ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Geçerli bir PNG bulunamadı.');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!validDimensions(width, height)) throw new Error('PNG boyut sınırını aşıyor.');
  return { width, height };
}

function coordinate(value) {
  if (!/^[+-]?\d+$/.test(value)) return 0;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : 0;
}

function parseStack(bytes) {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE\b/i.test(xml)) throw new Error('stack.xml içinde DOCTYPE kullanılamaz.');
  const parser = new DOMParser({
    errorHandler: () => { throw new Error('stack.xml geçerli bir XML belgesi değil.'); },
  });
  const image = parser.parseFromString(xml, 'application/xml').documentElement;
  if (image?.nodeName !== 'image') throw new Error('stack.xml içinde image öğesi bulunamadı.');
  const width = Number(image.getAttribute('w'));
  const height = Number(image.getAttribute('h'));
  if (!validDimensions(width, height)) throw new Error('Tuval boyutu geçersiz veya sınırı aşıyor.');
  const stacks = Array.from(image.childNodes).filter(node => node.nodeName === 'stack');
  if (stacks.length !== 1) throw new Error('stack.xml içinde tek bir kök stack öğesi olmalı.');

  let nextId = 0;
  const warnings = new Set();
  const layers = [];

  function readChildren(parent, depth) {
    if (depth > limits.depth) throw new Error('Grup iç içe geçme sınırı aşıldı.');
    const nodes = [];
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child.nodeType !== 1) continue;
      const group = child.nodeName === 'stack';
      if (!group && child.nodeName !== 'layer') {
        warnings.add('Bazı katman öğeleri desteklenmiyor.');
        continue;
      }
      const id = nextId++;
      if (id >= limits.nodes) throw new Error('Katman ve grup sayısı sınırı aşıldı.');
      const get = name => child.getAttribute(name);
      const opacity = get('opacity').trim();
      const composite = get('composite-op') || 'svg:src-over';
      const node = {
        id,
        name: get('name') || (group ? 'Adsız grup' : 'Adsız katman'),
        visible: get('visibility') !== 'hidden',
        opacity: opacity && Number.isFinite(Number(opacity)) ? Math.max(0, Math.min(1, Number(opacity))) : 1,
        mode: modes.get(composite) || 'source-over',
        composite,
      };
      if (!modes.has(composite)) warnings.add('Bilinmeyen karışım kipleri Normal olarak gösteriliyor.');
      if (/^(true|1)$/.test(get('alpha-preserve'))) {
        warnings.add('Alfa koruma uzantısı katman önizlemesine uygulanmıyor.');
      }
      if (group) {
        node.isolated = get('isolation') !== 'auto';
        node.children = readChildren(child, depth + 1);
      } else {
        node.source = get('src');
        node.x = coordinate(get('x'));
        node.y = coordinate(get('y'));
        layers.push(node);
      }
      nodes.push(node);
    }
    return nodes;
  }

  return { width, height, nodes: readChildren(stacks[0], 0), layers, warnings };
}

async function readOpenRaster(bytes) {
  if (bytes.byteLength > limits.archive) throw new Error('Dosya 96 MiB arşiv sınırını aşıyor.');
  const zip = await openZip(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  try {
    if (zip.entryCount > limits.entries) throw new Error('Arşivde çok fazla girdi var.');
    const entries = await indexZip(zip);
    const mimetype = entries.get('mimetype');
    if (mimetype && (await readEntry(zip, mimetype, 64)).toString() !== 'image/openraster') {
      throw new Error('Arşiv OpenRaster türünde değil.');
    }
    const stack = entries.get('stack.xml');
    if (!stack) throw new Error('Arşivde stack.xml bulunamadı.');

    const { width, height, nodes, layers, warnings } = parseStack(await readEntry(zip, stack, limits.xml));
    const assets = [];
    const byPath = new Map();
    let totalBytes = 0;
    let totalPixels = 0;

    async function loadAsset(path) {
      if (byPath.has(path)) return byPath.get(path);
      const entry = entries.get(path);
      if (!entry || entry.uncompressedSize + totalBytes > limits.pngTotal) {
        byPath.set(path, null);
        return null;
      }
      try {
        const png = await readEntry(zip, entry, limits.png);
        const size = readPngSize(png);
        const pixels = size.width * size.height;
        if (totalPixels + pixels > limits.decodedPixels) throw new Error('Toplam piksel sınırı aşıldı.');
        const id = assets.length;
        assets.push({ id, ...size, data: png.toString('base64') });
        totalBytes += png.length;
        totalPixels += pixels;
        byPath.set(path, id);
        return id;
      } catch {
        byPath.set(path, null);
        return null;
      }
    }

    const merged = await loadAsset('mergedimage.png');
    for (const layer of layers) {
      layer.asset = await loadAsset(layer.source);
      delete layer.source;
      if (layer.asset === null) warnings.add('Bazı katmanlar eksik, desteklenmeyen biçimde veya boyut sınırının üzerinde.');
    }

    return {
      assets,
      model: { width, height, nodes, merged, layerCount: layers.length, warnings: [...warnings] },
    };
  } finally {
    zip.close();
  }
}

module.exports = { limits, readOpenRaster };
