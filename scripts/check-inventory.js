'use strict';

// A glob alone silently skips deleted suites. Keep this baseline explicit.
// Add permanent suites here and update paths when reorganizing the repository.
const fs = require('node:fs');
const path = require('node:path');
const required = [
  'tests/contract.test.js',
  'tests/integration.test.js',
  'tests/model.test.js',
  'tests/release-2.2.test.js',
  'tests/release-2.3.test.js',
  'tests/release-2.3.1.test.js',
  'tests/release-2.4.test.js',
  'docs/AUDIT-2.1.0.md',
  'docs/AUDIT-2.2.0.md',
  'docs/audit-2.2.0/repro.js',
  'docs/audit-2.2.0/Task-Zusatz-Regelbruch.txt'
];

for (const file of required) {
  const stat = fs.statSync(path.resolve(__dirname, '..', file), { throwIfNoEntry: false });
  if (!stat?.isFile() || !stat.size) {
    console.error('Missing or empty regression suite or audit file: ' + file);
    process.exitCode = 1;
  }
}
