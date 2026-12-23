import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share,
  StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Speech from 'expo-speech';
import { useAudioPlayer } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { AppState, CEFR, LearningProgress, Rating, Skill, Vocabulary } from './src/types';
import { defaultSkillState, schedule } from './src/fsrs';
import { initialState, loadState, saveState } from './src/storage';
import { localAudioMap } from './src/audioMap';

type Tab = 'home' | 'learn' | 'review' | 'stats' | 'settings';
type Mode = 'spelling' | 'meaning' | 'listening';
type LevelFilter = 'ALL' | CEFR;
type RepeatMode = 'weekly' | 'once';

const CHUNK_SIZE = 25;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const colors = {
  navy: '#172554', blue: '#2563eb', cyan: '#06b6d4', green: '#16a34a',
  red: '#dc2626', amber: '#f59e0b', ink: '#172033', muted: '#64748b',
};

const normalize = (value: string) =>
  value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.,!?;]/g, '');

const POS_VI_MAP: Record<string, string> = {
  'n.': 'danh từ',
  'noun.': 'danh từ',
  'v.': 'động từ',
  'adj.': 'tính từ',
  'adv.': 'trạng từ',
  'prep.': 'giới từ',
  'pron.': 'đại từ',
  'conj.': 'liên từ',
  'det.': 'hạn định từ',
  'exclam.': 'thán từ',
  number: 'số từ',
  'modal v.': 'động từ khuyết thiếu',
  'auxiliary v.': 'trợ động từ',
  'indefinite article': 'mạo từ bất định',
  'definite article': 'mạo từ xác định',
  'infinitive marker': 'từ chỉ nguyên mẫu',
};

function formatPartOfSpeechVi(raw?: string): string {
  if (!raw) return '';
  const parts = raw
    .split(/[,/]/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(token => POS_VI_MAP[token.toLowerCase()] ?? token);
  const unique = Array.from(new Set(parts));
  if (unique.length === 0) return '';
  const joined = unique.join(', ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

function ensureProgress(state: AppState, wordId: string): LearningProgress {
  return state.progress[wordId] ?? {
    wordId,
    learnedAt: Date.now(),
    skills: { spelling: defaultSkillState(), meaning: defaultSkillState(), listening: defaultSkillState() },
  };
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [mode, setMode] = useState<Mode>('spelling');
  const [wordIndex, setWordIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [checked, setChecked] = useState(false);
  const [correct, setCorrect] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now());
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('ALL');
  const [chunkIndex, setChunkIndex] = useState(0);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('weekly');
  const [sessionDoneIds, setSessionDoneIds] = useState<string[]>([]);
  const [filtersExpanded, setFiltersExpanded] = useState(true);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const audioPlayer = useAudioPlayer(null);
  const { width } = useWindowDimensions();
  const isCompact = width < 380;

  useEffect(() => { loadState().then(setState).catch(() => setState(initialState)); }, []);
  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  const commit = (next: AppState) => {
    setState(next);
    saveState(next).catch(() => Alert.alert('Lưu thất bại', 'Thiết bị không thể lưu tiến độ.'));
  };

  if (!state) return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.loading}><Text>Đang tải từ vựng…</Text></SafeAreaView>
    </SafeAreaProvider>
  );

  const dark = state.theme === 'dark';
  const palette = dark
    ? { bg: '#0f172a', card: '#1e293b', text: '#f8fafc', sub: '#94a3b8', border: '#334155' }
    : { bg: '#f4f7fb', card: '#fff', text: colors.ink, sub: colors.muted, border: '#e2e8f0' };

  const progressCount = Object.keys(state.progress).length;
  const dueCount = state.vocabulary.filter(word => {
    const p = state.progress[word.id];
    return p && Object.values(p.skills).some(skill => skill.due <= Date.now());
  }).length;

  const speak = (word: Vocabulary) => {
    Speech.stop();
    const localAsset = word.audioUrl ? localAudioMap[word.audioUrl] : undefined;
    if (localAsset !== undefined) {
      audioPlayer.replace(localAsset);
      audioPlayer.seekTo(0);
      audioPlayer.play();
      return;
    }
    Speech.speak(word.word, { language: state.accent === 'uk' ? 'en-GB' : 'en-US', rate: 0.75 });
  };

  const starredIds = state.starredIds ?? [];
  const levelWords = levelFilter === 'ALL'
    ? state.vocabulary
    : state.vocabulary.filter(word => word.level === levelFilter);
  const totalChunks = Math.max(1, Math.ceil(levelWords.length / CHUNK_SIZE));
  const safeChunkIndex = Math.min(chunkIndex, totalChunks - 1);
  const chunkWords = levelWords.slice(safeChunkIndex * CHUNK_SIZE, (safeChunkIndex + 1) * CHUNK_SIZE);

  const now = Date.now();
  const availableWords = repeatMode === 'once'
    ? chunkWords.filter(word => !sessionDoneIds.includes(word.id))
    : [
        ...chunkWords.filter(word => !state.progress[word.id] || Object.values(state.progress[word.id].skills).some(s => s.due <= now)),
        ...chunkWords.filter(word => {
          const p = state.progress[word.id];
          if (!p) return false;
          const skills = Object.values(p.skills);
          return skills.every(s => s.due > now) && skills.some(s => s.due <= now + WEEK_MS);
        }),
      ];

  const activeWord = availableWords[wordIndex % Math.max(1, availableWords.length)];
  const isStarred = activeWord ? starredIds.includes(activeWord.id) : false;

  const selectLevel = (lvl: LevelFilter) => {
    setLevelFilter(lvl);
    setChunkIndex(0);
    setWordIndex(0);
    setSessionDoneIds([]);
    setAnswer('');
    setChecked(false);
    setCorrect(false);
  };

  const selectChunk = (idx: number) => {
    setChunkIndex(idx);
    setWordIndex(0);
    setSessionDoneIds([]);
    setAnswer('');
    setChecked(false);
    setCorrect(false);
  };

  const switchRepeatMode = (nextMode: RepeatMode) => {
    setRepeatMode(nextMode);
    setWordIndex(0);
    setSessionDoneIds([]);
    setAnswer('');
    setChecked(false);
    setCorrect(false);
  };

  const toggleStar = (wordId: string) => {
    const nextStarred = starredIds.includes(wordId)
      ? starredIds.filter(id => id !== wordId)
      : [...starredIds, wordId];
    commit({ ...state, starredIds: nextStarred });
  };

  const checkAnswer = () => {
    if (!activeWord || !answer.trim()) return;
    let isCorrect = false;
    if (mode === 'spelling' || mode === 'listening') {
      isCorrect = normalize(answer) === normalize(activeWord.word);
    } else {
      const options = activeWord.meaningVi.toLowerCase().split(/[,;]/).map(normalize);
      isCorrect = options.includes(normalize(answer));
    }
    setCorrect(isCorrect);
    setChecked(true);
  };

  const nextWord = () => {
    if (repeatMode === 'once' && activeWord) {
      setSessionDoneIds(prev => (prev.includes(activeWord.id) ? prev : [...prev, activeWord.id]));
    } else {
      setWordIndex(i => i + 1);
    }
    setAnswer('');
    setChecked(false);
    setCorrect(false);
    setStartedAt(Date.now());
  };

  const rate = (rating: Rating) => {
    if (!activeWord) return;
    const p = ensureProgress(state, activeWord.id);
    const skill: Skill = mode === 'spelling' ? 'spelling' : mode === 'meaning' ? 'meaning' : 'listening';
    const scheduled = schedule(p.skills[skill], rating, Date.now(), repeatMode === 'weekly' ? 7 : 365);
    const next: AppState = {
      ...state,
      progress: {
        ...state.progress,
        [activeWord.id]: { ...p, learnedAt: p.learnedAt ?? Date.now(), skills: { ...p.skills, [skill]: scheduled } },
      },
      history: [...state.history, {
        wordId: activeWord.id, skill, rating, correct,
        responseMs: Date.now() - startedAt, at: Date.now(),
      }].slice(-500),
    };
    commit(next);
    nextWord();
  };

  const showWordAfterCheck = checked;
  const screenProps = { palette, state, commit };

  return (
    <SafeAreaProvider>
    <SafeAreaView style={[styles.app, { backgroundColor: palette.bg }]} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <KeyboardAvoidingView style={styles.content} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {tab === 'home' && <Home palette={palette} state={state} dueCount={dueCount} progressCount={progressCount} onStart={() => { setTab('learn'); setWordIndex(0); setChecked(false); setAnswer(''); }} />}
      {tab === 'learn' && (
        <ScrollView contentContainerStyle={[styles.screen, isCompact && styles.screenCompact]} keyboardShouldPersistTaps="handled">
          <View style={styles.learnHeader}>
            <Text style={[styles.title, { color: palette.text, marginBottom: 0 }]}>Học từ mới</Text>
            <Pressable
              onPress={() => setFiltersExpanded(v => !v)}
              style={[styles.filterToggleBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
            >
              <Text style={[styles.filterToggleText, { color: colors.blue }]}>
                {filtersExpanded ? 'Thu gọn ▴' : 'Tùy chọn ▾'}
              </Text>
            </Pressable>
          </View>
          {filtersExpanded ? (
            <View style={[styles.filterBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <View style={styles.filterRow}>
                {(['ALL', 'A1', 'A2', 'B1', 'B2'] as LevelFilter[]).map(lvl => (
                  <Pressable key={lvl} onPress={() => selectLevel(lvl)} style={[styles.chip, { borderColor: palette.border }, levelFilter === lvl && styles.chipActive]}>
                    <Text style={[styles.chipText, { color: levelFilter === lvl ? '#fff' : palette.text }]}>{lvl === 'ALL' ? 'Tất cả' : lvl}</Text>
                  </Pressable>
                ))}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chunkScroll}>
                {Array.from({ length: totalChunks }, (_, idx) => {
                  const start = idx * CHUNK_SIZE + 1;
                  const end = Math.min((idx + 1) * CHUNK_SIZE, levelWords.length);
                  const active = safeChunkIndex === idx;
                  return (
                    <Pressable key={idx} onPress={() => selectChunk(idx)} style={[styles.chip, { borderColor: palette.border }, active && styles.chipActive]}>
                      <Text style={[styles.chipText, { color: active ? '#fff' : palette.text }]}>Cụm {idx + 1} ({start}-{end})</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <View style={[styles.segment, { borderColor: palette.border }]}>
                {([['weekly', 'Lặp lại (7 ngày)'], ['once', 'Không lặp lại']] as [RepeatMode, string][]).map(([rm, label]) => (
                  <Pressable key={rm} style={[styles.segmentButton, repeatMode === rm && styles.segmentActive]} onPress={() => switchRepeatMode(rm)}>
                    <Text style={[styles.segmentText, repeatMode === rm && { color: '#fff' }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={[styles.segment, { borderColor: palette.border, marginBottom: 6 }]}>
                {(['spelling', 'meaning', 'listening'] as Mode[]).map(item => (
                  <Pressable key={item} style={[styles.segmentButton, mode === item && styles.segmentActive]} onPress={() => { setMode(item); setChecked(false); setAnswer(''); }}>
                    <Text style={[styles.segmentText, mode === item && { color: '#fff' }]}>{item === 'spelling' ? 'Nghĩa → từ' : item === 'meaning' ? 'Từ → nghĩa' : 'Nghe → từ'}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable onPress={() => setFiltersExpanded(false)} style={styles.filterDoneBtn}>
                <Text style={styles.filterDoneText}>Xong · Ẩn tùy chọn ▴</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => setFiltersExpanded(true)}
              style={[styles.filterSummaryBar, { backgroundColor: palette.card, borderColor: palette.border }]}
            >
              <Text style={[styles.filterSummaryText, { color: palette.sub }]} numberOfLines={1}>
                {levelFilter === 'ALL' ? 'Tất cả' : levelFilter} · Cụm {safeChunkIndex + 1} · {repeatMode === 'weekly' ? 'Lặp lại' : '1 lần'} · {mode === 'spelling' ? 'Nghĩa → từ' : mode === 'meaning' ? 'Từ → nghĩa' : 'Nghe → từ'}
              </Text>
            </Pressable>
          )}
          <Text style={[styles.chunkMeta, { color: palette.sub }]}>
            Cụm {safeChunkIndex + 1}/{totalChunks} · Còn {availableWords.length}/{chunkWords.length} từ
          </Text>
          {!activeWord ? (
            <View style={[styles.card, { backgroundColor: palette.card }]}>
              <Text style={[styles.prompt, { color: palette.text, marginBottom: 12 }]}>
                Đã hoàn thành Cụm {safeChunkIndex + 1} ({chunkWords.length} từ)!
              </Text>
              <View style={styles.actionStack}>
                {safeChunkIndex + 1 < totalChunks && (
                  <Pressable style={styles.primary} onPress={() => selectChunk(safeChunkIndex + 1)}>
                    <Text style={styles.primaryText}>Học Cụm {safeChunkIndex + 2} →</Text>
                  </Pressable>
                )}
                <Pressable style={[styles.nextButton, { borderColor: palette.border }]} onPress={() => selectChunk(safeChunkIndex)}>
                  <Text style={[styles.nextButtonText, { color: palette.text }]}>Học lại cụm này</Text>
                </Pressable>
              </View>
            </View>
          ) : (
          <View style={[styles.card, { backgroundColor: palette.card }]}>
            <View style={styles.promptRow}>
              <View style={styles.promptMain}>
                {mode !== 'meaning' ? (
                  <Text style={[styles.prompt, { color: palette.text }]}>{mode === 'spelling' ? activeWord.meaningVi : 'Nghe và nhập từ'}</Text>
                ) : (
                  <Text style={[styles.promptWord, { color: palette.text }]}>{activeWord.word}</Text>
                )}
                {!!activeWord.partOfSpeech && (
                  <View style={[styles.posBadge, { backgroundColor: dark ? '#1e3a8a' : '#eff6ff', borderColor: dark ? '#1d4ed8' : '#bfdbfe' }]}>
                    <Text style={[styles.posText, { color: dark ? '#93c5fd' : colors.blue }]}>
                      {formatPartOfSpeechVi(activeWord.partOfSpeech)}
                    </Text>
                  </View>
                )}
              </View>
              <View style={styles.promptActions}>
                <Pressable style={[styles.iconButton, isStarred && styles.starActive]} onPress={() => toggleStar(activeWord.id)}>
                  <Text style={[styles.iconText, { color: isStarred ? colors.amber : palette.sub }]}>{isStarred ? '★' : '☆'}</Text>
                </Pressable>
                <Pressable style={styles.iconButton} onPress={() => speak(activeWord)}><Text style={styles.iconText}>🔊</Text></Pressable>
              </View>
            </View>
            {showWordAfterCheck && (
              <View style={styles.answerMeta}>
                <Text style={[styles.result, { color: correct ? colors.green : colors.red }]}>{correct ? '✓ Chính xác' : '✕ Chưa đúng'}</Text>
                <Text style={[styles.answerWord, { color: palette.text }]}>{activeWord.word} <Text style={[styles.ipa, { color: palette.sub }]}>{activeWord.ipa}</Text></Text>
              </View>
            )}
            <TextInput
              value={answer}
              onFocus={() => { if (filtersExpanded) setFiltersExpanded(false); }}
              onChangeText={(text) => { if (!checked) setAnswer(text); }}
              submitBehavior="submit"
              onSubmitEditing={() => (checked ? rate(correct ? 'good' : 'again') : checkAnswer())}
              placeholder={mode === 'meaning' ? 'Nhập nghĩa tiếng Việt…' : 'Nhập từ tiếng Anh…'}
              placeholderTextColor={palette.sub}
              autoCapitalize="none"
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            />
            {!checked ? (
              <View style={styles.actionStack}>
                <Pressable style={styles.primary} onPress={checkAnswer}><Text style={styles.primaryText}>Kiểm tra</Text></Pressable>
                <Pressable style={[styles.nextButton, { borderColor: palette.border }]} onPress={nextWord}><Text style={[styles.nextButtonText, { color: palette.text }]}>Từ tiếp theo →</Text></Pressable>
              </View>
            ) : (
              <View>
                <View style={[styles.detail, { backgroundColor: palette.bg }]}>
                  <Text style={[styles.detailText, { color: palette.text }]}>Nghĩa: {activeWord.meaningVi}</Text>
                  <Text style={[styles.detailSub, { color: palette.sub }]}>{activeWord.partOfSpeech} · {activeWord.level}</Text>
                </View>
                <Text style={[styles.rateLabel, { color: palette.sub }]}>Bạn nhớ từ này mức nào?</Text>
                <View style={styles.ratingRow}>
                  {(['again', 'hard', 'good', 'easy'] as Rating[]).map(r => (
                    <Pressable key={r} style={[styles.rating, { backgroundColor: r === 'again' ? '#fee2e2' : r === 'hard' ? '#ffedd5' : r === 'good' ? '#dcfce7' : '#dbeafe' }]} onPress={() => rate(r)}>
                      <Text style={styles.ratingText}>{r.toUpperCase()}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>
          )}
        </ScrollView>
      )}
      {tab === 'learn' && activeWord && checked && (
        <View style={[styles.stickyFooter, { backgroundColor: palette.bg, borderColor: palette.border }]}>
          <Pressable
            style={styles.primary}
            onPress={() => rate(correct ? 'good' : 'again')}
          >
            <Text style={styles.primaryText}>Từ tiếp theo →</Text>
          </Pressable>
        </View>
      )}
      {tab === 'review' && <Review palette={palette} state={state} onToggleStar={toggleStar} onStart={() => setTab('learn')} />}
      {tab === 'stats' && (
        <Stats
          palette={palette}
          state={state}
          onClearHistory={() => commit({ ...state, history: [] })}
          onResetAll={() => {
            commit({ ...state, history: [], progress: {}, starredIds: [] });
            setSessionDoneIds([]);
            setWordIndex(0);
            setAnswer('');
            setChecked(false);
            setCorrect(false);
          }}
        />
      )}
      {tab === 'settings' && <Settings palette={palette} state={state} commit={commit} />}
      </KeyboardAvoidingView>
      {!keyboardVisible && (
        <View style={[styles.nav, { backgroundColor: palette.card, borderColor: palette.border }]}>
          {([
            ['home', '⌂', 'Trang chủ'], ['learn', '✎', 'Học'], ['review', '↻', 'Ôn tập'],
            ['stats', '▥', 'Thống kê'], ['settings', '⚙', 'Cài đặt'],
          ] as [Tab, string, string][]).map(([key, icon, label]) => (
            <Pressable key={key} style={styles.navItem} onPress={() => setTab(key)}>
              <Text style={[styles.navIcon, tab === key && { color: colors.blue }]}>{icon}</Text>
              <Text style={[styles.navText, { color: tab === key ? colors.blue : palette.sub }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Home({ palette, state, dueCount, progressCount, onStart }: any) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={styles.brandRow}>
        <Image source={require('./assets/icon.png')} style={styles.brandLogo} />
        <View>
          <Text style={[styles.brandName, { color: palette.text }]}>LexiRecall</Text>
          <Text style={[styles.eyebrow, { color: palette.sub, marginBottom: 0 }]}>OXFORD 3000 · ACTIVE RECALL</Text>
        </View>
      </View>
      <Text style={[styles.title, { color: palette.text }]}>Chào buổi sáng 👋</Text>
      <View style={[styles.hero, { backgroundColor: colors.navy }]}>
        <Text style={styles.heroLabel}>Đến hạn ôn hôm nay</Text>
        <Text style={styles.heroNumber}>{dueCount}</Text>
        <Pressable style={styles.heroButton} onPress={onStart}><Text style={styles.heroButtonText}>Bắt đầu học</Text></Pressable>
      </View>
      <View style={styles.metricGrid}>
        <Metric palette={palette} value={progressCount} label="Từ đã học" />
        <Metric palette={palette} value={state.history.length} label="Lượt ôn" />
        <Metric palette={palette} value={state.dailyGoal} label="Mục tiêu/ngày" />
        <Metric palette={palette} value={state.vocabulary.length} label="Từ trong bộ" />
      </View>
    </ScrollView>
  );
}

function Metric({ palette, value, label }: any) {
  return <View style={[styles.metric, { backgroundColor: palette.card }]}><Text style={[styles.metricValue, { color: palette.text }]}>{value}</Text><Text style={[styles.metricLabel, { color: palette.sub }]}>{label}</Text></View>;
}

function Review({ palette, state, onToggleStar, onStart }: any) {
  const starredIds: string[] = state.starredIds ?? [];
  const starredWords = state.vocabulary.filter((w: Vocabulary) => starredIds.includes(w.id));
  const due = state.vocabulary.filter((w: Vocabulary) => {
    const p = state.progress[w.id];
    return p && Object.values(p.skills).some((s: any) => s.due <= Date.now());
  });
  return <ScrollView contentContainerStyle={styles.screen}>
    <Text style={[styles.title, { color: palette.text }]}>Ôn tập</Text>
    <Text style={[styles.sectionTitle, { color: palette.text, marginTop: 0 }]}>Từ cần chú ý ({starredWords.length})</Text>
    {starredWords.length === 0 ? <View style={[styles.card, { backgroundColor: palette.card, marginBottom: 12 }]}><Text style={{ color: palette.sub }}>Chưa có từ nào được gắn sao (★).</Text></View> :
      starredWords.map((w: Vocabulary) => (
        <View key={w.id} style={[styles.wordRow, styles.starRow, { backgroundColor: palette.card }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.wordName, { color: palette.text }]}>{w.word} <Text style={[styles.ipa, { color: palette.sub }]}>{w.ipa}</Text></Text>
            <Text style={{ color: palette.sub }}>{w.meaningVi}</Text>
          </View>
          <Pressable onPress={() => onToggleStar(w.id)} style={styles.starBadge}><Text style={{ fontSize: 20, color: colors.amber }}>★</Text></Pressable>
        </View>
      ))}
    <Text style={[styles.sectionTitle, { color: palette.text }]}>Từ cần ôn hôm nay ({due.length})</Text>
    {due.length === 0 ? <View style={[styles.card, { backgroundColor: palette.card }]}><Text style={{ color: palette.text }}>Chưa có từ đến hạn. Hãy học thêm từ mới.</Text></View> :
      due.map((w: Vocabulary) => <View key={w.id} style={[styles.wordRow, { backgroundColor: palette.card }]}><Text style={[styles.wordName, { color: palette.text }]}>{w.word}</Text><Text style={{ color: palette.sub }}>{w.meaningVi}</Text></View>)}
    <Pressable style={[styles.primary, { marginTop: 12 }]} onPress={onStart}><Text style={styles.primaryText}>Luyện ngay</Text></Pressable>
  </ScrollView>;
}

function Stats({ palette, state, onClearHistory, onResetAll }: any) {
  const correctCount = state.history.filter((h: any) => h.correct).length;
  const accuracy = state.history.length ? Math.round(correctCount / state.history.length * 100) : 0;
  const wordById = useMemo(() => {
    const map: Record<string, Vocabulary> = {};
    for (const w of state.vocabulary) map[w.id] = w;
    return map;
  }, [state.vocabulary]);
  const skillLabel = (skill: Skill) =>
    skill === 'spelling' ? 'Nghĩa → từ' : skill === 'meaning' ? 'Từ → nghĩa' : 'Nghe → từ';

  const confirmClearHistory = () => {
    Alert.alert(
      'Xóa lịch sử ôn tập?',
      'Thao tác này sẽ xóa toàn bộ lịch sử, độ chính xác và lượt nghe, nhưng vẫn giữ tiến độ các từ đã học.',
      [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Xóa lịch sử', style: 'destructive', onPress: onClearHistory },
      ],
    );
  };

  const confirmResetAll = () => {
    Alert.alert(
      'Reset toàn bộ thống kê & tiến độ?',
      'Thao tác này sẽ xóa sạch lịch sử ôn tập, tiến độ các từ đã học và danh sách từ đánh dấu ★.',
      [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Reset tất cả', style: 'destructive', onPress: onResetAll },
      ],
    );
  };

  return <ScrollView contentContainerStyle={styles.screen}>
    <Text style={[styles.title, { color: palette.text }]}>Thống kê</Text>
    <View style={styles.metricGrid}>
      <Metric palette={palette} value={`${accuracy}%`} label="Độ chính xác" />
      <Metric palette={palette} value={state.history.filter((h: any) => h.skill === 'listening').length} label="Lượt nghe" />
      <Metric palette={palette} value={state.history.length} label="Tổng lượt ôn" />
      <Metric palette={palette} value={(state.starredIds ?? []).length} label="Từ đánh dấu ★" />
    </View>
    <View style={styles.statsActions}>
      <Pressable
        style={[styles.statsActionBtn, { borderColor: palette.border, backgroundColor: palette.card }]}
        onPress={confirmClearHistory}
      >
        <Text style={[styles.statsActionText, { color: palette.text }]}>Xóa lịch sử</Text>
      </Pressable>
      <Pressable
        style={[styles.statsActionBtn, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}
        onPress={confirmResetAll}
      >
        <Text style={[styles.statsActionText, { color: colors.red }]}>Reset tất cả</Text>
      </Pressable>
    </View>
    <Text style={[styles.sectionTitle, { color: palette.text }]}>Hoạt động gần đây</Text>
    {state.history.length === 0 ? (
      <View style={[styles.card, { backgroundColor: palette.card }]}>
        <Text style={{ color: palette.sub }}>Chưa có hoạt động nào.</Text>
      </View>
    ) : (
      state.history.slice(-8).reverse().map((h: any, i: number) => {
        const w = wordById[h.wordId];
        return (
          <View key={i} style={[styles.wordRow, styles.historyRow, { backgroundColor: palette.card }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.historyWord, { color: palette.text }]}>{w ? w.word : h.wordId}</Text>
              <Text style={{ fontSize: 12, color: palette.sub }}>{skillLabel(h.skill)}</Text>
            </View>
            <View style={[styles.historyBadge, { backgroundColor: h.correct ? '#dcfce7' : '#fee2e2' }]}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: h.correct ? colors.green : colors.red }}>
                {h.correct ? 'Đúng' : 'Sai'} · {String(h.rating).toUpperCase()}
              </Text>
            </View>
          </View>
        );
      })
    )}
  </ScrollView>;
}

function Settings({ palette, state, commit }: any) {
  const [importing, setImporting] = useState(false);
  const importData = async () => {
    setImporting(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
      if (picked.canceled) return;
      const text = await (await fetch(picked.assets[0].uri)).text();
      const json = JSON.parse(text);
      if (!Array.isArray(json)) throw new Error('JSON must be an array');
      commit({ ...state, vocabulary: json });
      Alert.alert('Nhập dữ liệu', `Đã nhập ${json.length} mục.`);
    } catch (e: any) {
      Alert.alert('Không thể nhập', e.message ?? 'File không hợp lệ.');
    } finally { setImporting(false); }
  };
  const exportData = async () => {
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        dailyGoal: state.dailyGoal,
        theme: state.theme,
        accent: state.accent,
        starredIds: state.starredIds ?? [],
        progress: state.progress,
        history: state.history,
      };
      await Share.share({ title: 'Oxford 3000 export', message: JSON.stringify(payload, null, 2) });
    } catch (e: any) {
      Alert.alert('Không thể xuất', e?.message ?? 'Thiết bị không thể mở hộp thoại chia sẻ.');
    }
  };
  return <ScrollView contentContainerStyle={styles.screen}>
    <Text style={[styles.title, { color: palette.text }]}>Cài đặt</Text>
    <View style={[styles.card, { backgroundColor: palette.card }]}>
      <Text style={[styles.settingLabel, { color: palette.text }]}>Từ mới mỗi ngày</Text>
      <View style={styles.goalRow}>{[10,15,20,30,50].map(n => <Pressable key={n} onPress={() => commit({ ...state, dailyGoal: n })} style={[styles.goal, state.dailyGoal === n && styles.goalActive]}><Text style={state.dailyGoal === n ? styles.goalTextActive : { color: palette.text }}>{n}</Text></Pressable>)}</View>
      <Text style={[styles.settingLabel, { color: palette.text }]}>Giọng phát âm</Text>
      <View style={styles.goalRow}>
        <Pressable onPress={() => commit({ ...state, accent: 'uk' })} style={[styles.goal, state.accent === 'uk' && styles.goalActive]}><Text style={state.accent === 'uk' ? styles.goalTextActive : { color: palette.text }}>Anh-Anh</Text></Pressable>
        <Pressable onPress={() => commit({ ...state, accent: 'us' })} style={[styles.goal, state.accent === 'us' && styles.goalActive]}><Text style={state.accent === 'us' ? styles.goalTextActive : { color: palette.text }}>Anh-Mỹ</Text></Pressable>
      </View>
      <Pressable style={[styles.secondary, { borderColor: palette.border }]} onPress={() => commit({ ...state, theme: state.theme === 'light' ? 'dark' : 'light' })}><Text style={{ color: palette.text }}>Chuyển giao diện: {state.theme}</Text></Pressable>
      <Pressable style={[styles.secondary, { borderColor: palette.border }]} onPress={importData}><Text style={{ color: palette.text }}>{importing ? 'Đang đọc…' : 'Nhập JSON từ vựng'}</Text></Pressable>
      <Pressable style={[styles.secondary, { borderColor: palette.border }]} onPress={exportData}><Text style={{ color: palette.text }}>Xuất dữ liệu học tập</Text></Pressable>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  app: { flex: 1 }, content: { flex: 1 }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  screen: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  screenCompact: { paddingHorizontal: 14, paddingTop: 12 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  brandLogo: { width: 40, height: 40, borderRadius: 11 },
  brandName: { fontSize: 17, fontWeight: '800', letterSpacing: 0.2 },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1, marginBottom: 5 },
  title: { fontSize: 26, fontWeight: '800', marginBottom: 16 },
  hero: { borderRadius: 24, padding: 20, marginBottom: 14 },
  heroLabel: { color: '#cbd5e1', fontSize: 15 }, heroNumber: { color: '#fff', fontSize: 52, fontWeight: '800' },
  heroButton: { backgroundColor: '#fff', alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12 },
  heroButtonText: { color: colors.navy, fontWeight: '800' },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: { flexBasis: '47%', flexGrow: 1, borderRadius: 16, padding: 16 },
  metricValue: { fontSize: 24, fontWeight: '800' }, metricLabel: { color: colors.muted, marginTop: 4 },
  card: { borderRadius: 20, padding: 16 }, promptRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  promptMain: { flex: 1, gap: 6 },
  promptActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  prompt: { fontSize: 21, fontWeight: '700' }, promptWord: { fontSize: 30, fontWeight: '800' },
  posBadge: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  posText: { fontSize: 12, fontWeight: '700' },
  iconButton: { backgroundColor: '#dbeafe', width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }, iconText: { fontSize: 20 },
  starActive: { backgroundColor: '#fef3c7' },
  actionStack: { gap: 8 },
  nextButton: { borderWidth: 1, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  nextButtonText: { fontSize: 15, fontWeight: '700' },
  starRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  starBadge: { padding: 8 },
  learnHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  filterToggleBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  filterToggleText: { fontSize: 12, fontWeight: '700' },
  filterBox: { borderWidth: 1, borderRadius: 14, padding: 10, marginBottom: 8 },
  filterDoneBtn: { alignItems: 'center', paddingVertical: 4 },
  filterDoneText: { fontSize: 12, fontWeight: '700', color: colors.blue },
  filterSummaryBar: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 6 },
  filterSummaryText: { fontSize: 12, fontWeight: '600' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chunkScroll: { gap: 6, paddingBottom: 6 },
  chunkMeta: { fontSize: 12, fontWeight: '700', marginBottom: 8 },
  chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  chipActive: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { fontSize: 12, fontWeight: '700' },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, marginBottom: 6, overflow: 'hidden' },
  segmentButton: { flex: 1, paddingVertical: 6, alignItems: 'center' }, segmentActive: { backgroundColor: colors.blue },
  segmentText: { fontSize: 11, fontWeight: '700', color: colors.muted },
  input: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, height: 54, fontSize: 18, marginBottom: 12 },
  primary: { backgroundColor: colors.blue, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  answerMeta: { marginBottom: 12 }, result: { fontWeight: '800', fontSize: 16 }, answerWord: { fontSize: 24, fontWeight: '800', marginTop: 4 }, ipa: { fontSize: 15, fontWeight: '400' },
  detail: { borderRadius: 12, padding: 10, marginBottom: 8 }, detailText: { fontSize: 14, marginBottom: 4 }, detailSub: { fontSize: 13, marginBottom: 0 },
  rateLabel: { textAlign: 'center', fontWeight: '700', marginBottom: 6 },
  ratingRow: { flexDirection: 'row', gap: 6 }, rating: { flex: 1, alignItems: 'center', borderRadius: 10, paddingVertical: 10 }, ratingText: { fontSize: 11, fontWeight: '800' },
  stickyFooter: { borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 8 },
  nav: { height: 68, flexDirection: 'row', borderTopWidth: 1 },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center' }, navIcon: { fontSize: 20, color: colors.muted }, navText: { fontSize: 10, marginTop: 3 },
  wordRow: { borderRadius: 14, padding: 14, marginBottom: 8 }, wordName: { fontSize: 18, fontWeight: '800' },
  historyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  historyWord: { fontSize: 16, fontWeight: '700' },
  historyBadge: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  statsActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  statsActionBtn: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  statsActionText: { fontSize: 13, fontWeight: '700' },
  sectionTitle: { fontSize: 18, fontWeight: '800', marginTop: 18, marginBottom: 8 },
  settingLabel: { fontWeight: '800', marginBottom: 8, marginTop: 8 }, goalRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 },
  goal: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 }, goalActive: { backgroundColor: colors.blue, borderColor: colors.blue },
  goalTextActive: { color: '#fff', fontWeight: '800' }, secondary: { borderWidth: 1, borderRadius: 12, padding: 13, marginTop: 8 },
});
