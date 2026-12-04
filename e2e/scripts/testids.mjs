// Lists every data-testid the app driver uses: the contract for Antigravity (writes tests/TESTIDS.md).
import fs from 'fs';
const src = fs.readFileSync('tests/support/appDriver.ts', 'utf8');
const ids = new Set();
for (const m of src.matchAll(/(?:t|fill|click|text|inRow|getAttribute)\(\s*[`'"]([a-zA-Z0-9-${}.]+)[`'"]/g)) ids.add(m[1]);
for (const m of src.matchAll(/inRow\('([a-z-]+)',[^,]+,\s*'([a-z-]+)'\)/g)) { ids.add(m[1] + '-row'); ids.add(m[2]); }
const list = [...ids].filter((i) => !i.startsWith('/') && !/^(OWNER|CUSTOMER|PRIMO)/.test(i) && i !== '${list}-row' && !ids.has(i + '-row')).sort();
let md = '# data-testid contract\n\nThe wire tests drive the real app only through these `data-testid` values (from tests/support/appDriver.ts). Put each on the element it names. `${...}` stands for a value, e.g. `menu-item-${act}` → `menu-item-promos`.\n\n';
md += list.map((i) => '- `' + i + '`').join('\n') + '\n';
fs.writeFileSync('tests/TESTIDS.md', md);
console.log(list.length + ' test ids written to tests/TESTIDS.md');
