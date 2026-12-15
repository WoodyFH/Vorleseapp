/** Aus Dokument und Einstellungen die Sätze je Kapitel berechnen. */
import type { Doc, RenderOptions, Sentence } from '../lib/types';
import { hash } from '../lib/util';
import { chapters, effectiveText, spokenBlocks } from './pipeline';
import { splitSentences, toSpeech, type Abbreviation } from './speech';

export interface PlannedChapter {
  chapterId: string;
  title: string;
  order: number;
  hash: string;
  sentences: Sentence[];
}

export function buildPlan(
  doc: Doc,
  render: RenderOptions,
  fallback: { abbreviations: Abbreviation[]; readYear: boolean },
): PlannedChapter[] {
  // Ein Schnappschuss im Dokument sorgt dafür, dass jedes Gerät denselben Text spricht und denselben Hash bekommt.
  const speech = render.speech ?? fallback;
  const plan: PlannedChapter[] = [];
  for (const chapter of chapters(doc)) {
    if (!chapter.included) continue;
    const sentences: Sentence[] = [];
    for (const block of spokenBlocks(chapter)) {
      const parts = splitSentences(effectiveText(block));
      parts.forEach((text, i) => {
        const spoken = toSpeech(text, { lang: doc.lang, ...speech });
        if (!/[\p{L}\p{N}]/u.test(spoken)) return;
        const last = i === parts.length - 1;
        const pause = last || block.kind === 'heading' ? render.paragraphPause : render.sentencePause;
        sentences.push({ text, spoken, pause, blockId: block.id });
      });
    }
    if (!sentences.length) continue;
    const signature = JSON.stringify([
      render.voiceId,
      render.speakerId,
      render.tempo,
      sentences.map((s) => [s.spoken, s.pause]),
    ]);
    plan.push({
      chapterId: chapter.id,
      title: chapter.title,
      order: plan.length,
      hash: hash(signature),
      sentences,
    });
  }
  return plan;
}
