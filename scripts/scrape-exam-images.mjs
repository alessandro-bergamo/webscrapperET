import { load } from 'cheerio';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile, rename, access } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const hosts = new Set(['www.examtopics.com', 'examtopics.com']);

function sourceUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (url.protocol === 'https:' && hosts.has(url.host) && !url.username && !url.password) return url;
  } catch { /* Ignora riferimenti non validi. */ }
}

export function extractExamImages(html, pageUrl) {
  const $ = load(html);
  const questionImages = new Set();
  const answerImages = new Set();
  const answers = '.question-answer, .answer-description, .correct-answer, .answer-section';
  $(`.card-text img, .question-body img, .question-choices-container img, ${answers.split(', ').map((selector) => selector + ' img').join(', ')}`).each((_, img) => {
    if ($(img).closest('.discussion-container, .comment-container').length) return;
    const url = ['data-src', 'data-original', 'src']
      .map((attr) => $(img).attr(attr))
      .filter(Boolean)
      .map((value) => sourceUrl(value, pageUrl))
      .find((candidate) => candidate && /^\/assets\/media\/exam-media\/.+\.(png|jpe?g|gif|webp)$/i.test(candidate.pathname));
    if (!url) return;
    url.hash = '';
    url.search = '';
    ($(img).closest(answers).length ? answerImages : questionImages).add(url.href);
  });
  return {
    questionImages: [...questionImages].filter((url) => !answerImages.has(url)),
    answerImages: [...answerImages],
  };
}

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function download(url) {
  const extension = extname(new URL(url).pathname).toLowerCase();
  const name = `${createHash('sha1').update(url).digest('hex').slice(0, 18)}${extension}`;
  const path = resolve('public/exam-images', name);
  try {
    await access(path);
  } catch {
    const response = await get(url);
    if (!/^image\/(png|jpeg|gif|webp)\b/i.test(response.headers.get('content-type') || '')) {
      throw new Error('La fonte non ha restituito un’immagine supportata');
    }
    const temporary = `${path}.${process.pid}.part`;
    await writeFile(temporary, Buffer.from(await response.arrayBuffer()));
    await rename(temporary, path);
  }
  return `/exam-images/${name}`;
}

async function main() {
  const [catalogArg = 'public/questions.json', ...ids] = process.argv.slice(2);
  const catalog = resolve(catalogArg);
  const data = JSON.parse(await readFile(catalog, 'utf8'));
  const selected = data.questions.filter(({ id }) => !ids.length || ids.includes(id));
  if (!selected.length) throw new Error('Nessuna domanda corrisponde agli ID indicati.');
  await mkdir('public/exam-images', { recursive: true });
  let updated = 0;
  let failed = 0;
  for (const question of selected) {
    const page = sourceUrl(question.url);
    if (!page || !/^\/discussions\/[^/]+\/view\//.test(page.pathname)) continue;
    try {
      const images = extractExamImages(await (await get(page)).text(), page);
      const downloads = {};
      for (const kind of ['questionImages', 'answerImages']) {
        downloads[kind] = [];
        for (const url of images[kind]) downloads[kind].push(await download(url));
      }
      const answerImages = [...new Set([...(question.answerImages ?? []), ...downloads.answerImages])];
      question.answerImages = answerImages;
      question.questionImages = [...new Set([...(question.questionImages ?? []), ...downloads.questionImages])]
        .filter((image) => !answerImages.includes(image));
      if (downloads.questionImages.length || downloads.answerImages.length) updated++;
    } catch (error) {
      failed++;
      console.warn(`${question.id}: ${error.message}`);
      // Interrompi in caso di limitazione esplicita da parte della fonte.
      if (/^HTTP (403|429)$/.test(error.message)) break;
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  if (updated) {
    const temporary = `${catalog}.${process.pid}.part`;
    await writeFile(temporary, JSON.stringify(data));
    await rename(temporary, catalog);
  }
  console.log(`Domande con immagini recuperate: ${updated}. Errori: ${failed}.`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
