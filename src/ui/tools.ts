import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { Song } from '../music/types';
import type { PlayerPreset } from './Player';

/** The training and music tools that open from the Exercises page. */

export interface ToolProps {
  /** Every piece: the player's own, then the built-in ones. */
  songs: Song[];
  onExit: () => void;
  onPlay: (song: Song, preset?: PlayerPreset) => void;
  onSave: (song: Song) => Promise<void>;
  onOpenTool: (id: ToolId) => void;
  /** A shared file to open, when the tool was started with one. */
  file?: unknown;
}

export interface Tool {
  icon: string;
  name: string;
  what: string;
  group: 'Learn and train' | 'Make music' | 'Plan and share';
  Component: LazyExoticComponent<ComponentType<ToolProps>>;
}

export const TOOLS = {
  games: { icon: '👁', name: 'Note-reading games', what: 'Name notes, find keys and read key signatures against the clock', group: 'Learn and train', Component: lazy(() => import('./NoteGames').then((m) => ({ default: m.NoteGames }))) },
  rhythm: { icon: '👏', name: 'Rhythm trainer', what: 'Tap rhythms you see, or clap back rhythms you hear', group: 'Learn and train', Component: lazy(() => import('./RhythmTrainer').then((m) => ({ default: m.RhythmTrainer }))) },
  theory: { icon: '🎓', name: 'Theory lessons', what: 'Scales, chords, keys and cadences, each with sounds and questions', group: 'Learn and train', Component: lazy(() => import('./TheoryLessons').then((m) => ({ default: m.TheoryLessons }))) },
  touch: { icon: '🪶', name: 'Touch and evenness', what: 'Loud and soft on cue, even scales, a singing top note (MIDI)', group: 'Learn and train', Component: lazy(() => import('./TouchTrainer').then((m) => ({ default: m.TouchTrainer }))) },
  sight: { icon: '📖', name: 'Sight-reading test', what: 'Five new pieces that adapt to you, and your reading level', group: 'Learn and train', Component: lazy(() => import('./SightTest').then((m) => ({ default: m.SightTest }))) },
  metronome: { icon: '⏲', name: 'Metronome', what: 'Tap tempo, patterns, gradual speed-up and silent bars', group: 'Learn and train', Component: lazy(() => import('./MetronomePage').then((m) => ({ default: m.MetronomePage }))) },
  together: { icon: '🌍', name: 'Play with a friend online', what: 'Live duets and challenges between two devices, with an invite code', group: 'Make music', Component: lazy(() => import('./Together').then((m) => ({ default: m.Together }))) },
  free: { icon: '🎷', name: 'Free play and jam', what: 'See the chords and key you play, keep ideas, jam with a band', group: 'Make music', Component: lazy(() => import('./FreePlay').then((m) => ({ default: m.FreePlay }))) },
  video: { icon: '▶', name: 'Play along with YouTube', what: 'Open a video by its link, slow it down and repeat a part', group: 'Make music', Component: lazy(() => import('./VideoPlay').then((m) => ({ default: m.VideoPlay }))) },
  chords: { icon: '🎼', name: 'Chord charts', what: 'Play from chord names or a lead sheet, on your own or with a band', group: 'Make music', Component: lazy(() => import('./ChordCharts').then((m) => ({ default: m.ChordCharts }))) },
  recital: { icon: '🎤', name: 'Recital planner', what: 'Pick a date and a piece, and get a goal for every day until then', group: 'Plan and share', Component: lazy(() => import('./RecitalPlanner').then((m) => ({ default: m.RecitalPlanner }))) },
  journal: { icon: '📓', name: 'Practice journal', what: 'What you played each day, with your own notes, mood and goals', group: 'Plan and share', Component: lazy(() => import('./Journal').then((m) => ({ default: m.Journal }))) },
  lessons: { icon: '✉', name: 'Lessons and sharing', what: 'Lessons from a teacher, results and feedback, and performances from friends', group: 'Plan and share', Component: lazy(() => import('./Lessons').then((m) => ({ default: m.Lessons }))) },
  family: { icon: '👪', name: 'Family dashboard', what: 'Everyone’s streak, minutes and stars on one page', group: 'Plan and share', Component: lazy(() => import('./Family').then((m) => ({ default: m.Family }))) },
  certificates: { icon: '🏅', name: 'Certificates', what: 'Print one for an exam, three stars or a long streak', group: 'Plan and share', Component: lazy(() => import('./Certificates').then((m) => ({ default: m.Certificates }))) },
} satisfies Record<string, Tool>;

export type ToolId = keyof typeof TOOLS;
