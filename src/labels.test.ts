import { fitText } from './labels';

const perChar = (s: string) => [...s].length * 10;

describe('fitText', () => {
  it('leaves text that fits alone', () => {
    expect(fitText('site 10', 70, perChar)).toBe('site 10');
  });
  it('shortens to the longest that fits', () => {
    expect(fitText('valley floor', 80, perChar)).toBe('valley…');
    expect(fitText('abcdefgh', 50, perChar)).toBe('abcd…');
  });
  it('always keeps one character', () => {
    expect(fitText('abc', 1, perChar)).toBe('a…');
  });
});
