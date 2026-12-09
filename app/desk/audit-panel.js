import { auditRows, auditNext } from '../metrics/height-audit.js';

function id(name) {
  return document.getElementById(name);
}

function make(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function px(value) {
  return value === null ? '—' : Math.round(value).toLocaleString() + ' px';
}

function signed(value) {
  if (value === null) return '—';
  return (value >= 0 ? '+' : '') + Math.round(value).toLocaleString() + ' px';
}

function percent(value) {
  return value === null ? '—' : value.toFixed(1) + '%';
}

function cell(row, text) {
  row.append(make('td', text));
}

function summaryRow(name, summary) {
  const row = document.createElement('tr');
  row.append(make('th', name));
  row.firstChild.scope = 'row';
  cell(row, summary.measured + ' / ' + summary.count);
  cell(row, signed(summary.offset));
  cell(row, px(summary.absolute.p95));
  return row;
}

export class HeightAuditPanel {
  constructor(actions) {
    this.actions = actions;
    this.audit = null;
    this.catalog = null;
    this.page = 0;
    this.pageSize = 18;
    this.selected = null;
    this.dialog = id('height-audit');
    id('audit-open').addEventListener('click', () => this.open());
    id('audit-close').addEventListener('click', () => this.dialog.close());
    id('audit-refresh').addEventListener('click', () => this.refresh());
    id('audit-export').addEventListener('click', () => this.actions.download(this.audit));
    for (const name of ['audit-chapter', 'audit-kind', 'audit-measured', 'audit-order']) {
      id(name).addEventListener('change', () => {
        this.page = 0;
        this.showRows();
      });
    }
    id('audit-prev').addEventListener('click', () => {
      this.page = Math.max(0, this.page - 1);
      this.showRows();
    });
    id('audit-next').addEventListener('click', () => {
      this.page++;
      this.showRows();
    });
    id('audit-visit').addEventListener('click', () => this.visit(this.selected));
    id('audit-next-unknown').addEventListener('click', () => {
      const row = auditNext(this.audit, this.filters());
      if (row) this.visit(row.key);
    });
  }

  open() {
    if (!this.catalog) return;
    this.page = 0;
    this.dialog.showModal();
    this.refresh();
  }

  load(catalog) {
    this.catalog = catalog;
    this.audit = null;
    this.selected = null;
    this.page = 0;
    const scope = id('audit-chapter');
    scope.replaceChildren(new Option('All chapters', ''));
    for (const chapter of catalog.chapters) {
      scope.add(new Option(chapter.title, chapter.id));
    }
    id('audit-kind').value = '';
    id('audit-measured').value = 'any';
    id('audit-order').value = 'sequence';
  }

  filters() {
    return {
      chapter: id('audit-chapter').value,
      kind: id('audit-kind').value,
      measured: id('audit-measured').value,
      order: id('audit-order').value,
    };
  }

  refresh() {
    this.audit = this.actions.compile();
    this.selected = null;
    const { all, width, epoch } = this.audit;
    id('audit-heading').textContent = px(width) + ' content width · pass ' + epoch;
    id('audit-coverage').textContent = all.measured + ' of ' + all.count + ' readings measured · ' +
      percent(all.coverage * 100) + ' coverage';
    id('audit-estimate').textContent = px(all.estimatedArea) + ' estimated extent · ' + px(all.indexedArea) + ' indexed extent';
    id('audit-kinds').replaceChildren(...this.audit.kinds.map(kind => summaryRow(kind.id, kind)));
    id('audit-chapters').replaceChildren(...this.audit.chapters.map(chapter => {
      return summaryRow(this.catalog.byChapter.get(chapter.id).title, chapter);
    }));
    this.showRows();
  }

  showRows() {
    const results = auditRows(this.audit, this.filters());
    const lastPage = Math.max(0, Math.ceil(results.length / this.pageSize) - 1);
    this.page = Math.min(this.page, lastPage);
    const start = this.page * this.pageSize;
    const slice = results.slice(start, start + this.pageSize);
    const rows = [];
    for (const result of slice) {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      const select = make('button', result.key, 'audit-key');
      select.type = 'button';
      select.title = result.title;
      select.addEventListener('click', () => this.select(result));
      name.append(select);
      row.append(name);
      cell(row, result.kind);
      cell(row, px(result.estimate));
      cell(row, result.measured ? px(result.actual) : '—');
      cell(row, signed(result.residual));
      rows.push(row);
    }
    id('audit-rows').replaceChildren(...rows);
    id('audit-range').textContent = results.length
      ? (start + 1) + '–' + (start + slice.length) + ' of ' + results.length
      : 'No matching readings';
    id('audit-prev').disabled = this.page === 0;
    id('audit-next').disabled = this.page >= lastPage;
    id('audit-next-unknown').disabled = !auditNext(this.audit, this.filters());
    if (!this.selected || !slice.some(row => row.key === this.selected)) {
      this.selected = null;
      id('audit-selection').textContent = 'Choose a reading to inspect its position.';
      id('audit-visit').disabled = true;
    }
  }

  select(row) {
    this.selected = row.key;
    const entry = this.catalog.find(row.key);
    const label = this.catalog.titleFor(row.key);
    const text = [
      label,
      'Reading ' + entry.number + ' · index top ' + px(row.top),
      row.measured ? 'Observed ' + px(row.actual) + ' · residual ' + percent(row.relative) : 'Height still estimated',
    ];
    id('audit-selection').replaceChildren(...text.map(value => make('div', value)));
    id('audit-visit').disabled = false;
  }

  visit(key) {
    if (!key) return;
    if (!this.actions.current(this.audit)) {
      this.refresh();
      return;
    }
    this.dialog.close();
    this.actions.jump(key);
  }
}
