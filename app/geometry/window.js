export function clamp(value, low, high) {
  return Math.max(low, Math.min(value, Math.max(low, high)));
}

export function snapshotAnchor(catalog, heights, scrollTop) {
  const pixel = clamp(scrollTop, 0, heights.total - 0.01);
  const index = heights.locate(pixel);
  const entry = catalog.at(index);
  if (!entry) return null;
  return {
    ...catalog.identity,
    key: entry.key,
    offset: pixel - heights.top(index),
  };
}

export function resolveAnchor(catalog, heights, anchor, viewport) {
  if (!anchor || anchor.manual !== catalog.manual.id) {
    return { ok: false, reason: 'different manual' };
  }
  if (anchor.edition !== catalog.manual.edition) {
    return { ok: false, reason: 'different edition' };
  }
  const entry = catalog.find(anchor.key);
  if (!entry || !Number.isFinite(anchor.offset)) {
    return { ok: false, reason: 'missing reading position' };
  }
  const offset = clamp(anchor.offset, 0, heights.heights[entry.index] - .01);
  const requested = heights.top(entry.index) + offset;
  const top = clamp(requested, 0, heights.total - viewport);
  return {
    ok: true,
    key: entry.key,
    index: entry.index,
    top,
    offset,
    limited: Math.abs(top - requested) > 1,
    measured: Boolean(heights.known[entry.index]),
  };
}

export function planWindow(heights, rawTop, rawViewport, margin) {
  const viewport = Math.max(1, rawViewport);
  const total = heights.total;
  const top = clamp(rawTop, 0, total - viewport);
  const bottom = Math.min(total, top + viewport);
  const pad = Math.max(0, margin);
  const first = heights.locate(Math.max(0, top - pad));
  const last = heights.locate(Math.min(total, bottom + pad) - .001);
  return {
    first,
    last,
    firstVisible: heights.locate(top),
    lastVisible: heights.locate(bottom - .001),
    top,
    bottom,
    before: heights.top(first),
    after: Math.max(0, total - heights.top(last + 1)),
    total,
  };
}

export function overlapAt(heights, index, scrollTop, viewport) {
  const start = heights.top(index);
  const end = start + heights.heights[index];
  return Math.max(0, Math.min(end, scrollTop + viewport) - Math.max(start, scrollTop));
}

export function pageTarget(heights, current, viewport, direction) {
  const overlap = Math.min(84, Math.round(viewport / 5));
  const step = Math.max(1, viewport - overlap);
  return clamp(current + Math.sign(direction) * step, 0, heights.total - viewport);
}

// A parked viewport sits within one pixel of the document end. Height growth
// never reaches this path on its own: the caller only asks after a real
// position or viewport change, so a growth event cannot re-engage the follow.
export function atScrollBottom(scrollTop, total, viewport) {
  const extent = Math.max(0, total - Math.max(1, viewport));
  if (extent <= 0) return true;
  return scrollTop >= extent - 1;
}

// While the reader follows the document end, keep the final line pinned to the
// bottom of the viewport instead of restoring an in-block anchor offset.
export function bottomFollowTarget(total, viewport) {
  return clamp(total - Math.max(1, viewport), 0, Infinity);
}
