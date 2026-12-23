import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { AppState } from './types';
import { starterVocabulary } from './data';

const KEY = '@oxford_super_memory/state/v1';
const file = () => new File(Paths.document, 'oxford-super-memory.json');

export const initialState: AppState = {
  vocabulary: starterVocabulary,
  progress: {},
  starredIds: [],
  dailyGoal: 20,
  theme: 'light',
  accent: 'uk',
  history: [],
};

export async function loadState(): Promise<AppState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const isOldSample =
        Array.isArray(parsed.vocabulary) &&
        parsed.vocabulary.length > 0 &&
        parsed.vocabulary.every((v: { source?: string }) => v.source === 'Illustrative starter sample');
      return {
        ...initialState,
        ...parsed,
        vocabulary: isOldSample ? starterVocabulary : (parsed.vocabulary ?? starterVocabulary),
      };
    }
  } catch {
    // AsyncStorage native module can be unavailable in Expo Go/custom builds.
  }
  try {
    const backup = file();
    if (backup.exists) return { ...initialState, ...await backup.json() };
  } catch {
    // Fall through to the bundled starter state.
  }
  return initialState;
}

export async function saveState(state: AppState) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    try {
      await file().write(JSON.stringify(state));
    } catch {
      // The in-memory app state remains usable if device storage is unavailable.
    }
  }
}
