export class SampleRing {
  constructor(capacity) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('Sample capacity must be a positive integer');
    }
    this.buffer = new Array(capacity);
    this.cursor = 0;
    this.length = 0;
    this.sequence = 0;
  }

  push(sample) {
    this.sequence++;
    this.buffer[this.cursor] = { ...sample, sequence: this.sequence };
    this.cursor = (this.cursor + 1) % this.buffer.length;
    this.length = Math.min(this.length + 1, this.buffer.length);
  }

  after(sequence) {
    const start = (this.cursor - this.length + this.buffer.length) % this.buffer.length;
    const result = [];
    for (let offset = 0; offset < this.length; offset++) {
      const item = this.buffer[(start + offset) % this.buffer.length];
      if (item.sequence > sequence) result.push(item);
    }
    return result;
  }

  get oldestSequence() {
    return this.sequence - this.length + 1;
  }
}

function quantile(sorted, fraction) {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  const part = index - lower;
  return sorted[lower] + part * (sorted[Math.ceil(index)] - sorted[lower]);
}

export function describeNumbers(values) {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!finite.length) {
    return { count: 0, min: null, median: null, p95: null, max: null, mean: null };
  }
  return {
    count: finite.length,
    min: finite[0],
    median: quantile(finite, .5),
    p95: quantile(finite, .95),
    max: finite.at(-1),
    mean: finite.reduce((sum, value) => sum + value, 0) / finite.length,
  };
}

export function intervalBands(samples, budget) {
  const counts = { within: 0, late: 0, double: 0, paused: 0 };
  for (const sample of samples) {
    if (sample.gap >= 250) counts.paused++;
    else if (sample.gap > 2 * budget) counts.double++;
    else if (sample.gap > budget) counts.late++;
    else counts.within++;
  }
  return counts;
}

export function summarizeWindow(frames, commits, budget) {
  const reasons = {};
  let resized = 0;
  for (const commit of commits) {
    resized += commit.changes;
    for (const reason of commit.reasons) {
      reasons[reason] = (reasons[reason] ?? 0) + 1;
    }
  }
  return {
    intervals: describeNumbers(frames.map(frame => frame.gap)),
    commitCost: describeNumbers(commits.map(commit => commit.duration)),
    mountedBlocks: describeNumbers(commits.map(commit => commit.resident)),
    bands: intervalBands(frames, budget),
    measuredChanges: resized,
    reasons,
  };
}
