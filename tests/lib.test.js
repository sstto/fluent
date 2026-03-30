import { describe, it, expect, beforeEach } from 'vitest';
const {
  PRESERVE_TAGS,
  REWRITER_SUPPORTED_LANGS,
  shouldPreserve,
  getTextNodes,
  detectLang,
  escapeHtml,
  getSourceLang,
  collectElements,
  resolveFeatures,
  visibleButtons,
  isTranslationComplete,
  getToggleAction,
  getTranslateDirection,
} = require('../lib.js');

// --- detectLang ---

describe('detectLang', () => {
  it('detects Korean text', () => {
    expect(detectLang('안녕하세요')).toBe('ko');
    expect(detectLang('나는 오늘 카페에서 개발했다')).toBe('ko');
  });

  it('detects English text', () => {
    expect(detectLang('Hello world')).toBe('en');
    expect(detectLang('This is a test sentence.')).toBe('en');
  });

  it('detects mixed text as Korean if any Hangul present', () => {
    expect(detectLang('Hello 안녕')).toBe('ko');
    expect(detectLang('React는 좋은 라이브러리')).toBe('ko');
  });

  it('detects numbers and symbols as English (no Hangul)', () => {
    expect(detectLang('12345')).toBe('en');
    expect(detectLang('!@#$%')).toBe('en');
  });

  it('detects empty string as English', () => {
    expect(detectLang('')).toBe('en');
  });
});

// --- getTranslateDirection ---

describe('getTranslateDirection', () => {
  it('Korean text → translate to English', () => {
    const { srcLang, tgtLang } = getTranslateDirection('안녕하세요');
    expect(srcLang).toBe('ko');
    expect(tgtLang).toBe('en');
  });

  it('English text → translate to Korean', () => {
    const { srcLang, tgtLang } = getTranslateDirection('Hello world');
    expect(srcLang).toBe('en');
    expect(tgtLang).toBe('ko');
  });

  it('source and target are never the same', () => {
    const cases = ['한국어', 'English', 'mixed 한글', '12345'];
    for (const text of cases) {
      const { srcLang, tgtLang } = getTranslateDirection(text);
      expect(srcLang).not.toBe(tgtLang);
    }
  });
});

// --- escapeHtml ---

describe('escapeHtml', () => {
  it('escapes angle brackets', () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert("xss")&lt;/script&gt;'
    );
  });

  it('escapes ampersand', () => {
    expect(escapeHtml('a & b')).toBe('a &amp; b');
  });

  it('returns empty string for empty input', () => {
    expect(escapeHtml('')).toBe('');
  });

  it('does not double-escape', () => {
    expect(escapeHtml('&amp;')).toBe('&amp;amp;');
  });
});

// --- shouldPreserve ---

describe('shouldPreserve', () => {
  it('preserves MATH elements', () => {
    const el = document.createElement('math');
    expect(shouldPreserve(el)).toBe(true);
  });

  it('preserves SVG elements', () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    expect(shouldPreserve(el)).toBe(true);
  });

  it('preserves CODE elements', () => {
    const el = document.createElement('code');
    expect(shouldPreserve(el)).toBe(true);
  });

  it('preserves MJX-* elements (MathJax)', () => {
    const el = document.createElement('mjx-container');
    expect(shouldPreserve(el)).toBe(true);
    const el2 = document.createElement('mjx-math');
    expect(shouldPreserve(el2)).toBe(true);
  });

  it('does not preserve regular elements', () => {
    expect(shouldPreserve(document.createElement('p'))).toBe(false);
    expect(shouldPreserve(document.createElement('div'))).toBe(false);
    expect(shouldPreserve(document.createElement('span'))).toBe(false);
  });
});

// --- getTextNodes ---

describe('getTextNodes', () => {
  it('returns text nodes from a simple element', () => {
    const div = document.createElement('div');
    div.innerHTML = 'Hello world';
    const nodes = getTextNodes(div);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].textContent).toBe('Hello world');
  });

  it('returns text nodes from nested inline elements', () => {
    const p = document.createElement('p');
    p.innerHTML = 'This is <strong>important</strong> text.';
    const nodes = getTextNodes(p);
    expect(nodes).toHaveLength(3);
    expect(nodes.map(n => n.textContent)).toEqual(['This is ', 'important', ' text.']);
  });

  it('skips text inside CODE elements', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Use <code>console.log()</code> for debugging.';
    const nodes = getTextNodes(p);
    expect(nodes).toHaveLength(2);
    expect(nodes[0].textContent).toBe('Use ');
    expect(nodes[1].textContent).toBe(' for debugging.');
  });

  it('skips text inside MJX-* elements', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Einstein equation <mjx-container>E=mc2</mjx-container>, is famous.';
    const nodes = getTextNodes(p);
    expect(nodes).toHaveLength(2);
    expect(nodes[0].textContent).toBe('Einstein equation ');
    expect(nodes[1].textContent).toBe(', is famous.');
  });

  it('skips whitespace-only text nodes', () => {
    const div = document.createElement('div');
    div.innerHTML = '  \n  <span>Hello</span>  \n  ';
    const nodes = getTextNodes(div);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].textContent).toBe('Hello');
  });

  it('returns empty array for preserved-only content', () => {
    const div = document.createElement('div');
    div.innerHTML = '<code>only code</code>';
    const nodes = getTextNodes(div);
    expect(nodes).toHaveLength(0);
  });
});

// --- getSourceLang ---

describe('getSourceLang', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('lang');
  });

  it('returns lang from html element', () => {
    document.documentElement.lang = 'en';
    expect(getSourceLang()).toBe('en');
  });

  it('strips region code', () => {
    document.documentElement.lang = 'en-US';
    expect(getSourceLang()).toBe('en');
    document.documentElement.lang = 'ko-KR';
    expect(getSourceLang()).toBe('ko');
  });

  it('defaults to en when no lang attribute', () => {
    expect(getSourceLang()).toBe('en');
  });

  it('lowercases the language code', () => {
    document.documentElement.lang = 'EN';
    expect(getSourceLang()).toBe('en');
  });
});

// --- collectElements ---

describe('collectElements', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('collects paragraph elements with text', () => {
    document.body.innerHTML = '<p>Hello</p><p>World</p>';
    const els = collectElements();
    expect(els).toHaveLength(2);
  });

  it('skips empty elements', () => {
    document.body.innerHTML = '<p>Hello</p><p>  </p><p>World</p>';
    const els = collectElements();
    expect(els).toHaveLength(2);
  });

  it('skips elements inside script/style', () => {
    document.body.innerHTML = '<p>Visible</p><script><p>Hidden</p></script>';
    const els = collectElements();
    expect(els).toHaveLength(1);
    expect(els[0].textContent).toBe('Visible');
  });

  it('deduplicates: keeps child when parent and child both match', () => {
    document.body.innerHTML = '<blockquote><p>Nested paragraph</p></blockquote>';
    const els = collectElements();
    expect(els).toHaveLength(1);
    expect(els[0].tagName).toBe('P');
  });

  it('collects heading elements', () => {
    document.body.innerHTML = '<h1>Title</h1><h2>Subtitle</h2><p>Body</p>';
    const els = collectElements();
    expect(els).toHaveLength(3);
  });

  it('collects list items', () => {
    document.body.innerHTML = '<ul><li>Item 1</li><li>Item 2</li></ul>';
    const els = collectElements();
    expect(els).toHaveLength(2);
  });

  it('skips indicator element', () => {
    document.body.innerHTML = '<p>Real</p><div id="pt-indicator"><p>Indicator</p></div>';
    const els = collectElements();
    expect(els).toHaveLength(1);
    expect(els[0].textContent).toBe('Real');
  });
});

// --- PRESERVE_TAGS ---

describe('PRESERVE_TAGS', () => {
  it('contains all expected tags', () => {
    const expected = ['MATH', 'SVG', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'CODE', 'KBD', 'SAMP', 'VAR', 'SCRIPT', 'STYLE'];
    for (const tag of expected) {
      expect(PRESERVE_TAGS.has(tag)).toBe(true);
    }
  });

  it('does not contain regular text tags', () => {
    expect(PRESERVE_TAGS.has('P')).toBe(false);
    expect(PRESERVE_TAGS.has('SPAN')).toBe(false);
    expect(PRESERVE_TAGS.has('DIV')).toBe(false);
  });
});

// --- REWRITER_SUPPORTED_LANGS ---

describe('REWRITER_SUPPORTED_LANGS', () => {
  it('supports en, es, ja', () => {
    expect(REWRITER_SUPPORTED_LANGS.has('en')).toBe(true);
    expect(REWRITER_SUPPORTED_LANGS.has('es')).toBe(true);
    expect(REWRITER_SUPPORTED_LANGS.has('ja')).toBe(true);
  });

  it('does not support ko', () => {
    expect(REWRITER_SUPPORTED_LANGS.has('ko')).toBe(false);
  });
});

// --- resolveFeatures ---

describe('resolveFeatures', () => {
  const allApis = {
    translator: true,
    summarizer: true,
    summarizerAvailability: 'available',
    rewriter: true,
    rewriterAvailability: 'available',
  };
  const noSettings = {};

  it('enables all features when APIs available and no disable settings', () => {
    const f = resolveFeatures({ apis: allApis, settings: noSettings });
    expect(f).toEqual({ translate: true, summarize: true, rewrite: true });
  });

  it('disables summarize when Summarizer API missing', () => {
    const f = resolveFeatures({
      apis: { ...allApis, summarizer: false },
      settings: noSettings,
    });
    expect(f.summarize).toBe(false);
    expect(f.translate).toBe(true);
    expect(f.rewrite).toBe(true);
  });

  it('disables rewrite when Rewriter API missing', () => {
    const f = resolveFeatures({
      apis: { ...allApis, rewriter: false },
      settings: noSettings,
    });
    expect(f.rewrite).toBe(false);
  });

  it('disables summarize when availability is unavailable', () => {
    const f = resolveFeatures({
      apis: { ...allApis, summarizerAvailability: 'unavailable' },
      settings: noSettings,
    });
    expect(f.summarize).toBe(false);
  });

  it('disables rewrite when availability is unavailable', () => {
    const f = resolveFeatures({
      apis: { ...allApis, rewriterAvailability: 'unavailable' },
      settings: noSettings,
    });
    expect(f.rewrite).toBe(false);
  });

  it('allows downloadable/downloading status (not disabled)', () => {
    const f = resolveFeatures({
      apis: { ...allApis, summarizerAvailability: 'downloadable', rewriterAvailability: 'downloading' },
      settings: noSettings,
    });
    expect(f.summarize).toBe(true);
    expect(f.rewrite).toBe(true);
  });

  it('user setting disables translate even if API available', () => {
    const f = resolveFeatures({
      apis: allApis,
      settings: { pt_disable_translate: true },
    });
    expect(f.translate).toBe(false);
    expect(f.summarize).toBe(true);
  });

  it('user setting disables summarize even if API available', () => {
    const f = resolveFeatures({
      apis: allApis,
      settings: { pt_disable_summarize: true },
    });
    expect(f.summarize).toBe(false);
  });

  it('user setting disables rewrite even if API available', () => {
    const f = resolveFeatures({
      apis: allApis,
      settings: { pt_disable_rewrite: true },
    });
    expect(f.rewrite).toBe(false);
  });

  it('user can disable all features', () => {
    const f = resolveFeatures({
      apis: allApis,
      settings: { pt_disable_translate: true, pt_disable_summarize: true, pt_disable_rewrite: true },
    });
    expect(f).toEqual({ translate: false, summarize: false, rewrite: false });
  });

  it('API unavailable + user disable = still disabled', () => {
    const f = resolveFeatures({
      apis: { translator: false, summarizer: false, summarizerAvailability: 'unavailable', rewriter: false, rewriterAvailability: 'unavailable' },
      settings: { pt_disable_translate: true, pt_disable_summarize: true, pt_disable_rewrite: true },
    });
    expect(f).toEqual({ translate: false, summarize: false, rewrite: false });
  });
});

// --- visibleButtons ---

describe('visibleButtons', () => {
  it('shows all buttons when all features enabled', () => {
    const btns = visibleButtons({ translate: true, summarize: true, rewrite: true });
    expect(btns).toEqual(['summarize', 'translate', 'rewrite']);
  });

  it('hides summarize button when disabled', () => {
    const btns = visibleButtons({ translate: true, summarize: false, rewrite: true });
    expect(btns).toEqual(['translate', 'rewrite']);
    expect(btns).not.toContain('summarize');
  });

  it('hides rewrite button when disabled', () => {
    const btns = visibleButtons({ translate: true, summarize: true, rewrite: false });
    expect(btns).toEqual(['summarize', 'translate']);
  });

  it('returns empty array when all disabled', () => {
    const btns = visibleButtons({ translate: false, summarize: false, rewrite: false });
    expect(btns).toEqual([]);
  });

  it('shows only translate when others disabled', () => {
    const btns = visibleButtons({ translate: true, summarize: false, rewrite: false });
    expect(btns).toEqual(['translate']);
  });
});

// --- Card DOM structure ---

describe('card structure', () => {
  function createCard(tag, src, body) {
    const card = document.createElement('div');
    card.className = 'pt-card';
    card.dataset.tag = tag;
    card.innerHTML =
      '<div class="pt-card-tag">' + escapeHtml(tag) + '</div>' +
      '<div class="pt-card-src">' + escapeHtml(src) + '</div>' +
      '<div class="pt-card-body">' + escapeHtml(body) + '</div>';
    return card;
  }

  it('has src element with original text', () => {
    const card = createCard('번역', 'Hello world', '안녕하세요');
    const src = card.querySelector('.pt-card-src');
    expect(src).not.toBeNull();
    expect(src.textContent).toBe('Hello world');
  });

  it('has body element with result text', () => {
    const card = createCard('요약', 'Long text...', 'Short summary');
    const body = card.querySelector('.pt-card-body');
    expect(body).not.toBeNull();
    expect(body.textContent).toBe('Short summary');
  });

  it('has tag element', () => {
    const card = createCard('다듬기', 'input', 'output');
    const tag = card.querySelector('.pt-card-tag');
    expect(tag.textContent).toBe('다듬기');
  });

  it('escapes HTML in src to prevent XSS', () => {
    const card = createCard('번역', '<img onerror=alert(1)>', 'safe');
    const src = card.querySelector('.pt-card-src');
    expect(src.textContent).toBe('<img onerror=alert(1)>');
    expect(src.innerHTML).not.toContain('<img');
  });

  it('src and body are independently accessible for copy', () => {
    const card = createCard('번역', 'original text', 'translated text');
    const src = card.querySelector('.pt-card-src');
    const body = card.querySelector('.pt-card-body');
    expect(src.textContent).not.toBe(body.textContent);
    expect(src.textContent).toBe('original text');
    expect(body.textContent).toBe('translated text');
  });

  it('stores full source text in data-src-full even when display is truncated', () => {
    const longText = 'A'.repeat(200);
    const card = document.createElement('div');
    card.className = 'pt-card';
    card.dataset.srcFull = longText;
    const snippet = longText.slice(0, 100) + '\u2026';
    card.innerHTML =
      '<div class="pt-card-src">' + snippet + '</div>' +
      '<div class="pt-card-body">result</div>';

    // Display is truncated
    expect(card.querySelector('.pt-card-src').textContent).toBe(snippet);
    expect(card.querySelector('.pt-card-src').textContent.length).toBe(101);

    // Full text is preserved in dataset
    expect(card.dataset.srcFull).toBe(longText);
    expect(card.dataset.srcFull.length).toBe(200);
  });

  it('copy should use data-src-full not display text', () => {
    const fullText = 'This is the full original text that should be copied entirely';
    const card = document.createElement('div');
    card.dataset.srcFull = fullText;
    card.innerHTML = '<div class="pt-card-src">This is the full...</div>';

    // Simulating copy logic: prefer dataset over textContent
    const copyText = card.dataset.srcFull || card.querySelector('.pt-card-src').textContent;
    expect(copyText).toBe(fullText);
  });

  it('falls back to textContent when data-src-full is absent', () => {
    const card = document.createElement('div');
    card.innerHTML = '<div class="pt-card-src">short text</div>';

    const copyText = card.dataset.srcFull || card.querySelector('.pt-card-src').textContent;
    expect(copyText).toBe('short text');
  });

  it('persistence should save full text not truncated', () => {
    const longText = 'B'.repeat(300);
    const card = document.createElement('div');
    card.dataset.srcFull = longText;
    card.innerHTML = '<div class="pt-card-src">' + longText.slice(0, 100) + '...</div>';

    // Simulating saveCards logic
    const savedSrc = card.dataset.srcFull || card.querySelector('.pt-card-src').textContent;
    expect(savedSrc).toBe(longText);
    expect(savedSrc.length).toBe(300);
  });

  it('body text is directly accessible for click-to-copy', () => {
    const card = createCard('요약', 'input', 'This is the summary result');
    const body = card.querySelector('.pt-card-body');
    expect(body).not.toBeNull();
    expect(body.textContent).toBe('This is the summary result');
  });

  it('body copy uses textContent (full text, no truncation)', () => {
    const longResult = 'C'.repeat(500);
    const card = createCard('다듬기', 'input', longResult);
    const body = card.querySelector('.pt-card-body');
    expect(body.textContent).toBe(longResult);
    expect(body.textContent.length).toBe(500);
  });

  it('src and body copy are independent', () => {
    const card = document.createElement('div');
    card.dataset.srcFull = 'full original text here';
    card.innerHTML =
      '<div class="pt-card-src">full ori...</div>' +
      '<div class="pt-card-body">translated result</div>';

    const srcCopy = card.dataset.srcFull || card.querySelector('.pt-card-src').textContent;
    const bodyCopy = card.querySelector('.pt-card-body').textContent;
    expect(srcCopy).toBe('full original text here');
    expect(bodyCopy).toBe('translated result');
    expect(srcCopy).not.toBe(bodyCopy);
  });
});

// --- isTranslationComplete ---

describe('isTranslationComplete', () => {
  it('returns false when totalPageElements is 0', () => {
    expect(isTranslationComplete(new Map(), 0)).toBe(false);
  });

  it('returns false for empty store with non-zero total', () => {
    expect(isTranslationComplete(new Map(), 5)).toBe(false);
  });

  it('returns true when translated count matches total', () => {
    const store = new Map([
      [1, { translatedHtml: '<p>A</p>' }],
      [2, { translatedHtml: '<p>B</p>' }],
    ]);
    expect(isTranslationComplete(store, 2)).toBe(true);
  });

  it('returns false when only partial translation done', () => {
    const store = new Map([
      [1, { translatedHtml: '<p>A</p>' }],
    ]);
    expect(isTranslationComplete(store, 5)).toBe(false);
  });

  it('returns false when store has entries but no translatedHtml', () => {
    const store = new Map([
      [1, { html: '<p>a</p>' }],
      [2, { html: '<p>b</p>' }],
    ]);
    expect(isTranslationComplete(store, 2)).toBe(false);
  });

  it('returns true when store has more entries than total (edge case)', () => {
    const store = new Map([
      [1, { translatedHtml: 'a' }],
      [2, { translatedHtml: 'b' }],
      [3, { translatedHtml: 'c' }],
    ]);
    expect(isTranslationComplete(store, 2)).toBe(true);
  });
});

// --- getToggleAction ---

describe('getToggleAction', () => {
  it('returns cancel when translating', () => {
    expect(getToggleAction('translating', new Map(), 0)).toBe('cancel');
  });

  it('returns show-original when translated', () => {
    expect(getToggleAction('translated', new Map(), 0)).toBe('show-original');
  });

  it('returns show-translated when all elements translated', () => {
    const store = new Map([
      [1, { translatedHtml: '<p>done</p>' }],
      [2, { translatedHtml: '<p>done2</p>' }],
    ]);
    expect(getToggleAction('original', store, 2)).toBe('show-translated');
  });

  it('returns translate (resume) when partial — store < total', () => {
    const store = new Map([
      [1, { translatedHtml: '<p>done</p>' }],
    ]);
    expect(getToggleAction('original', store, 5)).toBe('translate');
  });

  it('returns translate (resume) when store entries lack translatedHtml', () => {
    const store = new Map([
      [1, { translatedHtml: '<p>done</p>' }],
      [2, { html: '<p>pending</p>' }],
    ]);
    expect(getToggleAction('original', store, 2)).toBe('translate');
  });

  it('returns translate when store is empty', () => {
    expect(getToggleAction('original', new Map(), 0)).toBe('translate');
  });

  it('cancel takes priority regardless of store state', () => {
    const fullStore = new Map([[1, { translatedHtml: 'x' }]]);
    expect(getToggleAction('translating', fullStore, 1)).toBe('cancel');
  });
});
