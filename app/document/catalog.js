export function* passages(block) {
  yield { field: 'title', text: block.title };
  for (const text of block.paragraphs) {
    yield { field: 'body', text };
  }
  switch (block.kind) {
    case 'record':
      yield { field: 'caption', text: block.caption };
      for (const text of block.notes) {
        yield { field: 'note', text };
      }
      break;
    case 'procedure':
      for (const step of block.steps) {
        yield { field: 'step', text: step.name };
        yield { field: 'detail', text: step.detail };
      }
      break;
    case 'table':
      yield { field: 'columns', text: block.columns.join(' · ') };
      for (const row of block.rows) {
        yield { field: 'row', text: row.join(' · ') };
      }
      break;
  }
}

export class Catalog {
  constructor(manual) {
    this.manual = manual;
    this.entries = [];
    this.byKey = new Map();
    this.chapters = [];
    this.byChapter = new Map();
    this.counts = { essay: 0, table: 0, procedure: 0, record: 0 };
    for (const section of manual.chapters) {
      const chapter = {
        id: section.id,
        title: section.title,
        description: section.description,
        start: this.entries.length,
        end: this.entries.length + section.blocks.length,
        ordinal: this.chapters.length + 1,
      };
      this.chapters.push(chapter);
      this.byChapter.set(chapter.id, chapter);
      for (const block of section.blocks) {
        const entry = {
          block,
          chapter,
          key: block.id,
          index: this.entries.length,
          number: this.entries.length - chapter.start + 1,
        };
        this.entries.push(entry);
        this.byKey.set(entry.key, entry);
        this.counts[block.kind]++;
      }
    }
  }

  get size() {
    return this.entries.length;
  }

  get identity() {
    return { manual: this.manual.id, edition: this.manual.edition };
  }

  at(index) {
    return this.entries[index] ?? null;
  }

  find(key) {
    return this.byKey.get(key) ?? null;
  }

  chapterStart(id) {
    const chapter = this.byChapter.get(id);
    return chapter ? this.at(chapter.start) : null;
  }

  titleFor(key) {
    const entry = this.find(key);
    if (!entry) return 'Unknown reading';
    return entry.chapter.title + ' / ' + entry.block.title;
  }

  stations(count) {
    const size = Math.min(this.size, Math.max(1, Math.floor(count)));
    const result = [];
    for (let i = 0; i < size; i++) {
      const ratio = size > 1 ? i / (size - 1) : 0;
      const index = Math.round(ratio * (this.size - 1));
      result.push(this.at(index).key);
    }
    return result;
  }
}

function excerpt(text, query) {
  const offset = text.toLowerCase().indexOf(query);
  if (offset < 0) return null;
  const start = Math.max(0, offset - 26);
  const end = Math.min(text.length, offset + query.length + 48);
  return {
    before: (start ? '…' : '') + text.slice(start, offset),
    found: text.slice(offset, offset + query.length),
    after: text.slice(offset + query.length, end) + (end < text.length ? '…' : ''),
  };
}

export function searchCatalog(catalog, raw, { kind = '', chapter = '', limit = 40 } = {}) {
  const query = raw.trim().toLowerCase();
  const matches = [];
  let total = 0;
  if (!query) return { matches, total };
  for (const entry of catalog.entries) {
    if (kind && entry.block.kind !== kind) continue;
    if (chapter && entry.chapter.id !== chapter) continue;
    for (const passage of passages(entry.block)) {
      const sample = excerpt(passage.text, query);
      if (!sample) continue;
      total++;
      if (matches.length < limit) {
        matches.push({ key: entry.key, field: passage.field, sample });
      }
      break;
    }
  }
  return { matches, total };
}
