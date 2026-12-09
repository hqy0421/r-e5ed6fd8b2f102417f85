import { describeNumbers } from './series.js';

function relativeTime(snapshot, start) {
  return Math.max(0, snapshot.stamp - start);
}

function difference(before, after) {
  const left = new Set(before.keys);
  const right = new Set(after.keys);
  const entered = after.keys.filter(key => !left.has(key));
  const departed = before.keys.filter(key => !right.has(key));
  return {
    entered,
    departed,
    mounted: after.mounted - before.mounted,
    evicted: after.evicted - before.evicted,
    changed: after.changed - before.changed,
    reports: after.reports - before.reports,
  };
}

export function traceReading(surface, stamp = performance.now()) {
  const snapshot = surface.inspect();
  return {
    stamp,
    anchor: snapshot.anchor,
    keys: snapshot.entries.map(entry => entry.key),
    visibleKeys: snapshot.entries.filter(entry => entry.visible > 0).map(entry => entry.key),
    top: snapshot.scrollTop,
    height: snapshot.viewport,
    width: snapshot.width,
    extent: snapshot.totalHeight,
    epoch: snapshot.epoch,
    nodes: snapshot.dom,
    resident: snapshot.resident,
    mounted: snapshot.counters.mounted,
    evicted: snapshot.counters.evicted,
    changed: snapshot.counters.changed,
    reports: snapshot.observer.boxReports,
    readCost: snapshot.layoutReadMs,
  };
}

function counters() {
  return {
    mounted: 0,
    evicted: 0,
    changed: 0,
    reports: 0,
    forwardPixels: 0,
    backwardPixels: 0,
    visits: new Map(),
    epochs: new Set(),
  };
}

function countVisits(keys, visits) {
  for (const key of keys) visits.set(key, (visits.get(key) ?? 0) + 1);
}

function findPeaks(steps, count) {
  const ordered = [...steps].sort((a, b) =>
    (b.nodes - a.nodes) || (b.delta.mounted - a.delta.mounted) || (a.time - b.time));
  const selected = [];
  for (const step of ordered) {
    if (selected.some(previous => Math.abs(previous.index - step.index) < 3)) continue;
    selected.push(step);
    if (selected.length === count) break;
  }
  return selected.map(step => ({
    index: step.index,
    time: step.time,
    anchor: { ...step.anchor },
    nodes: step.nodes,
    entered: step.delta.entered,
    departed: step.delta.departed,
  }));
}

export function analyzeTrace(samples, timing) {
  if (!samples.length) return null;
  const first = samples[0];
  const last = samples.at(-1);
  const totals = counters();
  const steps = [];
  let previous = first;
  for (let index = 0; index < samples.length; index++) {
    const reading = samples[index];
    const delta = difference(previous, reading);
    const pixels = reading.top - previous.top;
    if (pixels > 0) totals.forwardPixels += pixels;
    else totals.backwardPixels -= pixels;
    totals.mounted += Math.max(0, delta.mounted);
    totals.evicted += Math.max(0, delta.evicted);
    totals.changed += Math.max(0, delta.changed);
    totals.reports += Math.max(0, delta.reports);
    totals.epochs.add(reading.epoch);
    countVisits(reading.visibleKeys, totals.visits);
    steps.push({
      index,
      time: relativeTime(reading, first.stamp),
      anchor: reading.anchor,
      pixels,
      delta,
      nodes: reading.nodes,
      resident: reading.resident,
      visible: reading.visibleKeys.length,
      readCost: reading.readCost,
    });
    previous = reading;
  }
  const visibility = [...totals.visits].map(([key, count]) => ({ key, count }));
  const directions = [];
  for (const step of steps) {
    const direction = Math.sign(step.pixels);
    if (!direction) continue;
    const lastDirection = directions.at(-1);
    if (lastDirection?.direction === direction) {
      lastDirection.pixels += Math.abs(step.pixels);
      lastDirection.end = step.index;
    } else {
      directions.push({
        direction,
        pixels: Math.abs(step.pixels),
        start: step.index,
        end: step.index,
      });
    }
  }
  const limits = {
    widthChanged: totals.epochs.size > 1,
    noMovement: totals.forwardPixels + totals.backwardPixels < 1,
    lostTiming: timing.lost,
    smallSample: samples.length < 3,
  };
  return {
    elapsed: relativeTime(last, first.stamp),
    samples: samples.length,
    start: first.anchor,
    end: last.anchor,
    mounted: totals.mounted,
    evicted: totals.evicted,
    resizeChanges: totals.changed,
    resizeReports: totals.reports,
    forwardPixels: totals.forwardPixels,
    backwardPixels: totals.backwardPixels,
    visibleReadings: visibility.length,
    mostVisible: visibility.sort((a, b) => b.count - a.count).slice(0, 12),
    directions,
    steps,
    peaks: findPeaks(steps, 6),
    nodes: describeNumbers(samples.map(sample => sample.nodes)),
    resident: describeNumbers(samples.map(sample => sample.resident)),
    readCosts: describeNumbers(samples.map(sample => sample.readCost)),
    limits,
  };
}

export function traceEligibility(trace) {
  if (trace.status !== 'complete') return { ok: false, reason: trace.reason || 'Recording interrupted' };
  if (trace.analysis.limits.smallSample) return { ok: false, reason: 'Capture at least three samples' };
  if (trace.analysis.limits.noMovement) return { ok: false, reason: 'The viewport did not move' };
  if (trace.analysis.limits.widthChanged) return { ok: false, reason: 'Reading width changed during capture' };
  if (trace.analysis.limits.lostTiming) return { ok: false, reason: 'Frame history no longer covers the capture' };
  if (!trace.timing.intervals.count) return { ok: false, reason: 'No complete frame intervals' };
  return { ok: true, reason: 'Scroll trace can be replayed' };
}
