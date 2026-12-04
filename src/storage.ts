import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DATA_DIR = resolve(process.cwd(), 'data');

/** Petit stockage JSON persistant (écriture atomique), suffisant pour un bot mono-serveur. */
export class JsonStore<T extends object> {
  private readonly path: string;
  private data: T;

  constructor(file: string, defaults: T) {
    mkdirSync(DATA_DIR, { recursive: true });
    this.path = resolve(DATA_DIR, file);
    if (existsSync(this.path)) {
      const saved = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<T>;
      this.data = { ...defaults, ...saved };
    } else {
      this.data = defaults;
      this.save();
    }
  }

  get(): T {
    return this.data;
  }

  update(mutator: (data: T) => void): T {
    mutator(this.data);
    this.save();
    return this.data;
  }

  private save(): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.path);
  }
}
