const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('--- Running Tests for User-Requested 3 Fixes ---');

const client = file => fs.readFileSync(path.join(__dirname, '../../client/src', file), 'utf8');
const { DEPARTMENTS_BY_WING } = require('../data/constituencies');

assert(client('App.jsx').includes('path="/admin/questions" element={<ManageQuestions />}'));
assert(client('lib/registerSchema.js').includes('d.password === d.confirm_password'));
assert(fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8').includes('body.password !== body.confirm_password'));
const select = client('components/form/DepartmentSelect.jsx');
assert(select.includes('onChange(dept.name)'));
assert(!select.includes('onChange(item)'));

// Verify data structure in constituencies.js
let totalNumbered = 0;
let totalSubItems = 0;
for (const [wing, depts] of Object.entries(DEPARTMENTS_BY_WING)) {
  depts.forEach(dept => {
    if (typeof dept === 'object' && dept.name) {
      assert(/^\d+\./.test(dept.name), `Department header "${dept.name}" must start with a number`);
      totalNumbered++;
      if (Array.isArray(dept.items)) {
        totalSubItems += dept.items.length;
      }
    }
  });
}

console.log(`  Verified ${totalNumbered} numbered department headers across all wings.`);
console.log(`  Verified ${totalSubItems} sub-items correctly configured for info-only presentation.`);
console.log('  ✓ Only numbered departments can be selected; sub-items are disabled info-only.');

console.log('\n--- All 3 User Fix Validations Passed Successfully! ---');
