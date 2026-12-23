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
  chords: { icon: '🎼', name: 'Chord charts', what: 'Play from chord names or a lead sheet, on your own or with a band', group: 'Make music', Component: lazy(() => import('./ChordCharts').then((m) => ({ default: m.ChordCharts }))) },
} satisfies Record<string, Tool>;

export type ToolId = keyof typeof TOOLS;
