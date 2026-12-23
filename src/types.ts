export type CEFR = 'A1' | 'A2' | 'B1' | 'B2';

export type Skill = 'spelling' | 'meaning' | 'listening';

export interface Vocabulary {
  id: string;
  word: string;
  ipa: string;
  meaningVi: string;
  partOfSpeech: string;
  level: CEFR;
  example: string;
  exampleVi: string;
  collocations: string[];
  mnemonic: string;
  story: string;
  audioUrl?: string;
  source: string;
}

export interface SkillState {
  stability: number;
  due: number;
  lapses: number;
  reps: number;
}

export interface LearningProgress {
  wordId: string;
  skills: Record<Skill, SkillState>;
  learnedAt?: number;
}

export interface AppState {
  vocabulary: Vocabulary[];
  progress: Record<string, LearningProgress>;
  starredIds?: string[];
  dailyGoal: number;
  theme: 'light' | 'dark';
  accent: 'uk' | 'us';
  history: ReviewEvent[];
}

export interface ReviewEvent {
  wordId: string;
  skill: Skill;
  rating: Rating;
  correct: boolean;
  responseMs: number;
  at: number;
}

export type Rating = 'again' | 'hard' | 'good' | 'easy';
