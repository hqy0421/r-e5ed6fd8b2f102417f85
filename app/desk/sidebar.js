import { searchCatalog } from '../document/catalog.js';

function byId(id) {
  return document.getElementById(id);
}

function button(text, className, handler) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = text;
  if (className) node.className = className;
  node.addEventListener('click', handler);
  return node;
}

function line(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export class ManualSidebar {
  constructor(marks, actions) {
    this.marks = marks;
    this.actions = actions;
    this.current = '';
    this.chapterButtons = new Map();
    this.tabs = [...document.querySelectorAll('[data-pane]')];
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => this.select(tab.dataset.pane));
    }
    byId('query').addEventListener('input', () => this.search());
    byId('kind').addEventListener('change', () => this.search());
    byId('scope').addEventListener('change', () => this.search());
    byId('mark-form').addEventListener('submit', event => {
      event.preventDefault();
      this.save();
    });
    window.addEventListener('storage', event => {
      if (event.storageArea !== localStorage) return;
      this.marks.reload();
      if (this.catalog) this.showMarks();
    });
  }

  select(name) {
    for (const tab of this.tabs) {
      const selected = tab.dataset.pane === name;
      tab.setAttribute('aria-pressed', String(selected));
      byId(tab.dataset.pane + '-pane').hidden = !selected;
    }
    if (name === 'find') {
      this.search();
      byId('query').focus();
    }
    if (name === 'marks') this.showMarks();
  }

  load(catalog) {
    this.catalog = catalog;
    this.current = '';
    byId('manual-title').textContent = catalog.manual.title;
    byId('edition').textContent = 'Edition ' + catalog.manual.edition;
    byId('manual-size').textContent = catalog.chapters.length + ' chapters · ' + catalog.size + ' readings';
    byId('query').value = '';
    byId('kind').value = '';
    byId('mark-label').value = '';
    const outline = document.createDocumentFragment();
    const scope = byId('scope');
    scope.replaceChildren(new Option('All chapters', ''));
    this.chapterButtons.clear();
    for (const chapter of catalog.chapters) {
      const item = document.createElement('li');
      const action = button('', '', () => {
        const entry = catalog.chapterStart(chapter.id);
        this.actions.jump(entry.key, 'outline');
      });
      action.append(
        line('span', 'Chapter ' + chapter.ordinal + ' · ' + (chapter.end - chapter.start) + ' readings', 'chapter-number'),
        line('span', chapter.title),
      );
      action.title = chapter.description;
      item.append(action);
      outline.append(item);
      scope.add(new Option(chapter.title, chapter.id));
      this.chapterButtons.set(chapter.id, action);
    }
    byId('chapter-list').replaceChildren(outline);
    this.select('outline');
    this.showMarks();
  }

  updateCurrent(entry) {
    if (!entry || this.current === entry.chapter.id) return;
    this.chapterButtons.get(this.current)?.removeAttribute('aria-current');
    this.current = entry.chapter.id;
    this.chapterButtons.get(this.current)?.setAttribute('aria-current', 'location');
  }

  search() {
    if (!this.catalog) return;
    const query = byId('query').value;
    const { total, matches } = searchCatalog(this.catalog, query, {
      kind: byId('kind').value,
      chapter: byId('scope').value,
    });
    if (!query.trim()) {
      byId('search-count').textContent = 'Enter words from a reading, note or table.';
    } else if (matches.length < total) {
      byId('search-count').textContent = 'Showing ' + matches.length + ' of ' + total + ' matching readings';
    } else {
      byId('search-count').textContent = total + ' matching readings';
    }
    const list = document.createDocumentFragment();
    for (const match of matches) {
      const item = document.createElement('li');
      const entry = this.catalog.find(match.key);
      const action = button('', 'result-button', () => this.actions.jump(match.key, 'search'));
      action.append(
        line('small', entry.chapter.title + ' · ' + match.field, 'result-detail'),
        line('strong', entry.block.title),
      );
      const snippet = line('div', '', 'result-detail');
      snippet.append(
        document.createTextNode(match.sample.before),
        line('mark', match.sample.found),
        document.createTextNode(match.sample.after),
      );
      action.append(snippet);
      item.append(action);
      list.append(item);
    }
    byId('matches').replaceChildren(list);
  }

  save() {
    const anchor = this.actions.current();
    if (!anchor || !this.catalog) return;
    const label = byId('mark-label').value.trim() || this.catalog.find(anchor.key).block.title;
    const mark = this.marks.add(anchor, label);
    if (mark) {
      byId('mark-label').value = '';
      this.actions.notice('Saved reading mark · ' + mark.label);
    } else {
      this.actions.notice(this.marks.error || 'Could not save position', true);
    }
    this.showMarks();
  }

  showMarks() {
    if (!this.catalog) return;
    const records = this.marks.list(this.catalog);
    const available = records.filter(record => record.availability.ok).length;
    byId('marks-count').textContent = this.marks.error ||
      (available + ' available here · ' + records.length + ' saved on this browser');
    const list = document.createDocumentFragment();
    for (const record of records) {
      const item = document.createElement('li');
      item.className = 'mark-row';
      const restore = button(record.label, '', () => this.actions.restore(record));
      restore.disabled = !record.availability.ok;
      restore.title = record.availability.reason;
      const where = record.availability.ok
        ? this.catalog.titleFor(record.place.key) + ' · +' + Math.round(record.place.offset) + ' px'
        : record.availability.reason;
      const remove = button('Remove', 'remove-mark', () => {
        if (!this.marks.remove(record.id)) this.actions.notice(this.marks.error || 'Mark no longer exists', true);
        this.showMarks();
      });
      item.append(restore, line('small', where, 'result-detail'), remove);
      list.append(item);
    }
    byId('mark-list').replaceChildren(list);
  }
}
