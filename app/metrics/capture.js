import { traceReading, analyzeTrace, traceEligibility } from './scroll-trace.js';
import { environmentInfo } from './recorder.js';

const maxSamples = 900;

export function captureOptions(raw = {}) {
  const duration = Number(raw.duration ?? 6000);
  const frameMs = Number(raw.frameMs ?? 24);
  if (!Number.isInteger(duration) || duration < 1000 || duration > 12000) {
    throw new RangeError('Capture duration must be 1,000–12,000 ms');
  }
  if (!Number.isInteger(frameMs) || frameMs < 8 || frameMs > 120) {
    throw new RangeError('Frame limit must be 8–120 ms');
  }
  return { duration, frameMs };
}

export class ScrollCapture {
  constructor(surface, recorder, onChange) {
    this.surface = surface;
    this.recorder = recorder;
    this.onChange = onChange;
    this.active = null;
    this.trace = null;
    this.serial = 0;
    this.raf = null;
    this.visibility = () => {
      if (document.hidden) this.stop('interrupted', 'Capture left the visible browser');
    };
  }

  start(rawOptions) {
    if (this.active) return null;
    const options = captureOptions(rawOptions);
    const mark = this.recorder.mark();
    const trace = {
      format: 1,
      id: ++this.serial,
      manual: this.surface.catalog.identity,
      environment: environmentInfo(),
      options,
      start: mark,
      status: 'recording',
      reason: '',
      margin: this.surface.margin,
      samples: [traceReading(this.surface, mark.stamp)],
      analysis: null,
      timing: null,
      eligibility: null,
    };
    this.active = trace;
    this.trace = trace;
    document.addEventListener('visibilitychange', this.visibility);
    this.raf = requestAnimationFrame(stamp => this.tick(stamp));
    this.onChange(trace);
    return trace;
  }

  tick(stamp) {
    const trace = this.active;
    if (!trace) return;
    if (document.hidden) {
      this.stop('interrupted', 'Capture left the visible browser');
      return;
    }
    const elapsed = stamp - trace.start.stamp;
    const previous = trace.samples.at(-1);
    const sampled = stamp - previous.stamp >= 12;
    if (sampled) {
      trace.samples.push(traceReading(this.surface, stamp));
    }
    if (elapsed >= trace.options.duration || trace.samples.length >= maxSamples) {
      this.stop('complete');
      return;
    }
    this.raf = requestAnimationFrame(next => this.tick(next));
    if (sampled && trace.samples.length % 12 === 0) this.onChange(trace);
  }

  stop(status = 'complete', reason = '') {
    const trace = this.active;
    if (!trace) return null;
    this.active = null;
    cancelAnimationFrame(this.raf);
    this.raf = null;
    document.removeEventListener('visibilitychange', this.visibility);
    const stamp = performance.now();
    if (stamp > trace.samples.at(-1).stamp + .1) {
      trace.samples.push(traceReading(this.surface, stamp));
    }
    trace.status = status;
    trace.reason = reason;
    trace.timing = this.recorder.since(trace.start, trace.options.frameMs);
    trace.analysis = analyzeTrace(trace.samples, trace.timing);
    trace.eligibility = traceEligibility(trace);
    this.onChange(trace);
    return trace;
  }

  checkpoint(index) {
    const trace = this.trace;
    if (!trace?.eligibility?.ok) {
      return { ok: false, reason: trace?.eligibility?.reason || 'Record a scroll trace first' };
    }
    const sample = trace.samples[index];
    if (!sample) return { ok: false, reason: 'Checkpoint does not exist' };
    if (this.surface.catalog.manual.id !== trace.manual.manual ||
        this.surface.catalog.manual.edition !== trace.manual.edition) {
      return { ok: false, reason: 'Checkpoint belongs to another manual' };
    }
    return { ok: true, place: { ...sample.anchor } };
  }
}
