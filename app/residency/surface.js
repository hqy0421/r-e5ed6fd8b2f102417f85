import { HeightIndex } from '../geometry/heights.js';
import { planWindow, snapshotAnchor, resolveAnchor, overlapAt, pageTarget,
  atScrollBottom, bottomFollowTarget } from '../geometry/window.js';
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
    // True while the viewport is parked at the document end and disclosure or
    // measurement changes should keep the final line in view. Only a real
    // position change re-evaluates it, so content growing taller can never
    // drag a reader who left the end back down to the bottom. The initial
    // state follows whatever the real scroll position is (the top, normally).
    this.followingBottom = false;
    this.ticket = null;
    // Target of the most recent programmatic scroll, plus a suppression flag
    // held across a correction commit. Scroll events are dispatched
    // asynchronously, including the browser clamping an out-of-range scrollTop
    // after content shrinks; such synthetic events must never be read as
    // reader movement that flips the bottom-follow state.
    this.internalTop = null;
    this.suppressScroll = false;
    // The reader's position confirmed by a genuine movement commit. Height
    // corrections snapshot against this rather than the live scrollTop, which
    // the browser may already have clamped when a reflow briefly pushed it out
    // of range (e.g. expanding a note after paging away from the document end).
    this.confirmedAnchor = null;
    this.disposed = false;
    this.reasons = new Set();
    this.counters = { commits: 0, mounted: 0, evicted: 0, corrections: 0, changed: 0 };
    this.observer = new BoxObserver(() => this.schedule('measure'));
    this.viewportObserver = new ResizeObserver(() => this.schedule('viewport'));
    this.viewportObserver.observe(viewport);
    this.scroll = () => {
      // While a height-driven correction is in flight, any scroll event is the
      // browser reacting to our own scrollTop or clamping an out-of-range one.
      // Re-plan the window but never treat it as reader movement that flips the
      // parked-at-end state; the flag clears on the following frame.
      if (this.suppressScroll) {
        this.schedule('synthetic');
        return;
      }
      if (this.internalTop !== null && Math.abs(this.viewport.scrollTop - this.internalTop) <= 1) {
        this.internalTop = null;
        return;
      }
      this.internalTop = null;
      this.schedule('scroll');
    };
    viewport.addEventListener('scroll', this.scroll, { passive: true });
    // Adopt the real starting position (normally the top of a long document,
    // which is not the end) before the first mount measurements arrive, so an
    // initial height correction can never pin the viewport to the bottom.
    this.followingBottom = atScrollBottom(viewport.scrollTop, this.heights.total, viewport.clientHeight);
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

  // Re-evaluate the parked-at-end state only for genuine reader movement
  // (user scroll, page turn, programmatic seek). A scroll event batched with a
  // corrective reason is the browser reacting to our own height change or
  // clamping an out-of-range scrollTop, not reader intent; those keep the
  // previous state so growth can never drag a departed reader to the end.
  syncFollow(reasons) {
    const corrective = reasons.some(reason =>
      ['disclosure', 'measure', 'viewport', 'margin', 'synthetic'].includes(reason));
    const moved = !corrective &&
      reasons.some(reason => reason === 'scroll' || reason === 'page' || reason === 'seek');
    if (!moved) return;
    this.followingBottom = atScrollBottom(
      this.viewport.scrollTop,
      this.heights.total,
      this.viewport.clientHeight);
    // Capture the reader's real position before any reflow can clamp it, so a
    // later correction restores exactly this block and in-block offset.
    this.confirmedAnchor = this.anchor;
  }

  pinToBottom() {
    const target = bottomFollowTarget(this.heights.total, this.viewport.clientHeight);
    if (Math.abs(target - this.viewport.scrollTop) > .75) {
      this.setScrollTop(target);
      this.counters.corrections++;
      return true;
    }
    return false;
  }

  // Programmatic scroll. The synthetic scroll event this raises (including the
  // browser's own clamping when content shrank) is suppressed so it cannot be
  // mistaken for reader movement and flip the bottom-follow state.
  setScrollTop(value) {
    this.internalTop = value;
    this.viewport.scrollTop = value;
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
      this.setScrollTop(result.top);
      this.counters.corrections++;
    }
    return result;
  }

  commit(frameTime) {
    if (this.disposed) return;
    const start = performance.now();
    const reasons = Array.from(this.reasons);
    this.reasons.clear();
    // Height-driven corrections (disclosure, measurement, viewport or margin
    // changes) can emit synthetic scroll events, including browser clamping.
    // Hold suppression until the next frame so those events re-plan the window
    // but cannot be read as reader movement that re-evaluates the follow state.
    const corrective = reasons.some(reason =>
      ['disclosure', 'measure', 'viewport', 'margin', 'synthetic'].includes(reason));
    if (corrective) {
      this.suppressScroll = true;
      requestAnimationFrame(() => { this.suppressScroll = false; });
    } else {
      this.suppressScroll = false;
    }
    // Evaluate against the current extent before any height is accepted, so a
    // growth event alone can neither engage nor disengage the follow.
    this.syncFollow(reasons);
    // Prefer the position confirmed by the last genuine movement over the live
    // scrollTop, which a same-frame reflow may already have clamped.
    const anchor = this.confirmedAnchor ?? this.anchor;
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
    if (reset || changes.length) {
      if (this.followingBottom) {
        // Parked at the document end: pin the final line into view so an
        // expanded note never pushes its last line past the window, and a
        // collapsed note never leaves a blank gap below the document.
        this.pinToBottom();
      } else if (anchor) {
        // Reading away from the end: preserve the confirmed block and in-block
        // offset across the reflow, undoing any same-frame browser clamping.
        this.applyAnchor(anchor);
      }
    }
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
      this.setScrollTop(result.top);
      this.schedule('seek');
    }
    return result;
  }

  page(direction) {
    const top = pageTarget(this.heights, this.viewport.scrollTop, this.viewport.clientHeight, direction);
    this.setScrollTop(top);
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
      followingBottom: this.followingBottom,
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
