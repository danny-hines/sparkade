/** Words in lines of at most `width` letters, a long word cut; no more than
 * `most` lines, the last one ending in dots when there was more. Every letter
 * of the menu's typeface is as wide as every other. */
export function wrapWords(text: string, width: number, most = Infinity): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    if (line && line.length + 1 + rest.length > width) {
      lines.push(line);
      line = '';
    }
    while (rest.length > width) {
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    line = line ? `${line} ${rest}` : rest;
  }
  if (line) lines.push(line);
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, most);
  const last = kept[most - 1]!;
  kept[most - 1] = `${last.slice(0, width - 3).trimEnd()}...`;
  return kept;
}

export const quoted = (words: string): string => `"${words}"`;
