function field(id) {
  return document.getElementById(id);
}

function ms(value) {
  return Number.isFinite(value) ? value.toFixed(1) + ' ms' : '—';
}

function pixels(value) {
  return Math.round(value).toLocaleString() + ' px';
}

function facts(element, pairs) {
  const fragment = document.createDocumentFragment();
  for (const [name, value] of pairs) {
    const term = document.createElement('dt');
    term.textContent = name;
    const description = document.createElement('dd');
    description.textContent = value;
    fragment.append(term, description);
  }
  element.replaceChildren(fragment);
}

function renderChart(canvas, intervals, budget) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 1 || height < 1) return;
  const scale = window.devicePixelRatio || 1;
  const desiredWidth = Math.round(width * scale);
  const desiredHeight = Math.round(height * scale);
  if (canvas.width !== desiredWidth || canvas.height !== desiredHeight) {
    canvas.width = desiredWidth;
    canvas.height = desiredHeight;
  }
  const context = canvas.getContext('2d');
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  const upper = Math.max(40, budget * 1.3, ...intervals.map(frame => frame.gap));
  const plotHeight = height - 8;
  const y = duration => height - 4 - duration / upper * plotHeight;
  context.strokeStyle = '#91754d';
  context.setLineDash([3, 3]);
  context.beginPath();
  context.moveTo(0, y(budget));
  context.lineTo(width, y(budget));
  context.stroke();
  context.setLineDash([]);
  const step = width / Math.max(1, intervals.length);
  for (let index = 0; index < intervals.length; index++) {
    const duration = intervals[index].gap;
    const top = y(duration);
    context.fillStyle = duration > budget ? '#a76236' : '#4c7457';
    context.fillRect(step * index, top, Math.max(1, step - 1), height - 4 - top);
  }
}

function residentLabels(snapshot) {
  const list = document.createDocumentFragment();
  for (const reading of snapshot.entries) {
    const row = document.createElement('div');
    row.className = 'resident-row';
    const state = reading.visible > 0 ? pixels(reading.visible) + ' visible' : 'in reserve';
    row.textContent = reading.key + ' · ' + pixels(reading.height) + ' · ' + state;
    list.append(row);
  }
  return list;
}

export class ReadingInstruments {
  constructor(actions) {
    this.actions = actions;
    field('snapshot').addEventListener('click', () => this.refresh(true));
    field('residency-details').addEventListener('toggle', () => {
      if (field('residency-details').open) this.refresh(true);
    });
    field('margin').addEventListener('input', event => {
      const value = Number(event.target.value);
      field('margin-label').textContent = pixels(value);
      this.actions.margin(value);
    });
    field('walk-form').addEventListener('submit', event => {
      event.preventDefault();
      this.actions.walk(this.options());
    });
    field('stop-walk').addEventListener('click', () => this.actions.stop());
    field('export-walk').addEventListener('click', () => this.actions.download());
    setInterval(() => {
      if (!document.hidden) this.refresh(false);
    }, 600);
  }

  options() {
    return {
      stations: field('stations').valueAsNumber,
      frames: field('frames').valueAsNumber,
      maxNodes: field('max-nodes').valueAsNumber,
      frameMs: field('frame-ms').valueAsNumber,
    };
  }

  reset(margin) {
    field('margin').value = String(margin);
    field('margin-label').textContent = pixels(margin);
    field('walk-stations').replaceChildren();
    field('walk-status').textContent = 'Ready';
    field('export-walk').disabled = true;
    field('stop-walk').disabled = true;
    field('start-walk').disabled = false;
    this.drawn = null;
  }

  refresh(manual) {
    const data = this.actions.snapshot();
    if (!data) return;
    facts(field('window-facts'), [
      ['Resident / visible', data.resident + ' / ' + data.visible],
      ['Reading DOM nodes', data.dom],
      ['Measured blocks', data.known + ' / ' + data.blocks],
      ['Scroll extent', pixels(data.totalHeight)],
      ['Content width', pixels(data.width)],
      ['Observer deliveries', data.observer.deliveries],
      ['Layout read', ms(data.layoutReadMs)],
    ]);
    if (field('residency-details').open) {
      field('resident-list').replaceChildren(residentLabels(data));
    }
    const budget = this.options().frameMs || 24;
    const series = this.actions.series(budget);
    renderChart(field('frame-chart'), series.frames, budget);
    field('frame-summary').textContent = 'p95 ' + ms(series.intervals.p95);
    field('frame-key').textContent = series.intervals.count + ' intervals · dashed limit ' + budget + ' ms';
    if (manual) this.actions.notice('Inspected ' + data.dom + ' nodes in ' + data.resident + ' readings');
  }

  stationRow(station) {
    const item = document.createElement('li');
    item.dataset.status = station.status;
    const details = document.createElement('details');
    const title = document.createElement('summary');
    title.textContent = station.key + ' · ' + station.status;
    const info = document.createElement('div');
    info.className = 'station-detail';
    const description = document.createElement('p');
    description.textContent = station.reason;
    const table = document.createElement('dl');
    table.className = 'facts';
    const nodes = station.readings.map(reading => reading.nodes);
    facts(table, [
      ['Arrival', ms(station.move.elapsed)],
      ['Frame p95', ms(station.timing.intervals.p95)],
      ['Peak nodes', nodes.length ? Math.max(...nodes) : '—'],
      ['Observations', station.readings.length],
    ]);
    info.append(description, table);
    if (station.move.ok) {
      const revisit = document.createElement('button');
      revisit.type = 'button';
      revisit.textContent = 'Revisit reading';
      revisit.addEventListener('click', () => this.actions.revisit(station.key));
      info.append(revisit);
    }
    details.append(title, info);
    item.append(details);
    return item;
  }

  showWalk(report) {
    const running = report.status === 'running';
    field('start-walk').disabled = running;
    field('stop-walk').disabled = !running;
    field('export-walk').disabled = running;
    const progress = report.stations.length + ' / ' + report.order.length;
    if (running) {
      field('walk-status').textContent = progress + ' completed · moving to ' + report.current;
    } else {
      const detail = report.reason || report.summary.over + ' over budget';
      field('walk-status').textContent = report.status + ' · ' + progress + ' stations · ' + detail;
    }
    const list = field('walk-stations');
    if (this.drawn !== report) {
      this.drawn = report;
      list.replaceChildren();
    }
    for (let index = list.children.length; index < report.stations.length; index++) {
      list.append(this.stationRow(report.stations[index]));
    }
  }
}
