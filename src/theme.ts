import { useColorScheme } from 'react-native';

import type { Severity } from './analysis/rules';

const light = {
  background: '#f2f2f7',
  card: '#fff',
  text: '#000',
  muted: '#6e6e73',
  border: '#d1d1d6',
  accent: '#007aff',
  accentText: '#fff',
  good: '#248a3d',
  danger: '#d70015',
  severity: {
    low: '#b25000',
    medium: '#c93400',
    high: '#d70015',
  } as Record<Severity, string>,
  severityBg: {
    low: '#fff4e5',
    medium: '#ffe9dc',
    high: '#ffe5e7',
  } as Record<Severity, string>,
};

const dark: typeof light = {
  background: '#000',
  card: '#1c1c1e',
  text: '#fff',
  muted: '#98989d',
  border: '#38383a',
  accent: '#0a84ff',
  accentText: '#fff',
  good: '#30d158',
  danger: '#ff453a',
  severity: {
    low: '#ffb340',
    medium: '#ff9f0a',
    high: '#ff6961',
  },
  severityBg: {
    low: '#3a2a0d',
    medium: '#3d240a',
    high: '#3f1513',
  },
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}
