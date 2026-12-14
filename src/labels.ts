/** Shorten text with an ellipsis so that it measures at most `maxWidth`. */
export function fitText(text: string, maxWidth: number, widthOf: (s: string) => number): string {
  if (widthOf(text) <= maxWidth) {
    return text;
  }
  const chars = [...text];
  let lo = 1; // always keep one character
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (widthOf(chars.slice(0, mid).join('').trimEnd() + '…') <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return chars.slice(0, lo).join('').trimEnd() + '…';
}
