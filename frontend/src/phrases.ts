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
