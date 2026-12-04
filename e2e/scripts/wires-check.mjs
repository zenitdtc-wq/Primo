// Fails when a wire in seed/wiring.json has no test in tests/wires/.
import fs from 'fs';
const file = ['../seed/wiring.json', 'seed/wiring.json'].find((f) => fs.existsSync(f));
const wires = JSON.parse(fs.readFileSync(file, 'utf8')).wires.map((w) => w.id);
const src = fs.readdirSync('tests/wires').filter((f) => f.endsWith('.ts')).map((f) => fs.readFileSync('tests/wires/' + f, 'utf8')).join('\n');
const has = new Set([...src.matchAll(/wire\('(W\d+)'\)/g)].map((m) => m[1]).concat([...src.matchAll(/'(W\d+)'/g)].map((m) => m[1])));
const missing = wires.filter((id) => !has.has(id));
if (missing.length) { console.error('Wires without a test:', missing.join(', ')); process.exit(1); }
console.log(`All ${wires.length} wires have a test.`);
