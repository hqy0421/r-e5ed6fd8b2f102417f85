const limits = Object.freeze({
  chapters: 300,
  blocks: 30000,
  text: 32000,
  rows: 4000,
  cells: 16,
  paragraphs: 200,
  steps: 120,
});

export class ManualError extends Error {
  constructor(path, reason) {
    super(path + ' · ' + reason);
    this.name = 'ManualError';
    this.path = path;
  }
}

function object(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ManualError(path, 'an object is required');
  }
  return value;
}

function list(value, path, max, min = 1) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new ManualError(path, 'expected ' + min + ' to ' + max + ' entries');
  }
  return value;
}

function string(value, path, max = limits.text) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new ManualError(path, 'missing or oversized text');
  }
  return value.trim();
}

function key(value, path) {
  const result = string(value, path, 100);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(result)) {
    throw new ManualError(path, 'use a letter or digit followed by letters, digits, dots, dashes or underscores');
  }
  return result;
}

function strings(value, path, max, min = 1) {
  return list(value, path, max, min).map((item, i) => string(item, path + '[' + i + ']'));
}

function readRows(raw, path, width) {
  return list(raw, path, limits.rows).map((row, i) => {
    const rowPath = path + '[' + i + ']';
    return strings(row, rowPath, width, width);
  });
}

function readSteps(raw, path) {
  return list(raw, path, limits.steps).map((step, i) => {
    const stepPath = path + '[' + i + ']';
    object(step, stepPath);
    return {
      name: string(step.name, stepPath + '.name', 200),
      detail: string(step.detail, stepPath + '.detail'),
    };
  });
}

function parseBlock(value, path, seen) {
  object(value, path);
  const id = key(value.id, path + '.id');
  if (seen.has(id)) {
    throw new ManualError(path + '.id', 'duplicate block ' + id);
  }
  seen.add(id);
  const block = {
    id,
    title: string(value.title, path + '.title', 300),
    kind: key(value.kind, path + '.kind'),
    paragraphs: strings(value.paragraphs ?? [], path + '.paragraphs', limits.paragraphs, 0),
  };
  switch (block.kind) {
    case 'essay':
      if (block.paragraphs.length === 0) {
        throw new ManualError(path + '.paragraphs', 'a reading needs a paragraph');
      }
      break;
    case 'record':
      block.caption = string(value.caption, path + '.caption', 300);
      block.notes = strings(value.notes, path + '.notes', limits.paragraphs);
      break;
    case 'table':
      block.columns = strings(value.columns, path + '.columns', limits.cells);
      block.rows = readRows(value.rows, path + '.rows', block.columns.length);
      break;
    case 'procedure':
      block.steps = readSteps(value.steps, path + '.steps');
      break;
    default:
      throw new ManualError(path + '.kind', 'unknown block kind ' + block.kind);
  }
  return block;
}

export function parseManual(raw) {
  object(raw, 'manual');
  if (raw.format !== 1) {
    throw new ManualError('format', 'expected field manual format 1');
  }
  const id = key(raw.id, 'id');
  const edition = key(raw.edition, 'edition');
  const title = string(raw.title, 'title', 300);
  const sections = list(raw.chapters, 'chapters', limits.chapters);
  const chapterIds = new Set();
  const blockIds = new Set();
  const chapters = sections.map((section, index) => {
    const path = 'chapters[' + index + ']';
    object(section, path);
    const chapterId = key(section.id, path + '.id');
    if (chapterIds.has(chapterId)) {
      throw new ManualError(path + '.id', 'duplicate chapter ' + chapterId);
    }
    chapterIds.add(chapterId);
    const blocks = list(section.blocks, path + '.blocks', limits.blocks);
    if (blocks.length + blockIds.size > limits.blocks) {
      throw new ManualError('chapters', 'manual exceeds the block limit');
    }
    return {
      id: chapterId,
      title: string(section.title, path + '.title', 300),
      description: string(section.description, path + '.description'),
      blocks: blocks.map((item, i) => parseBlock(item, path + '.blocks[' + i + ']', blockIds)),
    };
  });
  return { format: 1, id, edition, title, chapters };
}
