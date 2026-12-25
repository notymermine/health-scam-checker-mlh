// Small non-validating XML reader for EFetch. Never resolves entities or external DTDs.
export interface XmlNode { name: string; children: XmlNode[]; text: string }
const decode = (s: string): string => s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, key: string) => {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  if (!key.startsWith('#')) return entities[key] ?? all;
  const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '', children: [], text: '' }; const stack = [root];
  for (const token of xml.match(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<[^>]*>|[^<]+/g) ?? []) {
    const parent = stack.at(-1)!;
    if (token.startsWith('<![CDATA[')) { parent.text += token.slice(9, -3); continue; }
    if (/^<(!|\?)/.test(token)) continue;
    if (token.startsWith('</')) {
      const node = stack.pop();
      if (!node || node.name !== token.slice(2, -1).trim() || !stack.length) throw new Error('Malformed XML');
      stack.at(-1)!.text += node.text;
    } else if (token.startsWith('<')) {
      const name = /^<([^\s/>]+)/.exec(token)?.[1]; if (!name) throw new Error('Malformed XML');
      const node = { name, children: [], text: '' }; parent.children.push(node);
      if (!token.endsWith('/>')) stack.push(node);
    } else parent.text += decode(token);
  }
  if (stack.length !== 1) throw new Error('Incomplete XML');
  return root;
}
export function nodes(node: XmlNode, name: string): XmlNode[] {
  return node.children.flatMap(child => child.name === name ? [child] : nodes(child, name));
}
export const value = (node: XmlNode, name: string): string | undefined => nodes(node, name)[0]?.text.trim() || undefined;
