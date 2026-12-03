import type { Token } from 'marked';

interface MathInlineToken {
  type: 'mathInline';
  text: string;
  raw: string;
}

const parenthesizedMath = /^\\\((.+?)\\\)/;
const inlineMathRegex = /^\$(?!\s)(.+?)(?<!\s)\$(?!\d)/;

export const mathInlineExtension = {
  name: 'mathInline',
  level: 'inline',
  start(src: string) {
    const match = /\\\(.+?\\\)|(?:^| )\$(?!\s)(.+?)(?<!\s)\$(?!\d)/.exec(src);
    return match && match.index + (match[0].startsWith(' ') ? 1 : 0);
  },
  tokenizer(src: string): MathInlineToken | undefined {
    const match = parenthesizedMath.exec(src) ?? inlineMathRegex.exec(src);

    if (match) {
      return {
        type: 'mathInline',
        raw: match[0],
        text: match[1]?.trim(),
      };
    }
  },
  renderer(token: Token) {
    const mathInlineToken = token as MathInlineToken;
    const latex = mathInlineToken.text
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');

    return `<span data-type="${mathInlineToken.type}" data-katex="true">${latex}</span>`;
  },
};
