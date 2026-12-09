import type { SetSummary } from '../analysis/summary';

const KEY = 'formcheck.history.v1';
const MAX = 100;

export function loadHistory(): SetSummary[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function saveSet(s: SetSummary) {
  const all = [s, ...loadHistory()].slice(0, MAX);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function clearHistory() {
  localStorage.removeItem(KEY);
}
