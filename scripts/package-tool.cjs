// Build a portable application archive without copying research data or scripts.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ward-studio-release-'));
try {
  for (const dir of ['src', 'web','browser']) fs.cpSync(path.join(root, dir), path.join(stage, dir), { recursive: true });
  fs.mkdirSync(path.join(stage,'scripts'));
  for(const file of ['build-pages.cjs','preview-pages.cjs'])fs.copyFileSync(path.join(root,'scripts',file),path.join(stage,'scripts',file));
  fs.mkdirSync(path.join(stage, 'tests'));
  const tests = fs.readdirSync(path.join(root,'tests')).filter(file => /^ward-.*\.test\.cjs$/.test(file));
  for (const file of tests) fs.copyFileSync(path.join(root,'tests',file),path.join(stage,'tests',file));
  fs.copyFileSync(path.join(root, 'README.md'), path.join(stage, 'README.md'));
  const source = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const manifest = Object.fromEntries(['name', 'version', 'description', 'engines', 'dependencies','devDependencies'].map(key => [key, source[key]]));
  manifest.scripts = { start: source.scripts.start, convert: source.scripts.convert, test: source.scripts.test,
    'build:pages':source.scripts['build:pages'],'preview:pages':source.scripts['preview:pages'],release: 'npm pack' };
  manifest.files = ['src/', 'web/','browser/','scripts/', ...tests.map(file=>`tests/${file}`), 'README.md'];
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npm, ['pack', '--ignore-scripts', '--pack-destination', root, '--cache', path.join(stage, 'npm-cache')],
    { cwd: stage, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally { fs.rmSync(stage, { recursive: true, force: true }); }
