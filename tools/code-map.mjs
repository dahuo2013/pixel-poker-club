// The offline map owns the bilingual descriptions. Only the source-lines block is generated.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.join(root, 'art-previews', 'code-map.html');
const html = readFileSync(target, 'utf8');
const data = JSON.parse(html.match(/<script id="map-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const files = new Map();
const locations = {};

for (const [, , entries] of data.sections) {
  for (const [file, zh, en] of entries) {
    const name = path.basename(file);
    if (!zh || !en || files.has(name)) throw new Error(`Missing description or duplicate file name: ${file}`);
    const text = readFileSync(path.join(root, file), 'utf8');
    const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
    files.set(name, { file, lines });
    locations[name] = { lines: lines.length };
  }
}

// Catch additions as well as stale paths. Generated art and retired source snapshots are not runtime code.
const indexed = new Set([...files.values()].map(entry => entry.file));
for (const folder of ['backend', 'public', 'tests', 'e2e', 'shared', 'tools']) {
  for (const file of readdirSync(path.join(root, folder), { recursive: true })) {
    const key = `${folder}/${file.split(path.sep).join('/')}`;
    if (key.startsWith('public/assets/') || !/\.(py|mjs|css|html|ps1|json)$/.test(key)) continue;
    if (!indexed.has(key)) throw new Error(`Add a bilingual map-data entry for ${key}`);
  }
}

function definition(name, symbol) {
  const source = files.get(name);
  if (!source) throw new Error(`Unmapped source: ${name}`);
  const [method, owner] = symbol.split('.').reverse();
  const pattern = name.endsWith('.py') ? new RegExp(`^\\s*(?:async )?def ${method}\\(`)
    : name.endsWith('.json') ? new RegExp(`^  "${method}":`)
    : owner ? new RegExp(`^  (?:async )?${method}\\(`)
    : new RegExp(`^\\s*(?:export )?(?:async )?function ${method}\\(`);
  let currentClass;
  const line = source.lines.findIndex(text => {
    const match = text.match(/^(?:export )?class (\w+)/);
    if (match) currentClass = match[1];
    return (!owner || currentClass === owner) && pattern.test(text);
  });
  if (line < 0) throw new Error(`Missing definition: ${source.file} → ${symbol}`);
  return line + 1;
}

for (const [[zh, en], test, steps] of data.flows) {
  if (!zh || !en || !files.has(test)) throw new Error(`Incomplete flow: ${en || zh}, ${test}`);
  for (const [name, symbol, titleZh, titleEn, detailZh, detailEn] of steps) {
    if (!titleZh || !titleEn || !detailZh || !detailEn) throw new Error(`Missing translation: ${symbol}`);
    const line = definition(name, symbol);
    locations[name][symbol] = line;
  }
}

const block = /(<script id="source-lines" type="application\/json">)([\s\S]*?)(<\/script>)/;
const previous = JSON.parse(html.match(block)[2]);
if (process.argv.includes('--write')) {
  const entries = Object.entries(locations).map(([name, info]) => `  "${name}": ${JSON.stringify(info)}`);
  const nl = html.includes('\r\n') ? '\r\n' : '\n';
  const updated = html.replace(block, `$1${nl}{${nl}${entries.join(',' + nl)}${nl}}${nl}$3`);
  if (updated !== html) writeFileSync(target, updated);
} else {
  const names = new Set([...Object.keys(previous), ...Object.keys(locations)]);
  const stale = [...names].filter(name => JSON.stringify(previous[name]) !== JSON.stringify(locations[name]));
  if (stale.length) throw new Error(`Outdated map: ${stale.join(', ')}. Run node tools\\code-map.mjs --write`);
}
console.log(`Code map: ${files.size} files, ${data.flows.length} bilingual flows.`);
