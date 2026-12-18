// Run each suite with its own offline data. Older HTTP tests expect port 3000.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const root = path.resolve(__dirname, '..');
const standalone = new Set([
  'e2e_api', 'photo_and_email_unique', 'step12_unlocks', 'step4_payment', 'step5_dashboard',
  'verify_dashboard_payment_and_pincode', 'verify_five_requirements',
  'verify_question_bank_and_past_field_work', 'volunteer_registration_enhancements'
]);

async function main() {
  const work = fs.mkdtempSync(path.join(root, 'client/node_modules/tnv-test-'));
  try {
    for (const name of ['scripts/test.js', 'client/src', 'client/package.json', 'client/index.html', 'server']) {
      fs.cpSync(path.join(root, name), path.join(work, name), {
        recursive: true,
        filter: file => !['node_modules', '.bonsai', '.env', 'certificate_templates.json'].includes(path.basename(file))
      });
    }
    const files = fs.readdirSync(path.join(work, 'server/test')).filter(f => f.endsWith('.test.js') && f !== 'verify_all_donation_features.test.js');
    for (const file of files) {
      const tmp = fs.mkdtempSync(path.join(work, 'data-'));
      const env = { ...process.env, TMP: tmp, TEMP: tmp, TMPDIR: tmp, NODE_ENV: 'test' };
      for (const key of Object.keys(env)) {
        if (/^(SUPABASE|VERCEL|SMTP|RESEND|ZOHO|ZEPTO|ADMIN_PASSWORD|AADHAAR|MAIL_|EMAIL_)/i.test(key)) delete env[key];
      }
      const args = ['server/test/' + file];
      if (standalone.has(path.basename(file, '.test.js'))) args.unshift('scripts/test.js');
      try {
        await run(process.execPath, args, { cwd: work, env, timeout: 60000 });
        console.log('PASS', file);
      } catch (err) {
        console.error('FAIL', file, err.stdout, err.stderr || err.message);
        process.exitCode = 1;
      }
    }
    if (!process.exitCode) console.log(files.length + ' suites passed');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[2]) {
  const server = http.createServer(require('../server/server.js'));
  server.listen(3000, '127.0.0.1', async () => {
    try {
      const { stdout } = await run(process.execPath, [process.argv[2]], { timeout: 50000 });
      console.log(stdout);
    } catch (err) {
      console.error(err.stdout, err.stderr || err.message);
      process.exitCode = 1;
    } finally {
      server.close();
    }
  });
} else {
  main().catch(err => { console.error(err); process.exitCode = 1; });
}
