const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

const unescapeXml = (text: string) =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name: string) => {
    if (name[0] !== "#") return ENTITIES[name] ?? entity;
    return String.fromCodePoint(Number(name[1] === "x" ? `0${name.slice(1)}` : name.slice(1)));
  });

/** The text elements of one flat XML element, by name. Enough for what 1.0 sends. */
export function xmlFields(xml: string): Record<string, string> {
  const elements = xml.matchAll(/<(\w+)>([^<]*)<\/\1>/g);
  return Object.fromEntries([...elements].map(([, name, text]) => [name!, unescapeXml(text!)]));
}
