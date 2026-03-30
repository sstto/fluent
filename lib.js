// Testable pure logic extracted from content.js
// content.js also uses these definitions internally (duplicated for now)

const SKIP_CLOSEST = 'script, style, noscript, textarea, input, select';

const TRANSLATABLE = [
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'li', 'td', 'th', 'dt', 'dd',
  'blockquote', 'figcaption', 'caption',
  'label', 'summary', 'legend',
].join(', ');

const PRESERVE_TAGS = new Set([
  'MATH', 'SVG', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME',
  'CODE', 'KBD', 'SAMP', 'VAR', 'SCRIPT', 'STYLE',
]);

const REWRITER_SUPPORTED_LANGS = new Set(['en', 'es', 'ja']);

function shouldPreserve(el) {
  const tag = el.tagName.toUpperCase();
  return PRESERVE_TAGS.has(tag) || tag.startsWith('MJX-');
}

function getTextNodes(root) {
  const nodes = [];
  (function walk(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent.trim()) nodes.push(child);
      } else if (child.nodeType === Node.ELEMENT_NODE && !shouldPreserve(child)) {
        walk(child);
      }
    }
  })(root);
  return nodes;
}

function detectLang(text) {
  return /[\uac00-\ud7af]/.test(text) ? 'ko' : 'en';
}

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function getSourceLang() {
  return (document.documentElement.lang || 'en').split('-')[0].toLowerCase();
}

function collectElements() {
  const els = Array.from(document.body.querySelectorAll(TRANSLATABLE)).filter(el => {
    if (!(el.innerText ?? el.textContent)?.trim()) return false;
    if (el.closest(SKIP_CLOSEST)) return false;
    if (el.closest('#pt-indicator')) return false;
    return true;
  });
  return els.filter(el => !els.some(other => other !== el && el.contains(other)));
}

function getTranslateDirection(text) {
  const srcLang = detectLang(text);
  const tgtLang = srcLang === 'ko' ? 'en' : 'ko';
  return { srcLang, tgtLang };
}

// Determine which buttons to show based on API availability and user settings
function resolveFeatures({ apis, settings }) {
  const features = { translate: true, summarize: true, rewrite: true };

  // API availability
  if (!apis.translator) features.translate = false;
  if (!apis.summarizer || apis.summarizerAvailability === 'unavailable') features.summarize = false;
  if (!apis.rewriter || apis.rewriterAvailability === 'unavailable') features.rewrite = false;

  // User disable settings override
  if (settings.pt_disable_translate) features.translate = false;
  if (settings.pt_disable_summarize) features.summarize = false;
  if (settings.pt_disable_rewrite) features.rewrite = false;

  return features;
}

// Filter button list based on features
function visibleButtons(features) {
  const buttons = [];
  if (features.summarize) buttons.push('summarize');
  if (features.translate) buttons.push('translate');
  if (features.rewrite) buttons.push('rewrite');
  return buttons;
}

// Check if all page elements have been translated
function isTranslationComplete(store, totalPageElements) {
  if (totalPageElements === 0) return false;
  let translated = 0;
  for (const [, entry] of store) {
    if (entry.translatedHtml) translated++;
  }
  return translated >= totalPageElements;
}

// Determine toggle action based on current state and store
function getToggleAction(state, store, totalPageElements) {
  if (state === 'translating') return 'cancel';
  if (state === 'translated') return 'show-original';
  if (store.size > 0 && isTranslationComplete(store, totalPageElements)) return 'show-translated';
  return 'translate'; // fresh or resume
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SKIP_CLOSEST,
    TRANSLATABLE,
    PRESERVE_TAGS,
    REWRITER_SUPPORTED_LANGS,
    shouldPreserve,
    getTextNodes,
    detectLang,
    escapeHtml,
    getSourceLang,
    collectElements,
    getTranslateDirection,
    resolveFeatures,
    visibleButtons,
    isTranslationComplete,
    getToggleAction,
  };
}
