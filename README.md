# Exam Reader

Web app per consultare più esami, filtrare per topic e fare simulazioni fino a 60 domande. I progressi e la selezione delle domande restano nel browser.

## Avvio locale

1. Clona questo repository ed entra nella cartella del progetto.
2. Usa Node.js 22.13 o superiore.
3. Esegui:

```sh
npm ci
npm run dev
```

Apri l’indirizzo **Local** indicato nel terminale. Il progetto include domande dimostrative originali per PL-300 e PL-400. Scegli un esame nel menu **Esame**. I topic, le domande visibili e la simulazione si riferiscono all’esame selezionato.

## Importare un archivio

Con un file Markdown esportato da [examtopics-downloader](https://github.com/thatonecodes/examtopics-downloader) nel formato con intestazioni `## Exam … topic … question … discussion`:

```sh
npm run prepare-data -- "/percorso/examtopics_output.md"
```

L’app legge il risultato da `public/questions.json`. Ripeti il comando con un export di PL-300 o di qualsiasi altro esame per aggiungerlo al menu. Ogni import sostituisce le domande dei soli esami presenti nel file: usa un export completo per ciascun esame. Usa materiale che sei autorizzato a elaborare.

Per un corso tuo puoi preparare direttamente `public/questions.json` seguendo la struttura di `public/questions.demo.json`: assegna a ogni domanda un `id` univoco e stabile, usa `exam` come nome del corso, e indica in `answer` le lettere delle opzioni corrette.

## Aggiungere le immagini

Per leggere le immagini pubblicate nelle pagine di discussione collegate alle domande importate:

```sh
npm run scrape-images
# Oppure prova prima una sola domanda:
npm run scrape-images -- public/questions.json pl-400-t1-q7
```

Le immagini vengono salvate in `public/exam-images/`. L’app mostra gli allegati del quesito e rivela quelli della soluzione al momento della verifica o premendo **Mostra soluzione**. Il comando conserva gli allegati esistenti, evita download già eseguiti e si ferma se la fonte risponde con HTTP 403 o 429.

Se disponi dei file cache JSON che contengono `question_images` e `answer_images`, puoi importarli senza leggere le pagine di discussione:

```sh
npm run sync-images -- "/percorso/cache/Microsoft"
npm run prepare-data -- "/percorso/examtopics_output.md" public/questions.json "/percorso/cache/Microsoft"
```

I file generati con il materiale di terzi restano locali. Per preparare un build, esegui `npm run build`.
