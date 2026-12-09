import { ReadingTrail } from './trail.js';
import { markEligibility } from './marks.js';

export class ReaderNavigation {
  constructor(surface, onChange) {
    this.surface = surface;
    this.catalog = surface.catalog;
    this.onChange = onChange;
    this.trail = new ReadingTrail();
    this.serial = 0;
    this.pending = null;
    this.last = null;
  }

  place(key, offset = 0) {
    return { ...this.catalog.identity, key, offset };
  }

  cancel(reason = 'Interrupted') {
    const pending = this.pending;
    if (!pending) return;
    cancelAnimationFrame(pending.frame);
    this.finish(pending, { ok: false, reason });
  }

  finish(pending, result) {
    if (this.pending !== pending) return;
    this.pending = null;
    const outcome = {
      ...result,
      token: pending.token,
      key: pending.anchor.key,
      frames: pending.frames,
      elapsed: performance.now() - pending.started,
      purpose: pending.purpose,
    };
    this.last = outcome;
    if (outcome.ok) {
      if (pending.direction) {
        this.trail.arrive(pending.direction, pending.source, pending.anchor);
      } else if (pending.remember) {
        this.trail.depart(pending.source, pending.anchor);
      }
    }
    pending.resolve(outcome);
    this.onChange(outcome);
  }

  confirm(pending) {
    if (pending !== this.pending) return;
    pending.frames++;
    const { anchor } = pending;
    const before = this.surface.viewport.scrollTop;
    const target = this.surface.seek(anchor);
    const position = this.surface.position(anchor.key);
    if (!target.ok || !position) {
      this.finish(pending, { ok: false, reason: target.reason ?? 'Reading disappeared' });
      return;
    }
    if (position.resident && position.measured && position.overlap > 0 &&
        Math.abs(before - target.top) <= 1) {
      this.finish(pending, { ok: true, top: target.top, limited: target.limited });
      return;
    }
    if (pending.frames >= 90 || performance.now() - pending.started > 3500) {
      this.finish(pending, { ok: false, reason: 'Reading did not enter the measured window' });
      return;
    }
    pending.frame = requestAnimationFrame(() => this.confirm(pending));
  }

  travel(anchor, options = {}) {
    this.cancel('Superseded by another destination');
    const source = this.surface.anchor;
    const target = this.surface.seek(anchor);
    if (!target.ok) return Promise.resolve(target);
    return new Promise(resolve => {
      const pending = {
        token: ++this.serial,
        anchor: { ...anchor },
        source,
        remember: options.remember !== false,
        direction: options.direction ?? '',
        purpose: options.purpose ?? 'reading',
        frames: 0,
        started: performance.now(),
        frame: null,
        resolve,
      };
      this.pending = pending;
      pending.frame = requestAnimationFrame(() => this.confirm(pending));
      this.onChange(null);
    });
  }

  jump(key, purpose = 'outline') {
    return this.travel(this.place(key), { purpose });
  }

  history(direction) {
    const target = this.trail.target(direction);
    if (!target) return Promise.resolve({ ok: false, reason: 'No reading in this direction' });
    return this.travel(target, { direction, purpose: direction });
  }

  restore(mark) {
    const decision = markEligibility(mark, this.catalog);
    if (!decision.ok) return Promise.resolve(decision);
    return this.travel(mark.place, { purpose: 'bookmark' });
  }

  turnPage(direction) {
    this.cancel('Reader turned a page');
    const source = this.surface.anchor;
    this.surface.page(direction);
    this.trail.depart(source, this.surface.anchor);
    this.onChange(null);
  }

  state() {
    return {
      ...this.trail.describe(),
      pending: this.pending ? this.pending.anchor.key : null,
      last: this.last,
    };
  }
}
