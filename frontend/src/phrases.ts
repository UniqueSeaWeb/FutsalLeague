const COUNT = '第\\s*[0-9０-９一二三四五六七八九十]+\\s*[回節期]';
const OPEN = '[（(「『【]*';
const CLOSE = '[）)」』】、。・!！?？]*';
// 「2026年度」「第1回」、カタカナ語、英数字、漢字とそれに続くひらがなを、それぞれ1まとまりとして扱う
const PHRASE = new RegExp(
  `\\s+|${OPEN}(?:[0-9０-９]+年度?|${COUNT}|[ァ-ヺー]+|[\\p{Script=Latin}0-9０-９.&'’-]+|(?:(?!${COUNT})[\\p{Script=Han}々])+[ぁ-ゖー]*|[ぁ-ゖー]+|.)${CLOSE}`,
  'gsu',
);

/** 大会名などの短い見出しを、途中で改行したくないまとまりに分ける。つなげると元の文字列に戻る */
export const splitPhrases = (text: string): string[] => text.match(PHRASE) ?? [];

const TAIL = 8;

/** 名前を前半と後半に分ける。「営業企画部A」と「営業企画部B」のように末尾だけ違う名前もあるので、後半は省略せずに入る長さにする */
export function splitEnds(text: string): [head: string, tail: string] {
  const phrases = splitPhrases(text);
  const chars = [...text];
  const lengths = phrases.slice(1).flatMap((p, i) => {
    const tail = phrases.slice(i + 1).join('');
    return p.trim() && [...tail].length <= TAIL ? [[...tail].length] : [];
  });
  const middle = chars.length / 2;
  const tail = lengths.length
    ? lengths.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a))
    : chars.length > TAIL ? Math.min(TAIL, Math.ceil(middle)) : 0;
  return [chars.slice(0, chars.length - tail).join(''), chars.slice(chars.length - tail).join('')];
}
