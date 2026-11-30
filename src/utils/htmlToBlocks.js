// utils/htmlToBlocks.js
// Tiny, dependency-free HTML -> "blocks" converter used to show admin-written descriptions
// (e.g. "<p>this is service description</p>") as styled React Native text.
//
//   parseHtmlToBlocks(html) -> [{ kind, level?, ordered?, marker?, depth?, runs: [{ text, bold, italic, underline, strike, code, href }] }]
//   htmlToPlainText(html)   -> single-line plain string, handy for 2-line previews.
//
// kind: 'p' | 'h' | 'li' | 'quote' | 'hr'
// Handles: p, div, br, h1-h6, strong/b, em/i, u, s/strike/del, a, code, ul/ol/li (nested),
// blockquote, hr, span (bold / italic / underline via inline style), HTML entities, plain text with
// newlines, and descriptions that were stored escaped (&lt;p&gt;...). Scripts/styles are dropped.

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'wbr']);
const SKIP_TAGS = new Set(['script', 'style', 'head', 'title', 'noscript', 'iframe', 'svg']);
const BLOCK_TAGS = new Set([
    'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'pre', 'figure', 'table', 'tr',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'hr',
]);

const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
    hellip: '…', bull: '•', middot: '·', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
    copy: '©', reg: '®', trade: '™', rupee: '₹', times: '×', deg: '°', plusmn: '±',
};

export function decodeEntities(str) {
    return String(str).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, code) => {
        if (code[0] === '#') {
            const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
            if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff) return m;
            try { return String.fromCodePoint(n); } catch { return m; }
        }
        const v = NAMED_ENTITIES[code.toLowerCase()];
        return v === undefined ? m : v;
    });
}

// ─── 1. HTML string -> tiny DOM tree ─────────────────────────────────────────
function parseAttrs(raw) {
    const attrs = {};
    const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let m;
    while ((m = re.exec(raw))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
    return attrs;
}

function buildTree(html) {
    const root = { tag: '#root', attrs: {}, children: [] };
    const stack = [root];
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</g;
    let m;
    while ((m = re.exec(html))) {
        const top = stack[stack.length - 1];
        const tok = m[0];
        if (tok.startsWith('<!--')) continue;
        if (m[2] === undefined) {
            top.children.push({ text: tok });
            continue;
        }
        const closing = m[1] === '/';
        const tag = m[2].toLowerCase();
        if (closing) {
            for (let i = stack.length - 1; i > 0; i--) {
                if (stack[i].tag === tag) { stack.length = i; break; }
            }
            continue;
        }
        // A new <li> / <p> implicitly closes an unclosed one of the same kind.
        if (tag === 'li' || tag === 'p') {
            for (let i = stack.length - 1; i > 0; i--) {
                if (stack[i].tag === 'ul' || stack[i].tag === 'ol') break;
                if (stack[i].tag === tag) { stack.length = i; break; }
            }
        }
        const node = { tag, attrs: parseAttrs(m[3] || ''), children: [] };
        stack[stack.length - 1].children.push(node);
        const selfClosed = tok.endsWith('/>');
        if (!VOID_TAGS.has(tag) && !selfClosed) stack.push(node);
    }
    return root;
}

// ─── 2. Tree -> flat list of blocks ──────────────────────────────────────────
function styleFlags(styleAttr) {
    const flags = {};
    if (!styleAttr) return flags;
    const s = styleAttr.toLowerCase();
    if (/font-weight\s*:\s*(bold|[6-9]00)/.test(s)) flags.bold = true;
    if (/font-style\s*:\s*italic/.test(s)) flags.italic = true;
    if (/text-decoration[^;]*underline/.test(s)) flags.underline = true;
    if (/text-decoration[^;]*line-through/.test(s)) flags.strike = true;
    return flags;
}

function isSafeHref(href) {
    return /^(https?:\/\/|mailto:|tel:)/i.test((href || '').trim());
}

export function parseHtmlToBlocks(input) {
    let html = input == null ? '' : String(input);
    if (!html.trim()) return [];

    const hasTags = /<\/?[a-zA-Z][^>]*>/.test(html);
    if (!hasTags && /&lt;\/?[a-zA-Z]/.test(html)) {
        // Stored escaped (e.g. "&lt;p&gt;text&lt;/p&gt;"): unescape once so it can be parsed.
        html = decodeEntities(html);
    } else if (!hasTags) {
        // Plain text: keep the author's line breaks.
        html = html
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .split(/\r?\n/).map((line) => `<p>${line}</p>`).join('');
    }

    const tree = buildTree(html);
    const blocks = [];
    let runs = [];
    let current = { kind: 'p' };
    const listStack = [];
    let quoteDepth = 0;

    const flush = () => {
        if (runs.length) {
            // Trim outer whitespace, then drop runs that became empty.
            runs[0] = { ...runs[0], text: runs[0].text.replace(/^\s+/, '') };
            const last = runs.length - 1;
            runs[last] = { ...runs[last], text: runs[last].text.replace(/\s+$/, '') };
            const kept = runs.filter((r) => r.text.length > 0);
            if (kept.length) {
                blocks.push({
                    ...current,
                    quote: quoteDepth > 0 || undefined,
                    runs: kept,
                });
            }
        }
        runs = [];
        current = { kind: 'p' };
    };

    const pushText = (raw, fmt) => {
        let text = decodeEntities(raw.replace(/[ \t\r\n\f]+/g, ' '));
        if (!text) return;
        const prev = runs[runs.length - 1];
        if (text.startsWith(' ') && (!prev || /\s$/.test(prev.text))) text = text.replace(/^ +/, '');
        if (!text) return;
        runs.push({ text, ...fmt });
    };

    const walk = (node, fmt) => {
        if (node.text !== undefined) {
            pushText(node.text, fmt);
            return;
        }
        const { tag, attrs } = node;
        if (SKIP_TAGS.has(tag)) return;

        if (tag === 'br') {
            runs.push({ text: '\n', ...fmt });
            return;
        }
        if (tag === 'hr') {
            flush();
            blocks.push({ kind: 'hr', runs: [] });
            return;
        }
        if (tag === 'img' || VOID_TAGS.has(tag)) return;

        if (BLOCK_TAGS.has(tag) || tag === '#root') {
            flush();
            if (/^h[1-6]$/.test(tag)) {
                current = { kind: 'h', level: Number(tag[1]) };
            } else if (tag === 'li') {
                const ctx = listStack[listStack.length - 1] || { ordered: false, count: 0 };
                ctx.count += 1;
                current = {
                    kind: 'li',
                    depth: Math.max(listStack.length - 1, 0),
                    marker: ctx.ordered ? `${ctx.count}.` : null,
                };
            } else if (tag === 'blockquote') {
                quoteDepth += 1;
            } else if (tag === 'ul' || tag === 'ol') {
                const start = tag === 'ol' ? parseInt(attrs.start, 10) : NaN;
                listStack.push({ ordered: tag === 'ol', count: Number.isFinite(start) ? start - 1 : 0 });
            }
            const blockFmt = { ...fmt, ...styleFlags(attrs.style) };
            node.children.forEach((child) => walk(child, blockFmt));
            flush();
            if (tag === 'ul' || tag === 'ol') listStack.pop();
            if (tag === 'blockquote') quoteDepth -= 1;
            return;
        }

        // Inline formatting
        let next = { ...fmt, ...styleFlags(attrs.style) };
        if (tag === 'strong' || tag === 'b') next.bold = true;
        else if (tag === 'em' || tag === 'i' || tag === 'cite' || tag === 'dfn') next.italic = true;
        else if (tag === 'u' || tag === 'ins') next.underline = true;
        else if (tag === 's' || tag === 'strike' || tag === 'del') next.strike = true;
        else if (tag === 'code' || tag === 'kbd' || tag === 'samp') next.code = true;
        else if (tag === 'a' && isSafeHref(attrs.href)) {
            next.href = attrs.href.trim();
            next.underline = true;
        }
        node.children.forEach((child) => walk(child, next));
    };

    walk(tree, {});
    flush();

    return blocks;
}

export function htmlToPlainText(html) {
    return parseHtmlToBlocks(html)
        .map((b) => (b.kind === 'li' ? `• ${b.runs.map((r) => r.text).join('')}` : b.runs.map((r) => r.text).join('')))
        .join('  ')
        .replace(/\s+/g, ' ')
        .trim();
}
