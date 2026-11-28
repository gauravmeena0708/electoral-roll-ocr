const fs = require('node:fs/promises');
const path = require('node:path');
const { convert } = require('./convert.cjs');
const { exportResult } = require('./exports.cjs');

async function main() {
  const [source, ...args] = process.argv.slice(2);
  if (!source || source === '--help') {
    console.log('Usage: npm run convert -- file.pdf --out exports/my-ward --title "My ward" --mode auto --language hin --columns 3 --first 1 --last 20');
    return;
  }
  const options = {}; let out = 'exports/ward-roll';
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].replace(/^--/, '');
    if (!args[i].startsWith('--') || !['out', 'title', 'mode', 'language', 'columns', 'first', 'last'].includes(key) || args[i + 1] == null) throw Error(`Invalid option ${args[i]}`);
    if (key === 'out') out = args[i + 1]; else options[key] = args[i + 1];
  }
  const result = await convert(await fs.readFile(source), options, p => console.log(p.message));
  await fs.mkdir(out, { recursive: true });
  for (const format of ['html', 'xlsx', 'csv', 'json', 'txt']) await fs.writeFile(path.join(out, `ward-roll.${format}`), exportResult(result, format).data);
  console.log(`Exported ${result.records.length} draft records from ${result.pages.length} pages to ${out}`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
