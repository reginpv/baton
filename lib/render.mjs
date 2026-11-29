import { getPath } from './util.mjs';

/**
 * Fills {{dotted.keys}} from ctx. A key with no value is an error, so a typo in a
 * template fails the sync instead of shipping a blank. Single pass: a value that
 * itself contains {{…}} (Gemini's {{args}}) is left as it is.
 */
export function render(text, ctx, where = 'template') {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const v = getPath(ctx, key);
    if (v === undefined || v === null) throw new Error(`${where}: nothing to fill {{${key}}} with`);
    return Array.isArray(v) ? v.join(', ') : String(v);
  });
}

const MARKERS = {
  html: (id) => [`<!-- baton:begin ${id} -->`, `<!-- baton:end ${id} -->`],
  hash: (id) => [`# baton:begin ${id}`, `# baton:end ${id}`],
};

export function blockText(id, body, style = 'html') {
  const [b, e] = MARKERS[style](id);
  const inner = body.trim();
  return inner ? `${b}\n${inner}\n${e}` : `${b}\n${e}`;
}

export function findBlock(text, id, style = 'html') {
  const [b, e] = MARKERS[style](id);
  const i = text.indexOf(b);
  if (i < 0) return null;
  const j = text.indexOf(e, i);
  if (j < 0) throw new Error(`block "${id}" has a begin marker and no end marker`);
  return { start: i, end: j + e.length };
}

/** The range of a markdown section: its heading line up to the next heading of the same or a higher level, ignoring code fences. */
export function findSection(text, heading) {
  const level = /^#+/.exec(heading)[0].length;
  const lines = text.split('\n');
  let start = -1;
  let fence = false;
  let offset = 0;
  const offsets = [];
  for (const l of lines) {
    offsets.push(offset);
    offset += l.length + 1;
  }
  let endLine = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (fence) continue;
    const m = /^(#+)\s/.exec(l);
    if (start < 0) {
      if (l.trim() === heading.trim()) start = i;
    } else if (m && m[1].length <= level) {
      endLine = i;
      break;
    }
  }
  if (start < 0) return null;
  // Leave trailing blank lines and HTML comments (another tool's block markers) outside the section.
  while (endLine - 1 > start && /^\s*(<!--.*-->)?\s*$/.test(lines[endLine - 1])) endLine--;
  return { start: offsets[start], end: endLine < lines.length ? offsets[endLine] : text.length };
}
