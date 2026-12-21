'use strict';

function createCompositor(canvas) {
  const target = canvas.getContext('2d');
  const tileSize = 1024;
  const scratch = [];

  function tileContext(depth, width, height) {
    const context = scratch[depth] ??= document.createElement('canvas').getContext('2d');
    if (context.canvas.width !== width) context.canvas.width = width;
    if (context.canvas.height !== height) context.canvas.height = height;
    context.clearRect(0, 0, width, height);
    return context;
  }

  function drawStack(context, nodes, tile, images, allowed, visible, depth, painted, opacity) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (!allowed(node) || !visible(node)) continue;
      const alpha = node.opacity * opacity;
      if (node.children && !node.isolated) {
        painted = drawStack(context, node.children, tile, images, allowed, visible, depth, painted, alpha);
        continue;
      }

      let image;
      let x = 0;
      let y = 0;
      if (node.children) {
        const group = tileContext(depth + 1, tile.width, tile.height);
        if (!drawStack(group, node.children, tile, images, allowed, visible, depth + 1, false, 1)) continue;
        image = group.canvas;
      } else {
        image = images.get(node.asset);
        if (!image) continue;
        x = node.x - tile.x;
        y = node.y - tile.y;
      }

      const mode = painted ? node.mode : 'source-over';
      // These Porter–Duff operators also modify the backdrop outside the source rectangle.
      const clearsOutside = mode === 'destination-in' || mode === 'destination-atop';
      const outside = x >= tile.width || y >= tile.height ||
        x + image.width <= 0 || y + image.height <= 0;
      if (clearsOutside && outside) {
        context.clearRect(0, 0, tile.width, tile.height);
      } else if (!outside) {
        context.globalAlpha = alpha;
        context.globalCompositeOperation = mode;
        context.drawImage(image, x, y);
      }
      painted = true;
    }
    return painted;
  }

  return function render(model, images, allowed, visible, merged) {
    target.clearRect(0, 0, canvas.width, canvas.height);
    if (merged) {
      const image = images.get(model.merged);
      if (image) target.drawImage(image, 0, 0);
      return;
    }

    for (let y = 0; y < canvas.height; y += tileSize) {
      for (let x = 0; x < canvas.width; x += tileSize) {
        const width = Math.min(tileSize, canvas.width - x);
        const height = Math.min(tileSize, canvas.height - y);
        const tile = tileContext(0, width, height);
        drawStack(tile, model.nodes, { x, y, width, height }, images, allowed, visible, 0, false, 1);
        target.drawImage(tile.canvas, x, y);
      }
    }
  };
}
