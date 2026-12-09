'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

type QuestionSummary = { id: string; topic: number; number: number; prompt: string };

export function QuestionSelection({ questions, hidden, onChange }: {
  questions: QuestionSummary[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const excluded = new Set(hidden);
  const needle = query.trim().toLowerCase();
  const matches = questions.filter(({ topic, number, prompt }) =>
    `topic ${topic} domanda ${number} ${prompt}`.toLowerCase().includes(needle));

  function setVisible(ids: string[], visible: boolean) {
    const next = new Set(hidden);
    for (const id of ids) {
      if (visible) next.delete(id);
      else next.add(id);
    }
    onChange([...next]);
  }

  return <Dialog>
    <DialogTrigger render={<Button variant="outline" size="sm" />}>Scegli domande · {questions.filter(({ id }) => !excluded.has(id)).length}/{questions.length}</DialogTrigger>
    <DialogContent className="question-selection">
      <DialogHeader>
        <DialogTitle>Domande visibili</DialogTitle>
        <DialogDescription>La scelta viene salvata su questo dispositivo e si applica al catalogo.</DialogDescription>
      </DialogHeader>
      <Input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Cerca nella selezione" placeholder="Cerca per domanda, topic o testo…" />
      <div className="selection-actions">
        <Button size="sm" variant="outline" disabled={!matches.length} onClick={() => setVisible(matches.map(({ id }) => id), true)}>Mostra risultati</Button>
        <Button size="sm" variant="outline" disabled={!matches.length} onClick={() => setVisible(matches.map(({ id }) => id), false)}>Nascondi risultati</Button>
        <Button size="sm" variant="ghost" disabled={!hidden.length} onClick={() => onChange([])}>Ripristina tutte</Button>
      </div>
      <div className="selection-results">
        {matches.map(({ id, topic, number, prompt }) => <label key={id}>
          <input type="checkbox" checked={!excluded.has(id)} onChange={(event) => setVisible([id], event.target.checked)} />
          <span><strong>Topic {topic} · Domanda {number}</strong><span>{prompt}</span></span>
        </label>)}
        {!matches.length && <p>Nessun risultato.</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
