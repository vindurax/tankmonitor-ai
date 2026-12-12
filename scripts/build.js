'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = path.join(root, 'src');
const files = fs.readdirSync(source).filter(s => s.endsWith('.gs')).sort();
const combined = '// Tankmonitor · GENERATED from src/ · npm run build\n' + files.map(f => '\n// ----- ' + f + ' -----\n' + fs.readFileSync(path.join(source, f), 'utf8').trim() + '\n').join('');
if (require.main === module) {
  const out = path.join(root, 'dist', 'Tankmonitor.gs');
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(out, 'utf8') !== combined) throw Error('Run npm run build and commit dist/Tankmonitor.gs');
  } else {
    fs.mkdirSync(path.dirname(out), {
      recursive: true
    });
    fs.writeFileSync(out, combined);
  }
  console.log(files.length + ' modules · ' + Buffer.byteLength(combined) + ' bytes');
}
module.exports = {
  combined,
  files
};
