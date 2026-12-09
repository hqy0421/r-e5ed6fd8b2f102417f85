import { estimateBlock } from '../geometry/heights.js';
import { describeNumbers } from './series.js';

function totals() {
  return {
    count: 0,
    measured: 0,
    estimatedArea: 0,
    indexedArea: 0,
    observedArea: 0,
    estimates: [],
    residuals: [],
  };
}

function include(summary, estimate, actual, measured) {
  summary.count++;
  summary.estimatedArea += estimate;
  summary.indexedArea += actual;
  if (!measured) return;
  summary.measured++;
  summary.observedArea += actual;
  summary.estimates.push(estimate);
  summary.residuals.push(actual - estimate);
}

function finish(summary) {
  const { estimates, residuals, ...fields } = summary;
  const relative = residuals.map((value, index) => 100 * value / estimates[index]);
  return {
    ...fields,
    coverage: fields.count ? fields.measured / fields.count : 0,
    offset: fields.indexedArea - fields.estimatedArea,
    residuals: describeNumbers(residuals),
    relative: describeNumbers(relative),
    absolute: describeNumbers(residuals.map(Math.abs)),
  };
}

export function compileHeightAudit(surface) {
  const index = surface.heights;
  const chapters = new Map();
  const kinds = new Map();
  const rows = [];
  const all = totals();
  for (const chapter of surface.catalog.chapters) chapters.set(chapter.id, totals());
  for (const kind of Object.keys(surface.catalog.counts)) kinds.set(kind, totals());
  for (const entry of surface.catalog.entries) {
    const expanded = surface.expanded.has(entry.key);
    const estimate = estimateBlock(entry.block, index.width, expanded);
    const actual = index.heights[entry.index];
    const measured = Boolean(index.known[entry.index]);
    const residual = measured ? actual - estimate : null;
    rows.push({
      key: entry.key,
      index: entry.index,
      chapter: entry.chapter.id,
      kind: entry.block.kind,
      title: entry.block.title,
      top: index.top(entry.index),
      estimate,
      actual,
      measured,
      expanded,
      residual,
      relative: measured ? residual / estimate * 100 : null,
    });
    include(all, estimate, actual, measured);
    include(chapters.get(entry.chapter.id), estimate, actual, measured);
    include(kinds.get(entry.block.kind), estimate, actual, measured);
  }
  return {
    manual: surface.catalog.identity,
    frame: performance.now(),
    width: index.width,
    epoch: index.epoch,
    anchor: surface.anchor,
    all: finish(all),
    chapters: [...chapters].map(([id, summary]) => ({ id, ...finish(summary) })),
    kinds: [...kinds].map(([id, summary]) => ({ id, ...finish(summary) })),
    rows,
  };
}

const orders = Object.freeze({
  sequence: (a, b) => a.index - b.index,
  largest: (a, b) => Math.abs(b.residual) - Math.abs(a.residual) || a.index - b.index,
  taller: (a, b) => b.residual - a.residual || a.index - b.index,
  shorter: (a, b) => a.residual - b.residual || a.index - b.index,
});

export function auditRows(audit, options = {}) {
  const chapter = options.chapter ?? '';
  const kind = options.kind ?? '';
  const measured = options.measured ?? 'any';
  const order = options.order ?? 'sequence';
  const comparator = orders[order];
  if (!comparator) throw new Error('Unknown audit order');
  const eligible = audit.rows.filter(row => {
    if (chapter && chapter !== row.chapter) return false;
    if (kind && kind !== row.kind) return false;
    if (measured === 'measured' && !row.measured) return false;
    if (measured === 'estimated' && row.measured) return false;
    return true;
  });
  if (order !== 'sequence') {
    eligible.sort((a, b) => {
      if (a.measured !== b.measured) return Number(b.measured) - Number(a.measured);
      return comparator(a, b);
    });
  }
  return eligible;
}

export function auditNext(audit, filters, direction = 1) {
  const anchor = audit.rows.find(row => row.key === audit.anchor?.key);
  const possible = auditRows(audit, { ...filters, measured: 'estimated', order: 'sequence' });
  if (!possible.length) return null;
  if (!anchor) return direction < 0 ? possible.at(-1) : possible[0];
  if (direction < 0) {
    const index = possible.findLastIndex(row => row.index < anchor.index);
    return index < 0 ? possible.at(-1) : possible[index];
  }
  return possible.find(row => row.index > anchor.index) ?? possible[0];
}

export function auditStatus(audit, current) {
  if (!audit) return 'missing';
  if (audit.manual.manual !== current.catalog.manual.id ||
      audit.manual.edition !== current.catalog.manual.edition) return 'different document';
  if (audit.epoch !== current.heights.epoch || audit.width !== current.heights.width) return 'different width';
  return 'current width';
}
