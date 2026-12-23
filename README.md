# OXFORD 3000 – SUPER MEMORY (MVP)

Expo/React Native TypeScript app for active-recall vocabulary study.

> Licensing note: the repository is **not** a copy of the Oxford 3000 list. `src/data.ts` contains only clearly labeled illustrative starter entries. Obtain and license the Oxford 3000 data separately, or supply an authorized JSON/CSV dataset.

## Run

```bash
npm install
npx expo start
```

Press `a` for Android emulator/device, or `i` on macOS for iOS Simulator. Expo Go also can run supported packages. For a production native build, use `npx expo run:android` or `npx expo run:ios` (iOS requires macOS).

## MVP features

- Meaning → English spelling, English → Vietnamese meaning, and listening → spelling.
- Vietnamese/English active recall input (IPA is reference-only).
- Correct/incorrect feedback and word details.
- UK/US text-to-speech via `expo-speech`.
- Separate progress for spelling, meaning, and listening.
- Local offline progress in AsyncStorage.
- AGAIN/HARD/GOOD/EASY scheduling approximation, reviewed due items, history and accuracy.
- Light/dark theme, daily goal, UK/US accent, JSON import/export.

The scheduler in `src/fsrs.ts` is an intentionally small local approximation inspired by spaced repetition; it is not a claim of an exact FSRS implementation.

## JSON import

Settings → **Nhập JSON từ vựng** accepts an array with fields such as:

```json
[
  {
    "id": "licensed-1",
    "word": "beautiful",
    "ipa": "/ˈbjuːtɪfl/",
    "meaningVi": "đẹp",
    "partOfSpeech": "adjective",
    "level": "A1",
    "example": "A beautiful garden.",
    "exampleVi": "Một khu vườn đẹp.",
    "collocations": ["beautiful place"],
    "mnemonic": "...",
    "story": "...",
    "source": "Authorized dataset name"
  }
]
```

Replace or extend `starterVocabulary` only with data you are permitted to use.

## Database/Supabase direction

The MVP stores all state locally. For multi-device sync, use Supabase Auth/PostgreSQL and the schema in `supabase/schema.sql`, with RLS policies based on `auth.uid()`. Sync is last-write-wins or conflict-resolved per skill state; do not overwrite local history blindly.
