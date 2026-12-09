import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';

if (!process.argv[2]) throw new Error('Uso: npm run prepare-data -- <export.md> [output.json] [cache-json]');
const source = resolve(process.argv[2]);
const destination = resolve(process.argv[3] || 'public/questions.json');
const cacheDirectory = process.argv[4] && resolve(process.argv[4]);
const imageManifestPath = resolve(process.argv[5] || 'public/exam-images/manifest.json');
const markdown = await readFile(source, 'utf8');
const imageManifest = JSON.parse(await readFile(imageManifestPath, 'utf8').catch(() => '{}'));
const cachedByUrl = new Map();
for (const file of (cacheDirectory ? await readdir(cacheDirectory) : []).filter((name) => /_\d+\.json$/i.test(name))) {
  const payload = JSON.parse(await readFile(join(cacheDirectory, file), 'utf8'));
  for (const question of payload.pageProps?.questions || []) cachedByUrl.set(question.url?.replace(/\/$/, ''), question);
}

const clean = (value = '') => value
  .replace(/\u00a0/g, ' ')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

function inferAnswerFromComments(comments, options) {
  const allowed = new Set(options.map((option) => option.key));
  const scores = new Map();
  const add = (candidate, weight) => {
    const normalized = candidate.toUpperCase().replace(/[^A-H]/g, '').split('').sort().join('');
    if (!normalized || (allowed.size > 0 && ![...normalized].every((key) => allowed.has(key)))) return;
    scores.set(normalized, (scores.get(normalized) || 0) + weight);
  };
  const patterns = [
    [/Selected Answer:\s*([A-H]{1,5})/gi, 5],
    [/(?:correct answers?|answers?)\s*(?:is|are|should be|:)\s*([A-H]{1,5})\b/gi, 3],
    [/\b([A-H]{1,5})\s+(?:is|are|seems?)\s+correct\b/gi, 2],
    [/\b(?:I (?:think|choose|chose|go with)|should be)\s+([A-H]{1,5})\b/gi, 1],
  ];
  for (const [pattern, weight] of patterns) {
    let match;
    while ((match = pattern.exec(comments))) add(match[1], weight);
  }
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  if (!ranked.length || ranked[0][1] < 3) return null;
  const lead = ranked[0][1] - (ranked[1]?.[1] || 0);
  return {
    answer: ranked[0][0],
    confidence: ranked[0][1] >= 15 && lead >= 6 ? 'alta' : ranked[0][1] >= 7 && lead >= 2 ? 'media' : 'bassa',
    signals: ranked[0][1],
  };
}

function extractDiscussionItems(comments) {
  const items = [];
  const votePattern = /\s+upvoted\s+(\d+)\s+times?\s*/gi;
  let cursor = 0;
  let match;
  while ((match = votePattern.exec(comments))) {
    const raw = comments.slice(cursor, match.index);
    cursor = votePattern.lastIndex;
    items.push({ raw, upvotes: Number(match[1]) });
  }
  const tail = comments.slice(cursor).replace(/Load full discussion\.*/i, '');
  if (tail.trim()) items.push({ raw: tail, upvotes: 0 });

  const seen = new Set();
  return items.map(({ raw, upvotes }) => {
    const original = clean(raw.replace(/(?:\.\.\.\s*)+/g, ' '));
    const metadata = original.match(/^(.+?)\s+(?:Highly Voted\s+)?(?:Most Recent\s+)?\d+\s+(?:years?|months?|weeks?|days?|hours?|minutes?)(?:,\s*\d+\s+(?:years?|months?|weeks?|days?|hours?|minutes?))?\s+ago\s+/i);
    const author = clean(metadata?.[1] || 'Community');
    const text = clean(metadata ? original.slice(metadata[0].length) : original);
    const selected = text.match(/Selected Answer:\s*([A-H]{1,5})/i)?.[1]?.toUpperCase() || '';
    const featured = /Highly Voted/i.test(original);
    const recent = /Most Recent/i.test(original);
    const score = upvotes + (selected ? 8 : 0) + (featured ? 5 : 0) + (text.length > 180 ? 3 : text.length > 90 ? 1 : 0);
    return { author, text, upvotes, selectedAnswer: selected, featured, recent, score };
  }).filter((item) => {
    const key = item.text.toLowerCase().replace(/\s+/g, ' ');
    if (item.text.length < 32 || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => b.score - a.score).slice(0, 8);
}

const sections = markdown.split(/^## Exam /m).slice(1);
if (!sections.length) throw new Error('L’export deve contenere intestazioni “## Exam … topic … question … discussion”.');
const questions = sections.map((rawSection, index) => {
  const section = `## Exam ${rawSection}`.replace(/\n-{20,}\s*$/m, '').trim();
  const heading = section.match(/^## Exam (.+?) topic (\d+) question (\d+) discussion/im);
  const exam = heading?.[1]?.trim().toUpperCase() || 'Esame';
  const topic = Number(heading?.[2] || 0);
  const number = Number(heading?.[3] || index + 1);
  const answer = clean(section.match(/^\*\*Answer:\s*(.*?)\*\*\s*$/im)?.[1] || '');
  const timestamp = clean(section.match(/^\*\*Timestamp:\s*(.*?)\*\*\s*$/im)?.[1] || '');
  const url = section.match(/\[View on ExamTopics\]\((https?:\/\/[^)]+)\)/i)?.[1] || '';
  const cached = cachedByUrl.get(url.replace(/\/$/, ''));
  const localImages = (images) => (images ?? []).filter((image) => /^https:\/\/(?:www\.)?examtopics\.com\/assets\/media\/exam-media\//i.test(image)).map((image) => imageManifest[image] || image);

  const anchor = section.match(/^\[All .*? Questions\]\s*$/im);
  const answerIndex = section.search(/^\*\*Answer:/im);
  let promptBlock = anchor
    ? section.slice((anchor.index || 0) + anchor[0].length, answerIndex > -1 ? answerIndex : undefined)
    : '';
  promptBlock = clean(promptBlock);

  const options = [];
  const optionRegex = /(?:^|\n)([A-H])\.\s+([\s\S]*?)(?=\n[A-H]\.\s+|$)/g;
  let match;
  while ((match = optionRegex.exec(promptBlock))) {
    options.push({ key: match[1], text: clean(match[2]) });
  }
  const firstOption = promptBlock.search(/(?:^|\n)A\.\s+/);
  const prompt = clean(firstOption > -1 ? promptBlock.slice(0, firstOption) : promptBlock);

  const commentsMatch = section.match(/^Comments:\s*([\s\S]*?)(?:\n-{20,}|$)/im);
  const comments = clean(commentsMatch?.[1] || '');
  const typePrefix = prompt.match(/^(HOTSPOT|DRAG DROP|ORDER LIST|BUILD LIST|CASE STUDY)\s*-/i)?.[1];

  const inference = !answer ? inferAnswerFromComments(comments, options) : null;
  return {
    id: `${exam.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-t${topic}-q${number}`,
    exam,
    topic,
    number,
    type: typePrefix ? typePrefix.toUpperCase() : options.length ? 'SCELTA MULTIPLA' : 'RISPOSTA VISIVA',
    prompt: prompt.replace(/^(HOTSPOT|DRAG DROP|ORDER LIST|BUILD LIST|CASE STUDY)\s*-/i, '').trim(),
    options,
    answer,
    inferredAnswer: inference?.answer || '',
    inferenceConfidence: inference?.confidence || '',
    inferenceSignals: inference?.signals || 0,
    timestamp,
    url,
    comments,
    discussionItems: extractDiscussionItems(comments),
    questionImages: localImages(cached?.question_images),
    answerImages: localImages(cached?.answer_images),
    hasAnswer: Boolean(answer),
  };
});

await mkdir(dirname(destination), { recursive: true });
const previous = await readFile(destination, 'utf8').catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return '{"questions":[]}';
});
const importedExams = new Set(questions.map(({ exam }) => exam.toUpperCase()));
const retained = JSON.parse(previous).questions.filter(({ exam }) => !importedExams.has(exam.toUpperCase()));
const merged = [...retained, ...questions];
await writeFile(destination, JSON.stringify({
  generatedAt: new Date().toISOString(),
  source: 'examtopics_output.md',
  total: merged.length,
  questions: merged,
}, null, 0));

console.log(`Importate ${questions.length} domande; totale ${merged.length} in ${destination}`);
