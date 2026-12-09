import { HeightIndex } from '../geometry/heights.js';
import { planWindow, snapshotAnchor, resolveAnchor, overlapAt, pageTarget } from '../geometry/window.js';
import { createBlock, inspectReading } from './block-view.js';
import { BoxObserver } from './measurement.js';

export class ReadingSurface {
  constructor(catalog, viewport, canvas, layer, onFrame) {
    this.catalog = catalog;
    this.viewport = viewport;
    this.canvas = canvas;
    this.layer = layer;
    this.onFrame = onFrame;
    this.expanded = new Set();
    this.nodes = new Map();
    this.heights = new HeightIndex(catalog, viewport.clientWidth, this.expanded);
    this.margin = 500;
    this.ticket = null;
    this.disposed = false;
    this.reasons = new Set();
    this.counters = { commits: 0, mounted: 0, evicted: 0, corrections: 0, changed: 0 };
    this.observer = new BoxObserver(() => this.schedule('measure'));
    this.viewportObserver = new ResizeObserver(() => this.schedule('viewport'));
    this.viewportObserver.observe(viewport);
    this.scroll = () => this.schedule('scroll');
    viewport.addEventListener('scroll', this.scroll, { passive: true });
    this.commit(performance.now());
  }

  get anchor() {
    return snapshotAnchor(this.catalog, this.heights, this.viewport.scrollTop);
  }

  setMargin(value) {
    if (!Number.isFinite(value) || value < 0 || value > 6000) return false;
    this.margin = value;
    this.schedule('margin');
    return true;
  }

  schedule(reason) {
    if (this.disposed) return;
    this.reasons.add(reason);
    if (this.ticket !== null) return;
    this.ticket = requestAnimationFrame(time => {
      this.ticket = null;
      this.commit(time);
    });
  }

  evict(key) {
    const node = this.nodes.get(key);
    this.observer.forget(node);
    node.remove();
    this.nodes.delete(key);
    this.counters.evicted++;
  }

  mount(entry) {
    const node = createBlock(entry, this.expanded.has(entry.key), (key, open) => {
      if (open) this.expanded.add(key);
      else this.expanded.delete(key);
      this.schedule('disclosure');
    });
    this.nodes.set(entry.key, node);
    this.observer.watch(node, entry.index, this.heights.epoch);
    this.counters.mounted++;
    return node;
  }

  reconcile(plan) {
    for (const key of this.nodes.keys()) {
      const index = this.catalog.find(key).index;
      if (index < plan.first || index > plan.last) this.evict(key);
    }
    let cursor = this.layer.firstElementChild;
    for (let index = plan.first; index <= plan.last; index++) {
      const entry = this.catalog.at(index);
      const node = this.nodes.get(entry.key) ?? this.mount(entry);
      if (node !== cursor) this.layer.insertBefore(node, cursor);
      cursor = node.nextElementSibling;
    }
    this.layer.style.transform = 'translateY(' + plan.before + 'px)';
  }

  updateExtent() {
    this.canvas.style.height = this.heights.total + 'px';
  }

  applyAnchor(anchor) {
    const result = resolveAnchor(this.catalog, this.heights, anchor, this.viewport.clientHeight);
    if (result.ok && Math.abs(result.top - this.viewport.scrollTop) > .75) {
      this.viewport.scrollTop = result.top;
      this.counters.corrections++;
    }
    return result;
  }

  commit(frameTime) {
    if (this.disposed) return;
    const start = performance.now();
    const reasons = Array.from(this.reasons);
    this.reasons.clear();
    const anchor = this.anchor;
    const width = this.viewport.clientWidth;
    let reset = false;
    if (width > 0 && width !== this.heights.width) {
      for (const key of this.nodes.keys()) this.evict(key);
      this.heights.reset(width, this.expanded);
      reset = true;
    }
    const changes = [];
    for (const sample of this.observer.take(this.heights.epoch)) {
      const change = this.heights.accept(sample.index, sample.height);
      if (change) changes.push(change);
    }
    this.counters.changed += changes.length;
    this.updateExtent();
    if ((reset || changes.length) && anchor) this.applyAnchor(anchor);
    this.plan = planWindow(this.heights, this.viewport.scrollTop, this.viewport.clientHeight, this.margin);
    this.reconcile(this.plan);
    this.counters.commits++;
    this.onFrame({
      time: start,
      frameTime,
      duration: performance.now() - start,
      reasons,
      changes: changes.length,
      resident: this.nodes.size,
      top: this.viewport.scrollTop,
    });
  }

  seek(anchor) {
    const result = resolveAnchor(this.catalog, this.heights, anchor, this.viewport.clientHeight);
    if (result.ok) {
      this.viewport.scrollTop = result.top;
      this.schedule('seek');
    }
    return result;
  }

  page(direction) {
    const top = pageTarget(this.heights, this.viewport.scrollTop, this.viewport.clientHeight, direction);
    this.viewport.scrollTop = top;
    this.schedule('page');
  }

  position(key) {
    const entry = this.catalog.find(key);
    if (!entry) return null;
    return {
      resident: this.nodes.has(key),
      measured: Boolean(this.heights.known[entry.index]),
      height: this.heights.heights[entry.index],
      top: this.heights.top(entry.index),
      overlap: overlapAt(this.heights, entry.index, this.viewport.scrollTop, this.viewport.clientHeight),
    };
  }

  inspect() {
    const start = performance.now();
    const entries = [...this.layer.children].map(node => inspectReading(node, this.viewport));
    return {
      anchor: this.anchor,
      width: this.viewport.clientWidth,
      viewport: this.viewport.clientHeight,
      scrollTop: this.viewport.scrollTop,
      totalHeight: this.heights.total,
      epoch: this.heights.epoch,
      known: this.heights.measured,
      blocks: this.catalog.size,
      resident: entries.length,
      visible: entries.filter(entry => entry.visible > 0).length,
      dom: entries.reduce((sum, entry) => sum + entry.nodes, 0),
      entries,
      range: { ...this.plan },
      observer: this.observer.stats(),
      counters: { ...this.counters },
      layoutReadMs: performance.now() - start,
    };
  }

  dispose() {
    this.disposed = true;
    this.viewportObserver.disconnect();
    this.viewport.removeEventListener('scroll', this.scroll);
    if (this.ticket !== null) cancelAnimationFrame(this.ticket);
    this.observer.close();
    this.nodes.clear();
    this.layer.replaceChildren();
    this.canvas.style.height = '0px';
  }
}
