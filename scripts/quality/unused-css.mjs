// CSS modules are checked by nothing else: finds classes no component uses, and used classes that do not exist.
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

const frontend = path.resolve(import.meta.dirname, '../../frontend');
const aliases = { '@/': 'apps/public/src/', '@admin/': 'apps/admin/src/', '@shared/': 'shared/' };
const find = (pattern) =>
  globSync(`{apps,shared}/**/${pattern}`, { cwd: frontend }).map((file) => path.join(frontend, file));

function definedClasses(file) {
  const css = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/:global\([^)]*\)/g, '')
    .replace(/\{[^{}]*\}/g, '{}');
  return new Set([...css.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map(([, name]) => name));
}

function resolveImport(from, target) {
  const alias = Object.keys(aliases).find((prefix) => target.startsWith(prefix));
  return alias
    ? path.join(frontend, aliases[alias], target.slice(alias.length))
    : path.resolve(path.dirname(from), target);
}

const unused = new Map(find('*.module.css').map((file) => [file, definedClasses(file)]));
const defined = new Map([...unused].map(([file, names]) => [file, new Set(names)]));
const problems = [];

for (const file of find('*.{ts,tsx}')) {
  const source = readFileSync(file, 'utf8');
  const text = source.replace(/^import .*$/gm, '');
  for (const [, name, target] of source.matchAll(/import (\w+) from '([^']+\.module\.css)'/g)) {
    const css = resolveImport(file, target);
    for (const [, used] of text.matchAll(new RegExp(`\\b${name}\\.([\\w]+)`, 'g'))) {
      if (!defined.get(css)?.has(used))
        problems.push(`${path.relative(frontend, file)}: ${name}.${used} does not exist`);
      unused.get(css)?.delete(used);
    }
  }
}
for (const [file, names] of unused) {
  for (const name of names) problems.push(`${path.relative(frontend, file)}: .${name} is not used`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
