/** Gemeinsame Datentypen. */

export type Lang = 'de' | 'en';

export type RemovalReason =
  | 'header-footer'
  | 'page-number'
  | 'caption'
  | 'table'
  | 'footnote'
  | 'references'
  | 'front-matter'
  | 'formula'
  | 'toc';

export type CutReason = 'citation' | 'footnote' | 'url';

/** Entfernte Stelle innerhalb eines Absatzes (Offsets beziehen sich auf `text`). */
export interface Cut {
  start: number;
  end: number;
  reason: CutReason;
  restored?: boolean;
}

export interface Block {
  id: string;
  kind: 'heading' | 'paragraph';
  level?: number;
  /** Bereinigter Rohtext (Silbentrennung und Unicode bereits normalisiert). */
  text: string;
  cuts?: Cut[];
  /** Gesetzt, wenn der ganze Block nicht vorgelesen wird. Wiederherstellen löscht das Feld. */
  removed?: RemovalReason;
  /** Handbearbeiteter Text. Ersetzt `text` samt `cuts`. */
  edited?: string;
  /** Beginnt einen Anhang. */
  appendix?: boolean;
}

export type SourceType = 'text' | 'pdf' | 'docx' | 'txt' | 'md';

export interface RenderOptions {
  voiceId: string;
  /** Nur für Stimmen mit mehreren Sprechern. */
  speakerId: number;
  /** 1 = normal, größer = schneller. */
  tempo: number;
  /** Sekunden */
  sentencePause: number;
  paragraphPause: number;
  /** Abkürzungen und Jahreszahl-Einstellung zum Zeitpunkt der Umwandlung. Damit rechnen alle Geräte gleich. */
  speech?: { abbreviations: [string, string][]; readYear: boolean };
}

export interface Doc {
  id: string;
  title: string;
  lang: Lang;
  source: SourceType;
  createdAt: number;
  updatedAt: number;
  blocks: Block[];
  /** IDs der Kapitel (Überschriften-Block), die nicht vorgelesen werden. */
  excluded: string[];
  render?: RenderOptions;
  /** Geschätzte bzw. nach dem Umwandeln gemessene Werte für die Bibliothek. */
  words: number;
}

export interface Chapter {
  id: string;
  title: string;
  blocks: Block[];
  included: boolean;
}

export interface Sentence {
  /** Anzeigetext */
  text: string;
  /** Vorzulesender Text (Abkürzungen ausgeschrieben usw.) */
  spoken: string;
  /** Pause nach dem Satz in Sekunden */
  pause: number;
  blockId: string;
}

export interface Timing {
  start: number;
  end: number;
  text: string;
  blockId: string;
}

export interface ChapterAudio {
  docId: string;
  chapterId: string;
  title: string;
  order: number;
  hash: string;
  mp3: Blob;
  duration: number;
  sampleRate: number;
  sentences: Timing[];
  /** Zeitpunkt der Umwandlung, für den Abgleich zwischen Geräten */
  renderedAt?: number;
}

export interface Position {
  docId: string;
  chapterId: string;
  sentence: number;
  /** Sekunden seit Satzanfang */
  offset: number;
  /** Anteil 0..1, für die Bibliothek */
  progress: number;
  updatedAt: number;
}

export interface VoiceConfig {
  audio: { sample_rate: number; quality?: string };
  espeak: { voice: string };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  phoneme_id_map: Record<string, number[]>;
  num_speakers: number;
  speaker_id_map?: Record<string, number>;
  language?: { code?: string; family?: string };
}

export type Engine = 'piper' | 'kokoro';

export interface StoredVoice {
  id: string;
  lang: Lang;
  /** Fehlt bei älteren Einträgen, dann Piper. */
  engine?: Engine;
  /** Bei Kokoro nur Abtastrate und espeak-Stimme, der Rest bleibt leer. */
  config: VoiceConfig;
  /** Nur Kokoro: Stimm-Vektoren (510 × 256, float32) */
  styles?: ArrayBuffer;
  model: Blob;
  bytes: number;
  imported: boolean;
}
