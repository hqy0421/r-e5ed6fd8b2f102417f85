function id(name) {
  return document.getElementById(name);
}

function make(tag, label, className = '') {
  const node = document.createElement(tag);
  node.textContent = label;
  node.className = className;
  return node;
}

function duration(value) {
  return Number.isFinite(value) ? value.toFixed(1) + ' ms' : '—';
}

function numeric(value) {
  return Math.round(value).toLocaleString();
}

function chartBounds(steps) {
  let nodes = 1;
  let churn = 1;
  for (const step of steps) {
    nodes = Math.max(nodes, step.nodes);
    churn = Math.max(churn, step.delta.mounted + step.delta.evicted);
  }
  return { nodes, churn };
}

function drawTrace(canvas, steps) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  const physicalWidth = Math.round(width * ratio);
  const physicalHeight = Math.round(height * ratio);
  canvas.width = physicalWidth;
  canvas.height = physicalHeight;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!steps.length) return;
  const limit = chartBounds(steps);
  const spacing = width / Math.max(1, steps.length - 1);
  const plot = height - 8;
  ctx.beginPath();
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    const x = spacing * index;
    const y = height - 4 - plot * step.nodes / limit.nodes;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    const churn = step.delta.mounted + step.delta.evicted;
    if (churn) {
      ctx.fillStyle = '#ab7844';
      const bar = Math.max(1, plot * churn / limit.churn);
      ctx.fillRect(x, height - 4 - bar, Math.max(1, .7 * spacing), bar);
    }
  }
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#215a45';
  ctx.stroke();
}

export class TracePanel {
  constructor(actions) {
    this.actions = actions;
    this.trace = null;
    this.selected = -1;
    id('trace-form').addEventListener('submit', event => {
      event.preventDefault();
      this.actions.start({
        duration: Number(id('capture-duration').value) * 1000,
        frameMs: Number(id('frame-ms').value),
      });
    });
    id('trace-stop').addEventListener('click', () => this.actions.stop());
    id('trace-save').addEventListener('click', () => this.actions.download());
    id('trace-cursor').addEventListener('input', event => {
      this.select(Number(event.target.value));
    });
    id('trace-revisit').addEventListener('click', () => this.actions.revisit(this.selected));
    this.resizeObserver = new ResizeObserver(() => {
      if (this.trace?.analysis) drawTrace(id('trace-chart'), this.trace.analysis.steps);
    });
    this.resizeObserver.observe(id('trace-chart'));
  }

  reset() {
    this.trace = null;
    this.selected = -1;
    id('trace-start').disabled = false;
    id('trace-stop').disabled = true;
    id('trace-save').disabled = true;
    id('trace-result').hidden = true;
    id('trace-state').textContent = 'Record a manual scroll';
    id('trace-peaks').replaceChildren();
  }

  show(trace) {
    const running = trace.status === 'recording';
    this.trace = trace;
    id('trace-start').disabled = running;
    id('trace-stop').disabled = !running;
    id('trace-save').disabled = running;
    id('trace-result').hidden = running;
    if (running) {
      id('trace-state').textContent = 'Recording · ' + trace.samples.length + ' samples';
      return;
    }
    const analysis = trace.analysis;
    id('trace-state').textContent = trace.eligibility.reason + ' · ' + analysis.samples + ' samples';
    id('trace-summary').replaceChildren(
      make('div', 'Peak reading nodes · ' + numeric(analysis.nodes.max)),
      make('div', 'Mounted / evicted · ' + analysis.mounted + ' / ' + analysis.evicted),
      make('div', 'Travel · ' + numeric(analysis.forwardPixels) + ' ↓ / ' + numeric(analysis.backwardPixels) + ' ↑ px'),
      make('div', 'Frame p95 · ' + duration(trace.timing.intervals.p95)),
      make('div', 'Layout scan p95 · ' + duration(analysis.readCosts.p95)),
    );
    const range = id('trace-cursor');
    range.max = String(analysis.steps.length - 1);
    range.value = '0';
    drawTrace(id('trace-chart'), analysis.steps);
    this.showPeaks(analysis.peaks);
    this.select(0);
  }

  select(index) {
    const step = this.trace?.analysis?.steps[index];
    if (!step) return;
    this.selected = index;
    id('trace-cursor').value = String(index);
    id('trace-position').textContent = duration(step.time) + ' · ' + step.anchor.key;
    id('trace-detail').replaceChildren(
      make('div', step.nodes + ' reading nodes · ' + step.resident + ' mounted · ' + step.visible + ' visible'),
      make('div', 'Entered · ' + (step.delta.entered.join(', ') || '—')),
      make('div', 'Departed · ' + (step.delta.departed.join(', ') || '—')),
      make('div', 'Height changes · ' + step.delta.changed + ' · observer reports · ' + step.delta.reports),
    );
    id('trace-revisit').disabled = !this.trace.eligibility.ok;
  }

  showPeaks(peaks) {
    const list = document.createDocumentFragment();
    for (const peak of peaks) {
      const item = make('li', '');
      const button = make('button', peak.anchor.key + ' · ' + peak.nodes + ' nodes');
      button.type = 'button';
      button.addEventListener('click', () => this.select(peak.index));
      item.append(button);
      list.append(item);
    }
    id('trace-peaks').replaceChildren(list);
  }
}
