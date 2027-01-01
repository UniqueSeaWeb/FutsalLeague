import { expect, test } from 'vitest';
import { splitPhrases } from './phrases';

test.each([
  ['2026年度第1回本社部フットサルリーグ', ['2026年度', '第1回', '本社部', 'フットサルリーグ']],
  ['第2回 本社部フットサルリーグ', ['第2回', ' ', '本社部', 'フットサルリーグ']],
  ['本社部第10回フットサル大会（春）', ['本社部', '第10回', 'フットサル', '大会', '（春）']],
  ['IT・デジタルCUP 2026', ['IT・', 'デジタル', 'CUP', ' ', '2026']],
])('%s をまとまりに分ける', (text, expected) => {
  expect(splitPhrases(text)).toEqual(expected);
});

test('どの文字も失わない', () => {
  for (const text of ['', '【特別】みんなの大会!! ★2027 ', '（（', '𠮷野杯👍']) expect(splitPhrases(text).join('')).toBe(text);
});
