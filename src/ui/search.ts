export interface Option {
  /** The API name: what ends up in the box. */
  value: string;
  label: string;
}

/** Options whose API name or label contains the text; those starting with it come first. */
export function search(options: Option[], text: string): Option[] {
  const typed = text.trim().toLowerCase();
  if (!typed) return options;
  const starting: Option[] = [];
  const containing: Option[] = [];
  for (const option of options) {
    const names = [option.value.toLowerCase(), option.label.toLowerCase()];
    if (names.some((name) => name.startsWith(typed))) starting.push(option);
    else if (names.some((name) => name.includes(typed))) containing.push(option);
  }
  return [...starting, ...containing];
}

/** The one option the text names in full, by API name or else by label. */
export function exact(options: Option[], text: string): Option | undefined {
  const typed = text.trim().toLowerCase();
  const byValue = options.find((o) => o.value.toLowerCase() === typed);
  if (byValue) return byValue;
  const byLabel = options.filter((o) => o.label.toLowerCase() === typed);
  return byLabel.length === 1 ? byLabel[0] : undefined;
}
