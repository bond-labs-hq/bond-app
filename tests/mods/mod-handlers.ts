// Exercise the shipped handlers without a running core. The mod imports are supplied
// by the caller so the real models can run against an isolated window and API.
import fs from 'node:fs';
import path from 'node:path';

export function loadView(name: string, imports: Record<string, unknown>) {
  const source = fs.readFileSync(path.join(import.meta.dirname, '../../defaults/mods', name, 'main.js'), 'utf8');
  const view = /export default class (\w+) extends View/.exec(source)![1];
  const body = source.replace(/^import \{[^}]*\} from "[^"]+";$/gm, '')
    .replace(/^export (default )?/gm, '');
  const bindings = { View: class {}, hubNewMethods: {}, mapMethods: {}, ...imports };
  return new Function(...Object.keys(bindings), body + '\nreturn new ' + view + '();')(...Object.values(bindings));
}
