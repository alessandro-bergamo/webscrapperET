import { execFileSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

if (!process.argv[2]) throw new Error('Uso: node scripts/export-source.mjs <nuova-cartella>');
const destination = resolve(process.argv[2]);
const files = execFileSync('git', ['-c', `safe.directory=${process.cwd().replaceAll('\\', '/')}`, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0');
const sourceDirs = /^(app|components|hooks|lib|scripts)\//;
const rootFiles = new Set([
  '.gitignore', '.oxfmtrc.json', '.oxlintrc.json', 'README.md', 'components.json',
  'next.config.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
  'public/favicon.svg', 'public/questions.demo.json',
]);
await mkdir(destination);
for (const file of new Set(files)) {
  if (!rootFiles.has(file) && !sourceDirs.test(file)) continue;
  const target = join(destination, file);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(file, target);
}
console.log(`Sorgenti esportati in ${destination}`);
