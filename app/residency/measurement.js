export class BoxObserver {
  constructor(onReady) {
    this.onReady = onReady;
    this.live = new Map();
    this.pending = new Map();
    this.deliveries = 0;
    this.reports = 0;
    this.discarded = 0;
    this.closed = false;
    this.observer = new ResizeObserver(entries => this.receive(entries));
  }

  receive(entries) {
    if (this.closed) return;
    this.deliveries++;
    const stamp = performance.now();
    for (const report of entries) {
      const binding = this.live.get(report.target);
      if (!binding || !report.target.isConnected) {
        this.discarded++;
        continue;
      }
      const size = report.borderBoxSize?.[0] ?? report.borderBoxSize;
      const height = size?.blockSize ?? report.target.getBoundingClientRect().height;
      if (!Number.isFinite(height) || height <= 0) {
        this.discarded++;
        continue;
      }
      this.reports++;
      this.pending.set(report.target, { ...binding, node: report.target, height, stamp });
    }
    if (this.pending.size) this.onReady();
  }

  watch(node, index, epoch) {
    this.live.set(node, { index, epoch });
    this.observer.observe(node, { box: 'border-box' });
  }

  forget(node) {
    this.observer.unobserve(node);
    this.live.delete(node);
    if (this.pending.delete(node)) this.discarded++;
  }

  take(epoch) {
    const result = [];
    for (const sample of this.pending.values()) {
      if (sample.epoch !== epoch || !this.live.has(sample.node)) {
        this.discarded++;
        continue;
      }
      result.push(sample);
    }
    this.pending.clear();
    return result;
  }

  stats() {
    return {
      deliveries: this.deliveries,
      boxReports: this.reports,
      discarded: this.discarded,
      observing: this.live.size,
      queued: this.pending.size,
    };
  }

  close() {
    this.closed = true;
    this.observer.disconnect();
    this.pending.clear();
    this.live.clear();
  }
}
