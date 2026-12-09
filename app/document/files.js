import { parseManual, ManualError } from './parse.js';
import { Catalog } from './catalog.js';

const maximumBytes = 24 * 1024 * 1024;

function decodeManual(text, name) {
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(name + ' is not valid JSON · ' + error.message);
  }
  try {
    return new Catalog(parseManual(raw));
  } catch (error) {
    if (error instanceof ManualError) throw new Error(name + ' · ' + error.message);
    throw error;
  }
}

export class ManualLoader {
  constructor() {
    this.generation = 0;
    this.controller = null;
  }

  begin() {
    this.controller?.abort();
    this.generation++;
    this.controller = new AbortController();
    return { generation: this.generation, signal: this.controller.signal };
  }

  accept(attempt, text, name) {
    if (attempt.generation !== this.generation) return null;
    if (text.length > maximumBytes) throw new Error('Manual exceeds local import limit');
    return decodeManual(text, name);
  }

  async bundled(url) {
    const attempt = this.begin();
    const response = await fetch(url, { signal: attempt.signal });
    if (!response.ok) throw new Error('Sample manual returned HTTP ' + response.status);
    const text = await response.text();
    return this.accept(attempt, text, 'Bundled manual');
  }

  async file(file) {
    const attempt = this.begin();
    if (file.size > maximumBytes) {
      throw new Error('Choose a manual smaller than 24 MiB');
    }
    const text = await file.text();
    return this.accept(attempt, text, file.name);
  }
}
