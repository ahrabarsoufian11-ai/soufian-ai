// Pure helpers for parsing code blocks and exporting downloadable files from AI Chat messages.

const LANG_EXT = {
  json: ['json', 'application/json'],
  markdown: ['md', 'text/markdown;charset=utf-8'],
  md: ['md', 'text/markdown;charset=utf-8'],
  txt: ['txt', 'text/plain;charset=utf-8'],
  text: ['txt', 'text/plain;charset=utf-8'],
  plaintext: ['txt', 'text/plain;charset=utf-8'],
  javascript: ['js', 'text/javascript;charset=utf-8'],
  js: ['js', 'text/javascript;charset=utf-8'],
  jsx: ['jsx', 'text/javascript;charset=utf-8'],
  typescript: ['ts', 'text/typescript;charset=utf-8'],
  ts: ['ts', 'text/typescript;charset=utf-8'],
  tsx: ['tsx', 'text/typescript;charset=utf-8'],
  python: ['py', 'text/x-python;charset=utf-8'],
  py: ['py', 'text/x-python;charset=utf-8'],
  html: ['html', 'text/html;charset=utf-8'],
  css: ['css', 'text/css;charset=utf-8'],
  svg: ['svg', 'image/svg+xml;charset=utf-8'],
  xml: ['xml', 'application/xml;charset=utf-8'],
  csv: ['csv', 'text/csv;charset=utf-8'],
  sql: ['sql', 'application/sql;charset=utf-8'],
  bash: ['sh', 'text/x-shellscript;charset=utf-8'],
  sh: ['sh', 'text/x-shellscript;charset=utf-8'],
  yaml: ['yml', 'text/yaml;charset=utf-8'],
  yml: ['yml', 'text/yaml;charset=utf-8'],
};

export function langInfo(rawLang = '') {
  const clean = rawLang.trim().toLowerCase();
  const [langPart, filePart] = clean.split(':');
  const [ext, mime] = LANG_EXT[langPart] || [langPart && /^[a-z0-9]{1,8}$/.test(langPart) ? langPart : 'txt', 'text/plain;charset=utf-8'];
  return { lang: langPart || 'text', ext, mime, explicitFile: filePart || '' };
}

export function detectFilename(code, rawLang = '', index = 1) {
  const { lang, ext, mime, explicitFile } = langInfo(rawLang);
  if (explicitFile && /^[\w.\-]+$/.test(explicitFile)) return { filename: explicitFile, lang, ext, mime };
  const firstLine = (code.split('\n', 1)[0] || '').trim();
  const m = firstLine.match(/^(?:\/\/|#|\/\*|<!--)\s*(?:file(?:name)?:\s*)?([a-zA-Z0-9_\-]+\.[a-zA-Z0-9]{1,8})\s*(?:\*\/|-->)?$/);
  if (m) return { filename: m[1], lang, ext, mime };
  return { filename: `soufian-ai-${index}.${ext}`, lang, ext, mime };
}

export function parseMessageBlocks(text = '') {
  const blocks = [];
  const re = /```([^\n`]*)\n([\s\S]*?)```/g;
  let last = 0;
  let codeIdx = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      const t = text.slice(last, m.index);
      if (t.trim()) blocks.push({ type: 'text', content: t });
    }
    codeIdx++;
    const meta = detectFilename(m[2], m[1], codeIdx);
    blocks.push({ type: 'code', content: m[2], ...meta });
    last = re.lastIndex;
  }
  if (last < text.length) {
    const t = text.slice(last);
    if (t.trim()) blocks.push({ type: 'text', content: t });
  }
  if (!blocks.length && text) blocks.push({ type: 'text', content: text });
  return blocks;
}

export function extractJsonContent(text = '') {
  const blocks = parseMessageBlocks(text);
  for (const b of blocks) {
    if (b.type === 'code' && (b.ext === 'json' || b.content.trim().startsWith('{') || b.content.trim().startsWith('['))) {
      try {
        return JSON.stringify(JSON.parse(b.content), null, 2);
      } catch { /* try next */ }
    }
  }
  try {
    return JSON.stringify(JSON.parse(text.trim()), null, 2);
  } catch {
    return JSON.stringify({ role: 'assistant', content: text, exportedAt: new Date().toISOString() }, null, 2);
  }
}

export function downloadFile(content, filename, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
