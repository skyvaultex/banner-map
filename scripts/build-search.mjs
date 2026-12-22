import benefitEvidence from './job-categorization/benefits.cjs';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = process.argv[2] || join(root, 'dist');
await mkdir(out, { recursive: true });
const loader = 'jobboardly-job-search-loader.js';
// Preserve the map, embeds and standalone preview at their existing public URLs.
for (const name of await readdir(root)) {
  if (name !== loader && /\.(html|svg|js|css)$/.test(name)) {
    await copyFile(join(root, name), join(out, name));
  }
}
let source = await readFile(join(root, loader), 'utf8');
for (const ext of ['js', 'css']) {
  const name = `job-search.${ext}`;
  let bytes = await readFile(join(root, name));
  if (ext === 'js') {
    const script = bytes.toString();
    const binding = '/* inline-benefits */ null';
    if (!script.includes(binding)) throw new Error('Missing benefit classifier binding');
    bytes = Buffer.from(script.replace(binding, () => String(benefitEvidence)));
    await writeFile(join(out, name), bytes);
  }
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 20);
  const asset = `job-search.${hash}.${ext}`;
  if (!source.includes(`'${name}'`)) throw new Error(`Missing loader reference to ${name}`);
  await writeFile(join(out, asset), bytes);
  source = source.replace(`'${name}'`, `'${asset}'`);
}
await writeFile(join(out, loader), source);
