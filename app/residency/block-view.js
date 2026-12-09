function element(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderTable(block) {
  const table = element('table', 'reading-table');
  const head = table.createTHead().insertRow();
  for (const label of block.columns) {
    const th = element('th', '', label);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const cells of block.rows) {
    const row = body.insertRow();
    for (const value of cells) {
      row.insertCell().textContent = value;
    }
  }
  table.setAttribute('aria-label', block.title);
  return table;
}

function renderProcedure(block) {
  const list = element('ol', 'procedure');
  for (const step of block.steps) {
    const item = element('li');
    item.append(
      element('strong', 'step-title', step.name),
      element('p', '', step.detail),
    );
    list.append(item);
  }
  return list;
}

function renderRecord(block, expanded, onExpand) {
  const wrap = element('div', 'field-note');
  const button = element('button', 'note-toggle');
  button.type = 'button';
  const body = element('div', 'note-body');
  body.id = 'note-' + block.id;
  button.setAttribute('aria-controls', body.id);
  function update(open) {
    body.replaceChildren();
    button.setAttribute('aria-expanded', String(open));
    button.textContent = (open ? 'Hide notes · ' : 'Read notes · ') + block.caption;
    body.hidden = !open;
    if (open) {
      for (const note of block.notes) {
        body.append(element('p', '', note));
      }
    }
  }
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    update(open);
    onExpand(block.id, open);
  });
  update(expanded);
  wrap.append(button, body);
  return wrap;
}

export function createBlock(entry, expanded, onExpand) {
  const { block, chapter } = entry;
  const article = element('article', 'reading');
  article.dataset.key = entry.key;
  article.dataset.kind = block.kind;
  article.setAttribute('aria-labelledby', 'title-' + entry.key);
  const card = element('div', 'reading-inner');
  const meta = element('header', 'reading-meta');
  meta.append(
    element('span', 'chapter-label', chapter.title),
    element('span', 'reading-kind', block.kind),
  );
  const heading = element('h2', 'reading-title', block.title);
  heading.id = 'title-' + entry.key;
  card.append(meta, heading);
  for (const text of block.paragraphs) {
    card.append(element('p', 'reading-text', text));
  }
  switch (block.kind) {
    case 'table':
      card.append(renderTable(block));
      break;
    case 'record':
      card.append(renderRecord(block, expanded, onExpand));
      break;
    case 'procedure':
      card.append(renderProcedure(block));
      break;
  }
  article.append(card);
  return article;
}

export function inspectReading(node, viewport) {
  const box = node.getBoundingClientRect();
  const frame = viewport.getBoundingClientRect();
  const top = box.top - frame.top - viewport.clientTop;
  const bottom = top + box.height;
  const visible = Math.max(0, Math.min(bottom, viewport.clientHeight) - Math.max(top, 0));
  return {
    key: node.dataset.key,
    kind: node.dataset.kind,
    top,
    height: box.height,
    visible,
    nodes: node.getElementsByTagName('*').length + 1,
  };
}
