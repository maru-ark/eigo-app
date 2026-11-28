export const VOCAB_COLUMNS =
  "id, expression, meaning, nuance, example, example_translation, notes, source_message_id, ease_factor, interval_days, repetitions, due_at, last_reviewed_at, version, created_at, updated_at";

export interface VocabItem {
  id: string;
  expression: string;
  meaning: string;
  nuance: string;
  example: string;
  example_translation: string;
  notes: string;
  source_message_id: string | null;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  due_at: string;
  last_reviewed_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}
