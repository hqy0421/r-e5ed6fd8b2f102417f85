import { ManualLoader } from '../document/files.js';
import { ReadingSurface } from '../residency/surface.js';
import { ReadingMarks } from '../navigation/marks.js';
import { ReaderNavigation } from '../navigation/reader.js';
import { FrameRecorder } from '../metrics/recorder.js';
import { ResidencyWalk } from '../metrics/walk.js';
import { ScrollCapture } from '../metrics/capture.js';
import { compileHeightAudit, auditStatus } from '../metrics/height-audit.js';
import { ManualSidebar } from './sidebar.js';
import { ReadingInstruments } from './instruments.js';
import { TracePanel } from './trace-panel.js';
import { HeightAuditPanel } from './audit-panel.js';

function id(name) {
  return document.getElementById(name);
}

function notice(text, error = false) {
  id('status').dataset.level = error ? 'error' : 'info';
  id('status').textContent = text;
}

function saveReport(report, name) {
  const serialized = JSON.stringify(report, null, 2);
  const blob = new Blob([serialized], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function selectedReadingText(viewport) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return '';
  const range = selection.getRangeAt(0);
  if (!viewport.contains(range.startContainer) || !viewport.contains(range.endContainer)) return '';
  return selection.toString().trim();
}

class FieldDesk {
  constructor() {
    this.loader = new ManualLoader();
    this.marks = new ReadingMarks(localStorage);
    this.catalog = null;
    this.surface = null;
    this.navigation = null;
    this.walk = null;
    this.capture = null;
    this.session = 0;
    this.sidebar = new ManualSidebar(this.marks, {
      current: () => this.surface?.anchor,
      jump: (key, purpose) => this.move(key, purpose),
      restore: mark => this.restore(mark),
      notice,
    });
    this.instruments = new ReadingInstruments({
      snapshot: () => this.surface?.inspect(),
      series: budget => this.recorder.recent(64, budget),
      margin: value => this.surface?.setMargin(value),
      walk: options => this.run(options),
      stop: () => this.walk?.cancel(),
      revisit: key => this.move(key, 'station'),
      download: () => {
        if (this.walk?.report && !this.walk.controller) {
          const report = this.walk.report;
          saveReport(report, report.manual.manual + '-walk-' + report.started.slice(0, 10) + '.json');
        }
      },
      notice,
    });
    this.traces = new TracePanel({
      start: options => this.recordScroll(options),
      stop: () => this.capture?.stop(),
      revisit: index => this.revisitTrace(index),
      download: () => {
        const trace = this.capture?.trace;
        if (trace?.status && trace.status !== 'recording') {
          saveReport(trace, trace.manual.manual + '-trace-' + trace.id + '.json');
        }
      },
    });
    this.audit = new HeightAuditPanel({
      compile: () => compileHeightAudit(this.surface),
      current: audit => auditStatus(audit, this.surface) === 'current width',
      jump: key => this.move(key, 'height audit'),
      download: audit => saveReport(audit, audit.manual.manual + '-height-audit.json'),
    });
    this.bind();
  }

  bind() {
    id('back').addEventListener('click', () => this.history('back'));
    id('forward').addEventListener('click', () => this.history('forward'));
    id('page-up').addEventListener('click', () => this.page(-1));
    id('page-down').addEventListener('click', () => this.page(1));
    id('copy-selection').addEventListener('click', () => this.copySelection());
    id('manual-file').addEventListener('change', async event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      try {
        const catalog = await this.loader.file(file);
        if (catalog) this.open(catalog);
      } catch (error) {
        notice(error.message, true);
      }
    });
    id('viewport').addEventListener('keydown', event => {
      if (event.target !== id('viewport')) return;
      if (event.key === 'PageDown' || event.key === 'PageUp') {
        event.preventDefault();
        this.page(event.key === 'PageDown' ? 1 : -1);
      }
    });
  }

  async start() {
    try {
      const catalog = await this.loader.bundled('../samples/estuary.json');
      if (catalog) this.open(catalog);
    } catch (error) {
      if (error.name !== 'AbortError') notice(error.message, true);
    }
  }

  close() {
    this.session++;
    if (!this.surface) return;
    this.capture.stop('interrupted', 'Manual changed');
    this.walk.cancel('Manual changed');
    this.navigation.cancel('Manual changed');
    this.recorder.stop();
    this.surface.dispose();
    this.surface = null;
  }

  open(catalog) {
    this.close();
    const session = this.session;
    this.catalog = catalog;
    id('viewport').scrollTop = 0;
    this.recorder = new FrameRecorder();
    this.recorder.start();
    this.surface = new ReadingSurface(catalog, id('viewport'), id('canvas'), id('layer'), event => {
      this.recorder.commit(event);
      if (this.surface) this.current();
    });
    this.navigation = new ReaderNavigation(this.surface, result => {
      if (this.session !== session) return;
      this.updateHistory();
      if (result && result.purpose !== 'walk') {
        if (result.ok) notice('Arrived · ' + catalog.titleFor(result.key));
        else notice(result.reason);
      }
    });
    this.walk = new ResidencyWalk(this.surface, this.navigation, this.recorder, report => {
      if (this.session === session) this.instruments.showWalk(report);
    });
    this.capture = new ScrollCapture(this.surface, this.recorder, trace => {
      if (this.session === session) this.traces.show(trace);
    });
    this.sidebar.load(catalog);
    this.audit.load(catalog);
    this.instruments.reset(this.surface.margin);
    this.traces.reset();
    this.current();
    this.updateHistory();
    this.instruments.refresh(false);
    notice('Opened ' + catalog.manual.title);
  }

  current() {
    const anchor = this.surface.anchor;
    const entry = this.catalog.find(anchor.key);
    const viewport = this.surface.viewport;
    const travel = Math.max(0, this.surface.heights.total - viewport.clientHeight);
    const progress = travel > 0 ? Math.min(1, viewport.scrollTop / travel) : 1;
    this.sidebar.updateCurrent(entry);
    id('current-reading').textContent = this.catalog.titleFor(anchor.key);
    id('progress').textContent = Math.round(progress * 100) + '%';
  }

  updateHistory() {
    const state = this.navigation.state();
    id('back').disabled = !state.back;
    id('forward').disabled = !state.forward;
    id('back').title = state.previous ? this.catalog.titleFor(state.previous.key) : 'No earlier reading';
    id('forward').title = state.next ? this.catalog.titleFor(state.next.key) : 'No later reading';
  }

  move(key, purpose) {
    this.walk?.cancel('Reader selected a destination');
    return this.navigation?.jump(key, purpose);
  }

  history(direction) {
    this.walk?.cancel('Reader opened history');
    return this.navigation?.history(direction);
  }

  async restore(mark) {
    this.walk?.cancel('Reader opened a mark');
    const outcome = await this.navigation?.restore(mark);
    if (outcome && !outcome.ok) notice(outcome.reason, true);
    return outcome;
  }

  page(direction) {
    this.walk?.cancel('Reader turned a page');
    this.navigation?.turnPage(direction);
  }

  async copySelection() {
    const text = selectedReadingText(id('viewport'));
    if (!text) {
      notice('Select a passage in the reading pane first', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      notice('Copied ' + text.length + ' characters');
    } catch (error) {
      notice('Could not copy the passage · ' + error.message, true);
    }
  }

  async run(options) {
    if (!this.walk) return;
    this.capture?.stop('interrupted', 'Station walk started');
    try {
      return await this.walk.run(options);
    } catch (error) {
      notice(error.message, true);
    }
  }

  recordScroll(options) {
    if (!this.capture) return;
    if (this.walk.controller) {
      notice('Stop the station walk before recording', true);
      return;
    }
    try {
      this.capture.start(options);
    } catch (error) {
      notice(error.message, true);
    }
  }

  revisitTrace(index) {
    const result = this.capture?.checkpoint(index);
    if (!result?.ok) {
      notice(result?.reason || 'Record a trace first', true);
      return;
    }
    this.walk.cancel('Reader opened a checkpoint');
    return this.navigation.travel(result.place, { purpose: 'trace' });
  }
}

const desk = new FieldDesk();
await desk.start();
