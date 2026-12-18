/**
 * Turns Jest's coverage/coverage-summary.json into a Markdown table: the
 * total, then one row per folder. CI appends it to the run's summary page.
 *
 *   node scripts/coverage-summary.mjs [coverage/coverage-summary.json]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const file = process.argv[2] || 'coverage/coverage-summary.json';
const summary = JSON.parse(readFileSync(file, 'utf8'));
const metrics = ['lines', 'statements', 'functions', 'branches'];
const root = process.cwd() + path.sep;

const folders = new Map();
for (const [key, data] of Object.entries(summary)) {
  if (key === 'total') {
    continue;
  }
  const folder = path.dirname(key.replace(root, '')) || '.';
  const sums = folders.get(folder) || {};
  for (const metric of metrics) {
    const { total, covered } = data[metric];
    sums[metric] = sums[metric] || { total: 0, covered: 0 };
    sums[metric].total += total;
    sums[metric].covered += covered;
  }
  folders.set(folder, sums);
}

const percent = ({ total, covered }) =>
  total === 0 ? 100 : (covered / total) * 100;
const cell = counts => {
  const value = percent(counts);
  const mark = value >= 80 ? '🟢' : value >= 60 ? '🟡' : '🔴';
  return `${mark} ${value.toFixed(1)}%`;
};
const row = (name, data) =>
  `| ${name} | ${metrics.map(metric => cell(data[metric])).join(' | ')} |`;

const lines = [
  '### Unit test coverage',
  '',
  '| | Lines | Statements | Functions | Branches |',
  '|---|---|---|---|---|',
  row('**Total**', summary.total),
  ...[...folders.keys()]
    .sort()
    .map(folder => row(`\`${folder}\``, folders.get(folder))),
  '',
  'The full report is in the `coverage-report` artifact (open `lcov-report/index.html`).',
];
console.log(lines.join('\n'));
