import { Rating, SkillState } from './types';

export const defaultSkillState = (): SkillState => ({
  stability: 1,
  due: Date.now(),
  lapses: 0,
  reps: 0,
});

const DAY = 24 * 60 * 60 * 1000;

// Small local scheduling approximation inspired by spaced-repetition principles.
// This MVP does not claim to implement the FSRS formula exactly.
export function schedule(state: SkillState, rating: Rating, now = Date.now(), maxDays = 365) {
  const intervals: Record<Rating, number> = {
    again: 10 * 60 * 1000,
    hard: 1 * DAY,
    good: 3 * DAY,
    easy: 7 * DAY,
  };
  let stability = Math.max(0.5, state.stability);
  let lapses = state.lapses;
  if (rating === 'again') {
    stability = Math.max(0.5, stability * 0.45);
    lapses += 1;
  } else if (rating === 'hard') stability *= 1.15;
  else if (rating === 'good') stability *= 1.8;
  else stability *= 2.7;

  const interval = rating === 'again'
    ? intervals.again
    : Math.min(intervals[rating] * stability, maxDays * DAY);

  return { stability, due: now + interval, lapses, reps: state.reps + 1 };
}
