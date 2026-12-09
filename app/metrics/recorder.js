import { SampleRing, summarizeWindow } from './series.js';

export class FrameRecorder {
  constructor(capacity = 1800) {
    this.frames = new SampleRing(capacity);
    this.commits = new SampleRing(capacity);
    this.raf = null;
    this.previous = null;
    this.active = false;
    this.visibility = () => {
      this.previous = null;
    };
    this.tick = stamp => {
      if (!this.active) return;
      if (this.previous !== null && !document.hidden && stamp > this.previous) {
        this.frames.push({ stamp, gap: stamp - this.previous });
      }
      this.previous = document.hidden ? null : stamp;
      this.raf = requestAnimationFrame(this.tick);
    };
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.previous = null;
    document.addEventListener('visibilitychange', this.visibility);
    this.raf = requestAnimationFrame(this.tick);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.visibility);
    this.previous = null;
  }

  commit(sample) {
    this.commits.push(sample);
  }

  mark() {
    return {
      stamp: performance.now(),
      frames: this.frames.sequence,
      commits: this.commits.sequence,
    };
  }

  since(mark, budget) {
    const frames = this.frames.after(mark.frames).filter(frame =>
      frame.stamp - frame.gap >= mark.stamp - .001);
    const commits = this.commits.after(mark.commits);
    return {
      ...summarizeWindow(frames, commits, budget),
      frames,
      commits,
      lost: mark.frames < this.frames.oldestSequence - 1 ||
        mark.commits < this.commits.oldestSequence - 1,
      duration: performance.now() - mark.stamp,
    };
  }

  recent(count, budget) {
    const frames = this.frames.after(Math.max(0, this.frames.sequence - count));
    const first = frames[0]?.stamp ?? performance.now();
    const commits = this.commits.after(0).filter(commit => commit.time >= first);
    return { frames, ...summarizeWindow(frames, commits, budget) };
  }
}

export function resourceTimings() {
  return performance.getEntriesByType('resource')
    .filter(entry => new URL(entry.name).origin === location.origin)
    .map(entry => ({
      path: new URL(entry.name).pathname,
      type: entry.initiatorType,
      start: entry.startTime,
      duration: entry.duration,
      transfer: entry.transferSize,
      decoded: entry.decodedBodySize,
    }));
}

export function environmentInfo() {
  const navigation = performance.getEntriesByType('navigation')[0];
  return {
    agent: navigator.userAgent,
    devicePixelRatio: window.devicePixelRatio,
    window: { width: innerWidth, height: innerHeight },
    language: navigator.language,
    timeOrigin: performance.timeOrigin,
    navigation: navigation ? {
      domInteractive: navigation.domInteractive,
      responseEnd: navigation.responseEnd,
      domContentLoaded: navigation.domContentLoadedEventEnd,
      load: navigation.loadEventEnd,
    } : null,
    resources: resourceTimings(),
  };
}
