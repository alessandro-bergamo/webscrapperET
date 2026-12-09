'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Bookmark, CheckCircle2, ChevronDown, ExternalLink, ListFilter, MessageSquareText, RotateCcw, Search, Target, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { QuestionSelection } from './question-selection';

type Option = { key: string; text: string };
type DiscussionItem = { author: string; text: string; upvotes: number; selectedAnswer: string; featured: boolean; recent: boolean; score: number };
type Question = { id: string; exam: string; topic: number; number: number; type: string; prompt: string; options: Option[]; answer: string; inferredAnswer: string; inferenceConfidence: string; inferenceSignals: number; timestamp: string; url: string; comments: string; discussionItems: DiscussionItem[]; questionImages: string[]; answerImages: string[]; hasAnswer: boolean };
type QuestionData = { total: number; questions: Question[] };
type SavedProgress = Record<string, { attempts: number; correct: number; saved?: boolean; seen?: boolean }>;
type Mode = 'catalogo' | 'simulazione';
type WebMcpContext = { registerTool: (tool: { name: string; title: string; description: string; inputSchema: object; annotations: { readOnlyHint: boolean; untrustedContentHint: boolean }; execute: (input: unknown) => unknown }, options?: { signal?: AbortSignal }) => void | Promise<void> };
declare global { interface Document { modelContext?: WebMcpContext } }

const SESSION_SIZE = 60;
const cleanText = (value: string) => value
  .replace(/([.!?])([A-Z])/g, '$1 $2')
  .replace(/\s+(NOTE:)/g, '\n\n$1')
  .replace(/\s+(?=(?:Background|Current environment|Requirements|Issues|Data|Process|Customizations|Mobile app|Reporting)\s+-)/g, '\n\n')
  .replace(/([.!?])\s+(?=(?:You need to|Which (?:feature|features|option|options|statement|statements|solution|solutions|two|three)|What should|How should|To answer)\b)/g, '$1\n\n')
  .trim();
const answerKeys = (value: string) => value.toUpperCase().replace(/[^A-H]/g, '').split('').sort();
const resolvedAnswer = (question: Question) => question.answer || question.inferredAnswer;

type TextBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'list'; ordered: boolean; items: { label?: string; text: string }[] };

const trailingText = /\s+(?=(?:NOTE:|You need to\b|Which\b|What should\b|How should\b|To answer\b|Requirement(?:s)?\s*:|Background\s+-|Current environment\s+-|Issues\s+-|Data\s+-|Process\s+-|Customizations\s+-|Mobile app\s+-|Reporting\s+-))/;

function paragraphBlocks(value: string): TextBlock[] {
  return value.split(/\n{2,}/).map((text) => text.trim()).filter(Boolean).map((text) => ({ kind: text.startsWith('NOTE:') ? 'note' : 'paragraph', text }));
}

function splitListTail(value: string) {
  const match = trailingText.exec(value);
  if (!match?.index) return { item: value.trim(), tail: '' };
  return { item: value.slice(0, match.index).trim(), tail: value.slice(match.index).trim() };
}

function parseExplicitLists(value: string): TextBlock[] | null {
  const markers = [...value.matchAll(/[✑•●▪◦]\s*/g)];
  if (!markers.length) return null;
  const blocks: TextBlock[] = [...paragraphBlocks(value.slice(0, markers[0].index))];
  let items: { text: string }[] = [];
  const flush = () => { if (items.length) blocks.push({ kind: 'list', ordered: false, items }); items = []; };
  markers.forEach((marker, index) => {
    const start = (marker.index ?? 0) + marker[0].length;
    const end = index + 1 < markers.length ? markers[index + 1].index : value.length;
    const { item, tail } = splitListTail(value.slice(start, end));
    if (item) items.push({ text: item });
    if (tail) { flush(); blocks.push(...paragraphBlocks(tail)); }
  });
  flush();
  return blocks;
}

function parseInlineList(value: string, expression: RegExp, ordered: boolean): TextBlock[] | null {
  const matches = [...value.matchAll(expression)];
  if (matches.length < 2) return null;
  const labels = matches.map((match) => match[1]);
  const coherent = ordered
    ? labels.every((label, index) => Number(label) === Number(labels[0]) + index)
    : labels.every((label, index) => label.charCodeAt(0) === labels[0].charCodeAt(0) + index);
  if (!coherent) return null;
  const blocks: TextBlock[] = [...paragraphBlocks(value.slice(0, matches[0].index))];
  const items: { label?: string; text: string }[] = [];
  matches.forEach((match, index) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < matches.length ? matches[index + 1].index : value.length;
    const { item, tail } = splitListTail(value.slice(start, end));
    if (item) items.push({ label: ordered ? undefined : match[1], text: item });
    if (tail && index === matches.length - 1) blocks.push({ kind: 'list', ordered, items: [...items] }, ...paragraphBlocks(tail));
  });
  if (!blocks.some((block) => block.kind === 'list')) blocks.push({ kind: 'list', ordered, items });
  return blocks;
}

function structuredText(value: string): TextBlock[] {
  const normalized = cleanText(value);
  return parseExplicitLists(normalized)
    || parseInlineList(normalized, /(?:^|\s)(\d{1,2})[.)]\s+/g, true)
    || parseInlineList(normalized, /(?:^|\s)([A-H])[.)]\s+/g, false)
    || paragraphBlocks(normalized);
}

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function FormattedText({ text, className = '' }: { text: string; className?: string }) {
  const blocks = structuredText(text);
  return <div className={`formatted-text ${className}`}>{blocks.map((block, index) => {
    if (block.kind === 'note') return <aside key={index}>{block.text}</aside>;
    if (block.kind === 'paragraph') return <p key={index}>{block.text}</p>;
    const List = block.ordered ? 'ol' : 'ul';
    return <List key={index} className={block.items.some((item) => item.label) ? 'keyed-list' : ''}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{item.label && <b className="list-key">{item.label}</b>}<span>{item.text}</span></li>)}</List>;
  })}</div>;
}

function ExamImages({ images, label }: { images: string[]; label: string }) {
  if (!images?.length) return null;
  return <div className="exam-images">{images.map((source, index) => <figure key={source}><img src={source} alt={`${label}${images.length > 1 ? ` ${index + 1}` : ''}`} loading="lazy" /><figcaption>{label}{images.length > 1 ? ` ${index + 1}` : ''}</figcaption></figure>)}</div>;
}

function QuestionMeta({ question }: { question: Question }) {
  return <div className="meta"><span>T{question.topic}</span><span>Q{question.number}</span><span>{question.type}</span></div>;
}

function StudyQuestion({ question, saved, onSave, onAttempt }: { question: Question; saved: boolean; onSave: () => void; onAttempt: (correct: boolean) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [discussionOpen, setDiscussionOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(false);
  useEffect(() => { setSelected([]); setChecked(false); setDiscussionOpen(false); setAnswerOpen(false); }, [question.id]);
  const expected = answerKeys(resolvedAnswer(question));
  const multi = expected.length > 1;
  const isCorrect = selected.slice().sort().join('') === expected.join('');
  function toggle(key: string) { if (!checked) setSelected((current) => multi ? current.includes(key) ? current.filter((item) => item !== key) : [...current, key] : [key]); }
  function verify() { if (!selected.length || !expected.length) return; setChecked(true); onAttempt(isCorrect); }

  return <article className="detail-card">
    <div className="detail-head"><div><div className="source-label">{question.exam}</div><QuestionMeta question={question} /></div><button className={`icon-button ${saved ? 'saved' : ''}`} onClick={onSave} aria-label={saved ? 'Rimuovi dai salvati' : 'Salva domanda'}><Bookmark fill={saved ? 'currentColor' : 'none'} /></button></div>
    <FormattedText text={question.prompt} className="question-copy" />
    <ExamImages images={question.questionImages} label="Immagine della domanda" />
    {question.options.length > 0 ? <>
      {multi && <div className="hint">Seleziona {expected.length || 'più'} risposte.</div>}
      <div className="study-options">{question.options.map((option) => {
        const picked = selected.includes(option.key);
        const right = expected.includes(option.key);
        const state = checked ? right ? 'correct' : picked ? 'incorrect' : 'muted' : picked ? 'selected' : '';
        return <button key={option.key} className={state} onClick={() => toggle(option.key)} disabled={checked}><span className="letter">{option.key}</span><FormattedText text={option.text} />{checked && right && <CheckCircle2 className="state-icon" />}{checked && picked && !right && <XCircle className="state-icon" />}</button>;
      })}</div>
      {resolvedAnswer(question) ? <div className="verify-row">{checked && <div className={`feedback ${isCorrect ? 'correct' : 'incorrect'}`}>{isCorrect ? <CheckCircle2 /> : <XCircle />}<span><strong>{isCorrect ? 'Corretta' : 'Sbagliata'}</strong>{question.inferredAnswer && !question.answer ? `Deduzione dai commenti · affidabilità ${question.inferenceConfidence}` : 'Risposta indicata nel file'}</span></div>}<Button onClick={checked ? () => { setSelected([]); setChecked(false); } : verify} disabled={!checked && !selected.length} variant={checked ? 'outline' : 'default'}>{checked ? <><RotateCcw /> Riprova</> : <>Controlla <ArrowRight /></>}</Button></div> : <div className="missing-answer">Nessuna risposta affidabile disponibile: consulta i commenti.</div>}
      {checked && <ExamImages images={question.answerImages} label="Soluzione visiva" />}
    </> : <div className="visual-answer"><p>{question.answerImages?.length ? 'Apri la soluzione solo dopo aver provato a rispondere.' : 'Per questa domanda non è disponibile una risposta testuale selezionabile.'}</p>{(resolvedAnswer(question) || question.answerImages?.length) ? <><Button variant="outline" onClick={() => setAnswerOpen((value) => !value)}>{answerOpen ? 'Nascondi soluzione' : 'Mostra soluzione'}</Button>{answerOpen && <>{resolvedAnswer(question) && <div className="deduced"><strong>{resolvedAnswer(question)}</strong><span>{question.answer ? 'Risposta indicata nel file' : `Dedotta dai commenti · affidabilità ${question.inferenceConfidence}`}</span></div>}<ExamImages images={question.answerImages} label="Soluzione visiva" /></>}</> : null}</div>}
    <section className="comments"><button onClick={() => setDiscussionOpen((value) => !value)} aria-expanded={discussionOpen}><span><MessageSquareText /><strong>Risposte dalla community</strong><em>{question.discussionItems?.length || 0} selezionate</em></span><ChevronDown className={discussionOpen ? 'open' : ''} /></button>{discussionOpen && <div className="comment-body">{question.discussionItems?.length ? question.discussionItems.map((item, index) => <article className="answer-card" key={`${question.id}-${index}`}><header><div><span>Risposta proposta {index + 1}</span>{item.selectedAnswer && <b>Scelta {item.selectedAnswer}</b>}{item.featured && <b>Molto votata</b>}</div><small>{item.author}{item.upvotes ? ` · ${item.upvotes} vot${item.upvotes === 1 ? 'o' : 'i'}` : item.recent ? ' · recente' : ''}</small></header><FormattedText text={item.text} /></article>) : <div className="no-responses">Nessuna risposta utile da mostrare.</div>}</div>}</section>
    <footer><span>{question.timestamp || 'Data non disponibile'}</span>{question.url && <a href={question.url} target="_blank" rel="noreferrer">Fonte <ExternalLink /></a>}</footer>
  </article>;
}

function Simulation({ exam, questions, onAttempt }: { exam: string; questions: Question[]; onAttempt: (id: string, correct: boolean) => void }) {
  const eligible = useMemo(() => questions.filter((question) => { const expected = answerKeys(resolvedAnswer(question)); return question.options.length >= 2 && expected.length > 0 && expected.every((key) => question.options.some((option) => option.key === key)); }), [questions]);
  const [session, setSession] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const sessionSize = Math.min(eligible.length, SESSION_SIZE);
  function start() { setSession(shuffle(eligible).slice(0, sessionSize)); setIndex(0); setSelected([]); setChecked(false); setScore(0); setFinished(false); }
  if (!session.length || finished) return <section className="sim-empty"><Target /><div><small>SIMULAZIONE · {exam}</small><h1>{finished ? `${score} / ${session.length}` : `${sessionSize} domande`}</h1><p>{finished ? `Percentuale: ${Math.round((score / session.length) * 100)}%. Le statistiche sono salvate su questo dispositivo.` : `Sessione casuale tra ${eligible.length} domande complete. La risposta appare soltanto dopo la verifica.`}</p><Button size="lg" onClick={start} disabled={!sessionSize}>{finished ? <RotateCcw /> : <Target />}{finished ? 'Nuova simulazione' : 'Inizia'}</Button></div></section>;
  const question = session[index];
  const expected = answerKeys(resolvedAnswer(question));
  const multi = expected.length > 1;
  const isCorrect = selected.slice().sort().join('') === expected.join('');
  function toggle(key: string) { if (!checked) setSelected((current) => multi ? current.includes(key) ? current.filter((item) => item !== key) : [...current, key] : [key]); }
  function verify() { if (!selected.length) return; setChecked(true); if (isCorrect) setScore((value) => value + 1); onAttempt(question.id, isCorrect); }
  function next() { if (index === session.length - 1) { setFinished(true); return; } setIndex((value) => value + 1); setSelected([]); setChecked(false); }
  return <section className="simulation"><header><div><strong>{index + 1}</strong><span>di {session.length}</span></div><Progress value={((index + 1) / session.length) * 100} /><span>{score} corrette</span></header><article><QuestionMeta question={question} /><FormattedText text={question.prompt} className="question-copy" /><ExamImages images={question.questionImages} label="Immagine della domanda" />{multi && <div className="hint">Seleziona {expected.length} risposte.</div>}<div className="study-options">{question.options.map((option) => { const picked = selected.includes(option.key); const right = expected.includes(option.key); const state = checked ? right ? 'correct' : picked ? 'incorrect' : 'muted' : picked ? 'selected' : ''; return <button key={option.key} className={state} onClick={() => toggle(option.key)} disabled={checked}><span className="letter">{option.key}</span><FormattedText text={option.text} />{checked && right && <CheckCircle2 className="state-icon" />}{checked && picked && !right && <XCircle className="state-icon" />}</button>; })}</div>{checked && <><div className={`feedback wide ${isCorrect ? 'correct' : 'incorrect'}`}>{isCorrect ? <CheckCircle2 /> : <XCircle />}<span><strong>{isCorrect ? 'Risposta corretta' : `Risposta: ${resolvedAnswer(question)}`}</strong>{question.inferredAnswer && !question.answer ? 'Dedotta dai commenti' : 'Indicata nel file'}</span></div><ExamImages images={question.answerImages} label="Soluzione visiva" /></>}<div className="sim-actions"><span>{Math.round(((index + 1) / session.length) * 100)}%</span>{checked ? <Button size="lg" onClick={next}>{index === session.length - 1 ? 'Risultato' : 'Avanti'} <ArrowRight /></Button> : <Button size="lg" onClick={verify} disabled={!selected.length}>Controlla</Button>}</div></article></section>;
}

export default function Home() {
  const [data, setData] = useState<QuestionData | null>(null);
  const [exam, setExam] = useState('');
  const [mode, setMode] = useState<Mode>('catalogo');
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('all');
  const [status, setStatus] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [progress, setProgress] = useState<SavedProgress>({});
  const [mobileDetail, setMobileDetail] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [dataError, setDataError] = useState(false);
  useEffect(() => {
    async function loadQuestions() {
      let response = await fetch('/questions.json');
      if (!response.ok) response = await fetch('/questions.demo.json');
      if (!response.ok) throw new Error('Catalogo non disponibile');
      const payload: QuestionData = await response.json();
      if (!Array.isArray(payload.questions)) throw new Error('Catalogo non valido');
      const demoResponse = await fetch('/questions.demo.json').catch(() => null);
      if (demoResponse?.ok) {
        const demo: QuestionData = await demoResponse.json();
        const imported = new Set(payload.questions.map(({ exam }) => exam.trim().toUpperCase()));
        payload.questions.push(...demo.questions.filter(({ exam }) =>
          exam === 'PL-300 · Demo' && !imported.has('PL-300') && !imported.has(exam.toUpperCase())));
      }
      const usedIds = new Set<string>();
      payload.questions = payload.questions.map((question) => {
        let id = question.id;
        if (usedIds.has(id)) {
          const sourceId = question.url?.match(/\/view\/(\d+)/)?.[1] ?? 'duplicate';
          id = `${id}-${sourceId}`;
          const base = id;
          for (let suffix = 2; usedIds.has(id); suffix++) id = `${base}-${suffix}`;
        }
        usedIds.add(id);
        return id === question.id ? question : { ...question, id };
      });
      setData(payload);
      const exams = new Set(payload.questions.map(({ exam }) => exam));
      let preferred = '';
      try { preferred = localStorage.getItem('exam-active') || ''; } catch { /* Conserva il default. */ }
      setExam(exams.has(preferred) ? preferred : payload.questions[0]?.exam || '');
      setSelectedId(payload.questions[0]?.id || '');
    }
    void loadQuestions().catch(() => setDataError(true));
    try { setProgress(JSON.parse(localStorage.getItem('exam-progress') || '{}')); } catch { setProgress({}); }
    try {
      const stored: unknown = JSON.parse(localStorage.getItem('exam-hidden-questions') || '[]');
      if (Array.isArray(stored)) setHidden(stored.filter((id): id is string => typeof id === 'string'));
    } catch { /* Usa il catalogo completo. */ }
  }, []);
  useEffect(() => { localStorage.setItem('exam-progress', JSON.stringify(progress)); }, [progress]);
  const exams = useMemo(() => [...new Set(data?.questions.map(({ exam }) => exam))].sort(), [data]);
  const allQuestions = useMemo(() => data?.questions.filter((question) => question.exam === exam) ?? [], [data, exam]);
  function changeExam(next: string) {
    setExam(next);
    setTopic('all');
    setQuery('');
    setStatus('all');
    setSelectedId('');
    setMobileDetail(false);
    localStorage.setItem('exam-active', next);
  }
  const questions = useMemo(() => {
    const excluded = new Set(hidden);
    return (allQuestions || []).filter(({ id }) => !excluded.has(id));
  }, [allQuestions, hidden]);
  const topics = useMemo(() => [...new Set(questions.map((question) => question.topic))].sort((a, b) => a - b), [questions]);
  const topicCounts = useMemo(() => Object.fromEntries(topics.map((value) => [value, questions.filter((question) => question.topic === value).length])), [topics, questions]);
  const filtered = useMemo(() => questions.filter((question) => { const needle = query.trim().toLowerCase(); const found = !needle || question.prompt.toLowerCase().includes(needle) || question.options.some((option) => option.text.toLowerCase().includes(needle)); const inTopic = topic === 'all' || question.topic === Number(topic); const state = progress[question.id]; const inStatus = status === 'all' || (status === 'saved' && state?.saved) || (status === 'attempted' && state?.attempts) || (status === 'unanswered' && !resolvedAnswer(question)); return found && inTopic && inStatus; }), [questions, query, topic, status, progress]);
  const selected = filtered.find((question) => question.id === selectedId) || filtered[0];
  const update = (id: string, values: Partial<SavedProgress[string]>) => setProgress((current) => ({
    ...current,
    [id]: { ...(current[id] ?? { attempts: 0, correct: 0 }), ...values },
  }));
  const attempt = (id: string, correct: boolean) => { const current = progress[id] || { attempts: 0, correct: 0 }; update(id, { attempts: current.attempts + 1, correct: current.correct + (correct ? 1 : 0), seen: true }); };
  const openQuestion = (question: Question) => { setSelectedId(question.id); update(question.id, { seen: true }); setMobileDetail(true); };
  useEffect(() => { const context = document.modelContext; if (!context?.registerTool || !questions.length) return; const lifecycle = new AbortController(); try { void Promise.resolve(context.registerTool({ name: 'find_exam_questions', title: 'Cerca domande', description: 'Cerca nell’esame selezionato e aggiorna la vista.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, topic: { type: 'integer', minimum: 1 } }, required: ['query'], additionalProperties: false }, annotations: { readOnlyHint: true, untrustedContentHint: false }, execute(input) { const value = input as { query?: unknown; topic?: unknown }; if (typeof value.query !== 'string') throw new Error('Query non valida'); setMode('catalogo'); setQuery(value.query); setTopic(typeof value.topic === 'number' ? String(value.topic) : 'all'); return { query: value.query }; } }, { signal: lifecycle.signal })); } catch { /* Browser senza WebMCP. */ } return () => lifecycle.abort(); }, [questions]);
  if (!data) return <main className="loading">{dataError ? 'Impossibile caricare il catalogo.' : 'Caricamento domande…'}</main>;

  return <main className="app"><header className="topbar"><a href="#" className="logo"><strong>Exam Reader</strong></a><Tabs value={mode} onValueChange={(value) => setMode(value as Mode)}><TabsList className="nav-tabs"><TabsTrigger value="catalogo">Domande</TabsTrigger><TabsTrigger value="simulazione">Simulazione</TabsTrigger></TabsList></Tabs><div className="top-count">{questions.length} domande</div></header>
    <div className="selection-bar flex flex-wrap items-center gap-2">
      <label htmlFor="active-exam">Esame</label>
      <NativeSelect id="active-exam" value={exam} onChange={(event) => changeExam(event.target.value)}>
        {exams.map((name) => <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>)}
      </NativeSelect>
      {mode === 'catalogo' && <QuestionSelection key={exam} questions={allQuestions} hidden={hidden.filter((id) => allQuestions.some((q) => q.id === id))} onChange={(next) => {
        const activeIds = new Set(allQuestions.map(({ id }) => id));
        const merged = [...hidden.filter((id) => !activeIds.has(id)), ...next];
        setHidden(merged);
        localStorage.setItem('exam-hidden-questions', JSON.stringify(merged));
      }} />}
    </div>
    {mode === 'catalogo' ? <div className="workspace"><aside className="question-pane"><div className="pane-tools"><div className="search"><Search /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cerca…" aria-label="Cerca domande" />{query && <button onClick={() => setQuery('')} aria-label="Cancella"><X /></button>}</div><NativeSelect value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filtra stato"><NativeSelectOption value="all">Tutte</NativeSelectOption><NativeSelectOption value="saved">Salvate</NativeSelectOption><NativeSelectOption value="attempted">Provate</NativeSelectOption><NativeSelectOption value="unanswered">Senza risposta</NativeSelectOption></NativeSelect><span>{filtered.length}</span></div><div className="question-list">{filtered.map((question) => { const state = progress[question.id]; return <button key={question.id} className={selected?.id === question.id ? 'active' : ''} onClick={() => openQuestion(question)}><span className="q-number">{question.number}</span><span className="q-summary"><small>Topic {question.topic} · {question.type}</small><strong>{cleanText(question.prompt)}</strong></span>{state?.saved && <Bookmark fill="currentColor" />}</button>; })}{!filtered.length && <div className="empty"><ListFilter /><strong>Nessuna domanda</strong><span>Modifica ricerca o filtri.</span></div>}</div></aside><section className="detail-pane">{selected ? <StudyQuestion key={selected.id} question={selected} saved={Boolean(progress[selected.id]?.saved)} onSave={() => update(selected.id, { saved: !progress[selected.id]?.saved })} onAttempt={(correct) => attempt(selected.id, correct)} /> : <div className="empty"><ListFilter /><strong>Seleziona una domanda</strong></div>}</section><aside className="topic-pane"><button className={topic === 'all' ? 'active' : ''} onClick={() => setTopic('all')}><span>Tutti</span><b>{questions.length}</b></button>{topics.map((value) => <button key={value} className={topic === String(value) ? 'active' : ''} onClick={() => setTopic(String(value))}><span>T{value}</span><b>{topicCounts[value]}</b></button>)}</aside>{mobileDetail && selected && <div className="mobile-detail"><div className="mobile-back"><Button variant="ghost" onClick={() => setMobileDetail(false)}><ArrowLeft /> Domande</Button><span>T{selected.topic} · Q{selected.number}</span></div><StudyQuestion key={selected.id} question={selected} saved={Boolean(progress[selected.id]?.saved)} onSave={() => update(selected.id, { saved: !progress[selected.id]?.saved })} onAttempt={(correct) => attempt(selected.id, correct)} /></div>}</div> : <Simulation key={exam} exam={exam} questions={allQuestions} onAttempt={attempt} />}
  </main>;
}

