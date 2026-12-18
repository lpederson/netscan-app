/** "just now", "5 min ago", "3 h ago", or a date for older times. */
export function timeAgo(time: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours} h ago`;
  }
  return new Date(time).toLocaleDateString();
}

export function clockTime(time: number): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** "2 lookups", "1 lookup"; `many` for irregular plurals. */
export function plural(count: number, word: string, many?: string): string {
  const form = count === 1 ? word : many ?? `${word}s`;
  return `${count.toLocaleString()} ${form}`;
}
