const storageKey = 'virtual-residency.reading-marks.v1';
const maximum = 160;

function cleanPlace(value) {
  if (!value || typeof value !== 'object') return null;
  const place = {};
  for (const name of ['manual', 'edition', 'key']) {
    if (typeof value[name] !== 'string' || value[name].length > 100 || !value[name]) return null;
    place[name] = value[name];
  }
  if (!Number.isFinite(value.offset) || value.offset < 0) return null;
  place.offset = value.offset;
  return place;
}

function decode(raw) {
  if (!raw) return [];
  const envelope = JSON.parse(raw);
  if (envelope.version !== 1 || !Array.isArray(envelope.marks)) {
    throw new Error('Unrecognized reading-mark file');
  }
  const result = [];
  const ids = new Set();
  for (const mark of envelope.marks) {
    if (result.length >= maximum) break;
    const place = cleanPlace(mark?.place);
    if (!place || typeof mark.id !== 'string' || ids.has(mark.id)) continue;
    if (typeof mark.label !== 'string' || !Number.isFinite(mark.created)) continue;
    result.push({
      id: mark.id,
      label: mark.label.slice(0, 150),
      place,
      created: mark.created,
    });
    ids.add(mark.id);
  }
  return result;
}

export function markEligibility(mark, catalog) {
  if (mark.place.manual !== catalog.manual.id) {
    return { ok: false, reason: 'Open the original manual' };
  }
  if (mark.place.edition !== catalog.manual.edition) {
    return { ok: false, reason: 'Open edition ' + mark.place.edition };
  }
  if (!catalog.find(mark.place.key)) {
    return { ok: false, reason: 'Reading removed from this edition' };
  }
  return { ok: true, reason: 'Return to saved position' };
}

export class ReadingMarks {
  constructor(storage) {
    this.storage = storage;
    this.marks = [];
    this.error = '';
    this.reload();
  }

  reload() {
    try {
      this.marks = decode(this.storage.getItem(storageKey));
      this.error = '';
    } catch (error) {
      this.error = error.message;
    }
  }

  change(operation) {
    try {
      const current = decode(this.storage.getItem(storageKey));
      const next = operation(current);
      if (!next) return false;
      this.storage.setItem(storageKey, JSON.stringify({ version: 1, marks: next }));
      this.marks = next;
      this.error = '';
      return true;
    } catch (error) {
      this.error = error.message;
      return false;
    }
  }

  add(anchor, label) {
    const place = cleanPlace(anchor);
    if (!place || !label.trim()) return null;
    const mark = {
      id: crypto.randomUUID(),
      created: Date.now(),
      label: label.trim().slice(0, 150),
      place,
    };
    const saved = this.change(current => [mark, ...current].slice(0, maximum));
    return saved ? mark : null;
  }

  remove(id) {
    return this.change(current => {
      const remaining = current.filter(mark => mark.id !== id);
      return remaining.length === current.length ? null : remaining;
    });
  }

  list(catalog) {
    return this.marks.map(mark => ({
      ...mark,
      place: { ...mark.place },
      availability: markEligibility(mark, catalog),
    }));
  }
}
