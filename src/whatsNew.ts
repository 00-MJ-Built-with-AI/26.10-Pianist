import type { ToolId } from './ui/tools';

export interface NewsItem {
  icon: string;
  title: string;
  what: string;
  tool?: ToolId;
}
export interface NewsEntry {
  /** Goes up by one with every entry. */
  n: number;
  date: string;
  items: NewsItem[];
}

/** Newest first. Shown once after an update, and from the version text at the top right. */
export const WHATS_NEW: NewsEntry[] = [
  {
    n: 3,
    date: '2026-12-24',
    items: [
      { icon: '🌍', title: 'Play with a friend online', what: 'Live duets and challenges between two devices, with an invite code.', tool: 'together' },
      { icon: '✏', title: 'Pencil on the sheet music', what: 'Draw, highlight and write on any piece. Your marks are saved and printed with it.' },
      { icon: '✉', title: 'Lessons and sharing', what: 'Lessons from a teacher, results and feedback, all sent as files.', tool: 'lessons' },
      { icon: '↗', title: 'Share a performance', what: 'Use the Share button on any report. It opens in your friend’s Pianist.' },
    ],
  },
  {
    n: 1,
    date: '2026-12-24',
    items: [
      { icon: '▶', title: 'Play along with YouTube', what: 'Paste a link, slow it down and repeat the hard part.', tool: 'video' },
      { icon: '🎙', title: 'Voice commands', what: 'Say “start”, “slower”, “again” or “bar 12”. Switch it on in Settings, Hands-free.' },
      { icon: '👁', title: 'Note-reading games', what: 'Name notes and find keys against the clock.', tool: 'games' },
      { icon: '👏', title: 'Rhythm trainer', what: 'Tap what you see, or clap back what you hear.', tool: 'rhythm' },
      { icon: '🎓', title: 'Theory lessons', what: '15 short lessons with sounds and questions.', tool: 'theory' },
      { icon: '📖', title: 'Sight-reading test', what: 'Find your reading level in five short pieces.', tool: 'sight' },
      { icon: '🪶', title: 'Touch and evenness', what: 'Loud, soft and even playing, measured by MIDI.', tool: 'touch' },
      { icon: '🎷', title: 'Free play and jam', what: 'See the chords you play, keep ideas, play with a band.', tool: 'free' },
      { icon: '🎼', title: 'Chord charts', what: 'Play from chord names or a lead sheet.', tool: 'chords' },
      { icon: '🥁', title: 'Backing band, duet partner and sound recording', what: 'On the practice screen of every piece.' },
      { icon: '✂', title: 'Simplify a piece', what: 'An easier version, or a new left hand, saved as a copy.' },
      { icon: '🎤', title: 'Recital planner', what: 'Pick a date and get a goal for every day.', tool: 'recital' },
      { icon: '📓', title: 'Practice journal', what: 'Fills in by itself; add notes, mood and goals.', tool: 'journal' },
      { icon: '👪', title: 'Family dashboard and certificates', what: 'Everyone’s progress on one page, and something to hang on the wall.', tool: 'family' },
      { icon: '⏲', title: 'Metronome', what: 'Tap tempo, patterns and silent bars.', tool: 'metronome' },
      { icon: 'A', title: 'Easier to read and use', what: 'Larger text, a theme that follows your computer, and full keyboard control. See Settings, Look.' },
    ],
  },
];

const KEY = 'pianist.newsSeen';
const LATEST = WHATS_NEW[0].n;

/** The entries this device hasn't shown yet. Someone new to the app sees none. */
export function unseenNews(): NewsEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) {
      const known = Object.keys(localStorage).some((k) => k.startsWith('pianist.'));
      if (!known) markNewsSeen();
      return known ? WHATS_NEW : [];
    }
    return WHATS_NEW.filter((e) => e.n > Number(raw));
  } catch {
    return [];
  }
}

export function markNewsSeen(): void {
  try {
    localStorage.setItem(KEY, String(LATEST));
  } catch {
    // shown again next time
  }
}
