import { access, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, extname, join, resolve } from 'node:path';

if (!process.argv[2]) throw new Error('Uso: npm run sync-images -- <cartella-cache-json>');
const cacheDirectory = resolve(process.argv[2]);
const destination = resolve(process.argv[3] || 'public/exam-images');
const manifestPath = resolve(process.argv[4] || 'public/exam-images/manifest.json');
const files = (await readdir(cacheDirectory)).filter((name) => /_\d+\.json$/i.test(name));
if (!files.length) throw new Error('Nessun file cache <esame>_<numero>.json nella cartella indicata.');
const urls = new Set();

for (const file of files) {
  const payload = JSON.parse(await readFile(join(cacheDirectory, file), 'utf8'));
  for (const question of payload.pageProps?.questions || []) {
    for (const url of [...(question.question_images || []), ...(question.answer_images || [])]) {
      if (/^https:\/\/(?:www\.)?examtopics\.com\/assets\/media\/exam-media\/.+\.(png|jpe?g|gif|webp)$/i.test(url)) urls.add(url);
    }
  }
}

await mkdir(dirname(manifestPath), { recursive: true });
await mkdir(destination, { recursive: true });
const manifest = JSON.parse(await readFile(manifestPath, 'utf8').catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return '{}';
}));
const jobs = [...urls].map((url) => {
  const pathname = new URL(url).pathname;
  const extension = extname(pathname).toLowerCase() || '.png';
  const filename = `${createHash('sha1').update(url).digest('hex').slice(0, 18)}${extension}`;
  manifest[url] = `/exam-images/${filename}`;
  return { url, filename };
});

let cursor = 0;
async function worker() {
  while (cursor < jobs.length) {
    const { url, filename } = jobs[cursor++];
    const target = join(destination, filename);
    try { await access(target); continue; } catch { /* Scarica solo gli asset mancanti. */ }
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    if (!/^image\/(png|jpeg|gif|webp)\b/i.test(response.headers.get('content-type') || '')) throw new Error(`Immagine non valida: ${url}`);
    const temporary = `${target}.part`;
    await writeFile(temporary, Buffer.from(await response.arrayBuffer()));
    await rename(temporary, target);
  }
}

await Promise.all(Array.from({ length: 8 }, worker));
await writeFile(manifestPath, JSON.stringify(manifest));
console.log(`Synchronized ${jobs.length} exam images`);
