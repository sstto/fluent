(() => {
  'use strict';

  const SKIP_CLOSEST = 'script, style, noscript, textarea, input, select';
  const TRANSLATABLE = [
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'li', 'td', 'th', 'dt', 'dd',
    'blockquote', 'figcaption', 'caption',
    'label', 'summary', 'legend',
  ].join(', ');

  // Elements whose subtree should NOT be translated (math, code, media, etc.)
  const PRESERVE_TAGS = new Set([
    'MATH', 'SVG', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME',
    'CODE', 'KBD', 'SAMP', 'VAR', 'SCRIPT', 'STYLE',
  ]);

  function shouldPreserve(el) {
    return PRESERVE_TAGS.has(el.tagName) || el.tagName.startsWith('MJX-');
  }

  // Collect text nodes under root, skipping preserved subtrees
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

  let state = 'original'; // 'original' | 'translating' | 'translated'
  const store = new Map();
  let translator = null;
  let indicator = null;
  let idSeq = 0;

  // --- Indicator UI ---

  function showIndicator(text, cls) {
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.id = 'pt-indicator';
      indicator.addEventListener('click', toggle);
      document.body.appendChild(indicator);
    }
    indicator.textContent = text;
    indicator.className = cls;
    indicator.style.display = '';
  }

  function hideIndicator() {
    if (indicator) indicator.style.display = 'none';
  }

  function flashIndicator(text, cls, duration = 2000) {
    showIndicator(text, cls);
    setTimeout(hideIndicator, duration);
  }

  // --- Source language ---

  function getSourceLang() {
    return (document.documentElement.lang || 'en').split('-')[0].toLowerCase();
  }

  // --- Collect translatable elements ---

  function collectElements() {
    // Phase 1: collect semantic text elements
    const els = Array.from(document.body.querySelectorAll(TRANSLATABLE)).filter(el => {
      if (!(el.innerText ?? el.textContent)?.trim()) return false;
      if (el.closest(SKIP_CLOSEST)) return false;
      if (el.closest('#pt-indicator, #pt-cards, #pt-bubble')) return false;
      return true;
    });

    // Phase 2: find text-bearing divs/sections not already covered
    const covered = new Set(els);
    const extras = Array.from(document.body.querySelectorAll('div, section, article, aside')).filter(el => {
      if (!(el.innerText ?? el.textContent)?.trim()) return false;
      if (el.closest(SKIP_CLOSEST)) return false;
      if (el.closest('#pt-indicator, #pt-cards, #pt-bubble')) return false;
      // Only leaf divs: has direct text nodes but no child blocks that are already collected
      const hasDirectText = Array.from(el.childNodes).some(
        n => n.nodeType === Node.TEXT_NODE && n.textContent.trim()
      );
      if (!hasDirectText) return false;
      // Skip if any child is already in our list
      for (const c of covered) {
        if (el.contains(c)) return false;
      }
      return true;
    });

    const all = [...els, ...extras];

    // Deduplicate: remove parent if it contains another collected element
    return all.filter(el => !all.some(other => other !== el && el.contains(other)));
  }

  // --- Translate page ---

  async function translatePage() {
    if (state !== 'original') return;

    const srcLang = getSourceLang();
    if (srcLang === 'ko') {
      flashIndicator('이미 한국어 페이지입니다', 'pt-info');
      return;
    }

    state = 'translating';

    if (!('Translator' in self)) {
      flashIndicator('Translator API 미지원 (Chrome 138+ 필요)', 'pt-error', 3000);
      state = 'original';
      return;
    }

    try {
      const avail = await Translator.availability({ sourceLanguage: srcLang, targetLanguage: 'ko' });
      if (avail === 'unavailable') {
        flashIndicator(`${srcLang} → ko 번역 미지원`, 'pt-error', 3000);
        state = 'original';
        return;
      }

      showIndicator('모델 준비 중...', 'pt-progress');

      translator = await Translator.create({
        sourceLanguage: srcLang,
        targetLanguage: 'ko',
        monitor(m) {
          m.addEventListener('downloadprogress', (e) => {
            showIndicator(`모델 다운로드 ${Math.round(e.loaded * 100)}%`, 'pt-progress');
          });
        },
      });

      const elements = cachedPageElements || collectElements();
      cachedPageElements = elements;
      const total = elements.length;
      totalPageElements = total;

      if (total === 0) {
        flashIndicator('번역할 텍스트가 없습니다', 'pt-info');
        state = 'original';
        return;
      }

      for (let i = 0; i < total; i++) {
        if (state !== 'translating') break;

        const el = elements[i];

        // Restore already translated elements (resume after cancel)
        const existingId = el.getAttribute('data-pt-id');
        if (existingId && store.get(+existingId)?.translatedHtml) {
          el.innerHTML = store.get(+existingId).translatedHtml;
          continue;
        }

        const textNodes = getTextNodes(el);
        if (textNodes.length === 0) continue;

        const id = existingId ? +existingId : ++idSeq;
        if (!existingId) {
          store.set(id, { element: el, html: el.innerHTML });
          el.setAttribute('data-pt-id', id);
        }

        showIndicator(`번역 중... (${i + 1}/${total})`, 'pt-progress');

        let allNodesDone = true;
        for (const textNode of textNodes) {
          if (state !== 'translating') { allNodesDone = false; break; }
          const text = textNode.textContent.trim();
          if (text) textNode.textContent = await translator.translate(text);
        }

        // Only cache if all text nodes were translated (not interrupted mid-element)
        if (allNodesDone) store.get(id).translatedHtml = el.innerHTML;
      }

      if (state === 'translating') {
        state = 'translated';
        cachedPageElements = null;
        showIndicator(`번역 완료 (${srcLang.toUpperCase()} → KO) · 원문 보기`, 'pt-done');

        // Progressive: silently upgrade with Nano in background
        if (useNanoTranslate && 'LanguageModel' in self) {
          nanoUpgradeArgs = { elements, srcLang };
          nanoUpgrade(elements, srcLang);
        }
      }
    } catch (err) {
      console.error('[Fluent]', err);
      flashIndicator(`오류: ${err.message}`, 'pt-error', 4000);
      restorePage();
    }
  }

  // --- Nano background upgrade ---

  let nanoUpgrading = false;
  let nanoUpgradeArgs = null; // { elements, srcLang }

  async function nanoUpgrade(elements, srcLang) {
    nanoUpgrading = true;

    // Count eligible elements for accurate progress
    let eligible = 0, done = 0;
    for (const el of elements) {
      const id = +el.getAttribute('data-pt-id');
      const entry = store.get(id);
      if (!entry) continue;
      const text = (entry.html.replace(/<[^>]*>/g, '')).trim();
      if (text.length > nanoThreshold) eligible++;
      if (entry.nanoUpgraded) done++;
    }

    try {
      for (const el of elements) {
        if (state !== 'translated') break;

        const id = +el.getAttribute('data-pt-id');
        const entry = store.get(id);
        if (!entry) continue;

        const originalText = (entry.html.replace(/<[^>]*>/g, '')).trim();
        if (originalText.length <= nanoThreshold) continue;
        if (entry.nanoUpgraded) continue;

        if (!entry.apiHtml) entry.apiHtml = entry.translatedHtml;

        el.innerHTML = entry.html;
        const freshTextNodes = getTextNodes(el);
        if (freshTextNodes.length === 0) continue;

        for (const textNode of freshTextNodes) {
          if (state !== 'translated') break;
          const text = textNode.textContent.trim();
          if (text) textNode.textContent = await nanoTranslate(text, srcLang, 'ko');
        }

        if (state === 'translated') {
          entry.translatedHtml = el.innerHTML;
          entry.nanoUpgraded = true;
          done++;
          const pct = Math.round((done / eligible) * 100);
          showIndicator(`Nano 업그레이드 ${pct}% (${done}/${eligible}) · 원문 보기`, 'pt-done');
        }
      }
    } catch { /* silent */ }

    nanoUpgrading = false;
    if (state === 'translated') {
      if (done >= eligible) {
        showIndicator('번역 완료 (Nano 업그레이드 완료) · 원문 보기', 'pt-done');
      }
      nanoUpgradeArgs = null;
    }
  }

  // --- Swap between original / translated ---

  function showOriginal() {
    for (const [, entry] of store) {
      entry.element.innerHTML = entry.html;
    }
    state = 'original';
    showIndicator('원문 보기 중 · 번역 보기', 'pt-done');
  }

  function showTranslated() {
    let translated = 0;
    for (const [, entry] of store) {
      if (entry.translatedHtml) {
        entry.element.innerHTML = entry.translatedHtml;
        translated++;
      }
    }
    state = 'translated';
    const srcLang = getSourceLang().toUpperCase();
    const partial = translated < store.size ? ` (${translated}/${store.size})` : '';
    showIndicator(`번역${partial} (${srcLang} → KO) · 원문 보기`, 'pt-done');

    // Resume Nano background upgrade if incomplete
    if (nanoUpgradeArgs && !nanoUpgrading && useNanoTranslate && 'LanguageModel' in self) {
      nanoUpgrade(nanoUpgradeArgs.elements, nanoUpgradeArgs.srcLang);
    }
  }

  // --- Toggle ---

  let totalPageElements = 0;
  let cachedPageElements = null; // reuse same element list on resume

  function isTranslationComplete() {
    if (totalPageElements === 0) return false;
    let translated = 0;
    for (const [, entry] of store) {
      if (entry.translatedHtml) translated++;
    }
    return translated >= totalPageElements;
  }

  async function toggle() {
    if (state === 'translating') {
      state = 'original';
      showOriginal();
      flashIndicator('번역 중단', 'pt-info');
      return;
    }
    if (state === 'translated') return showOriginal();
    // Only show cached if ALL page elements are translated
    if (store.size > 0 && isTranslationComplete()) return showTranslated();
    await translatePage();
  }

  // --- AI Card Stack (Summarize + Rewrite) ---

  let MAX_CARDS = 10;
  const STORAGE_KEY = 'pt_cards';

  // Load max cards setting from storage
  chrome.storage.local.get('pt_max_cards', (result) => {
    if (result.pt_max_cards) MAX_CARDS = result.pt_max_cards;
  });
  const COPY_ICON = '<svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14"><path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 010 1.5h-1.5a.25.25 0 00-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 00.25-.25v-1.5a.75.75 0 011.5 0v1.5A1.75 1.75 0 019.25 16h-7.5A1.75 1.75 0 010 14.25z"/><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0114.25 11h-7.5A1.75 1.75 0 015 9.25zm1.75-.25a.25.25 0 00-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 00.25-.25v-7.5a.25.25 0 00-.25-.25z"/></svg>';
  const CHECK_ICON = '<svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14"><path d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z"/></svg>';

  let selBtnGroup = null;
  let summarizer = null;
  const rewriterCache = {}; // keyed by language
  let cardContainer = null;

  // Feature availability flags
  const featureEnabled = { translate: true, summarize: true, rewrite: true };

  // Check API availability + user settings
  (async () => {
    // Check APIs
    if (!('Translator' in self)) featureEnabled.translate = false;
    if (!('Summarizer' in self)) {
      featureEnabled.summarize = false;
    } else {
      const a = await Summarizer.availability();
      if (a === 'unavailable') featureEnabled.summarize = false;
    }
    if (!('Rewriter' in self)) {
      featureEnabled.rewrite = false;
    } else {
      const a = await Rewriter.availability();
      if (a === 'unavailable') featureEnabled.rewrite = false;
    }
    // Check user settings
    chrome.storage.local.get(['pt_disable_summarize', 'pt_disable_rewrite', 'pt_disable_translate'], (r) => {
      if (r.pt_disable_summarize) featureEnabled.summarize = false;
      if (r.pt_disable_rewrite) featureEnabled.rewrite = false;
      if (r.pt_disable_translate) featureEnabled.translate = false;
    });
  })();

  // React to disable settings changes
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.pt_disable_summarize) featureEnabled.summarize = !changes.pt_disable_summarize.newValue;
    if (changes.pt_disable_rewrite) featureEnabled.rewrite = !changes.pt_disable_rewrite.newValue;
    if (changes.pt_disable_translate) featureEnabled.translate = !changes.pt_disable_translate.newValue;
    if (changes.pt_enable_bubble) {
      bubbleEnabled = changes.pt_enable_bubble.newValue !== false;
      if (bubbleEnabled) {
        // Show bubble only if card panel is not open
        if (!cardContainer || cardContainer.style.display === 'none') showBubble();
      } else {
        if (bubble) bubble.style.display = 'none';
      }
    }
    if (changes.pt_nano_translate) {
      useNanoTranslate = !!changes.pt_nano_translate.newValue;
      nanoSession = null;
    }
    if (changes.pt_nano_threshold) {
      nanoThreshold = changes.pt_nano_threshold.newValue || 200;
    }
  });

  function detectLang(text) {
    return /[\uac00-\ud7af]/.test(text) ? 'ko' : 'en';
  }

  // --- Gemini Nano translation via Prompt API ---

  let nanoSession = null;
  let useNanoTranslate = false;

  chrome.storage.local.get('pt_nano_translate', (r) => {
    useNanoTranslate = !!r.pt_nano_translate;
  });

  const LANG_NAMES = { ko: 'Korean', en: 'English', ja: 'Japanese', es: 'Spanish', fr: 'French', zh: 'Chinese', de: 'German' };

  async function getNanoSession() {
    if (nanoSession) return nanoSession;
    nanoSession = await LanguageModel.create({
      expectedInputs: [{ type: 'text' }],
      expectedOutputs: [{ type: 'text' }],
    });
    return nanoSession;
  }

  const DEFAULT_TRANSLATE_PROMPT = 'Translate naturally and accurately, preserving the original tone and meaning. Use appropriate formality for the target language. Keep technical terms, proper nouns, and code as-is. Output ONLY the translation.';

  async function nanoTranslate(text, srcLang, tgtLang) {
    const session = await getNanoSession();
    const srcName = LANG_NAMES[srcLang] || srcLang;
    const tgtName = LANG_NAMES[tgtLang] || tgtLang;

    const settings = await new Promise((resolve) => {
      chrome.storage.local.get('pt_translate_prompt', resolve);
    });
    const userPrompt = settings.pt_translate_prompt || DEFAULT_TRANSLATE_PROMPT;

    const prompt = `${userPrompt}\n\n${srcName} → ${tgtName}:\n${text}`;
    return await session.prompt(prompt);
  }

  let nanoThreshold = 200;

  chrome.storage.local.get('pt_nano_threshold', (r) => {
    if (r.pt_nano_threshold) nanoThreshold = r.pt_nano_threshold;
  });

  // Generic translate: Nano for long text, Translator API for short
  async function doTranslate(text, srcLang, tgtLang) {
    const useNano = useNanoTranslate && 'LanguageModel' in self && text.length > nanoThreshold;
    if (useNano) return await nanoTranslate(text, srcLang, tgtLang);
    if (!('Translator' in self)) throw new Error('Translator API 미지원');
    const t = await Translator.create({ sourceLanguage: srcLang, targetLanguage: tgtLang });
    return await t.translate(text);
  }

  const REWRITER_SUPPORTED_LANGS = new Set(['en', 'es', 'ja']);

  const DEFAULT_CONTEXT_KO = '문법 교정에 집중하세요. 맞춤법, 띄어쓰기, 문법 오류를 수정하되 원래 의미를 유지하세요. 반드시 한국어로 출력하세요. 절대 다른 언어로 번역하지 마세요.';
  const DEFAULT_CONTEXT_EN = 'Focus on grammar correction. Fix spelling, punctuation, and grammatical errors while maintaining the original meaning.';

  async function getSummarizerOpts() {
    const s = await new Promise((resolve) => {
      chrome.storage.local.get(['pt_summarize_type', 'pt_summarize_length'], resolve);
    });
    return {
      type: s.pt_summarize_type || 'tldr',
      format: 'plain-text',
      length: s.pt_summarize_length || 'short',
    };
  }

  async function getRewriter(lang) {
    if (rewriterCache[lang]) return rewriterCache[lang];

    // Read user settings from storage
    const settings = await new Promise((resolve) => {
      chrome.storage.local.get(
        ['pt_rewriter_context_ko', 'pt_rewriter_context_en', 'pt_rewriter_tone'],
        resolve
      );
    });

    const isSupported = REWRITER_SUPPORTED_LANGS.has(lang);
    const context = lang === 'ko'
      ? (settings.pt_rewriter_context_ko || DEFAULT_CONTEXT_KO)
      : (settings.pt_rewriter_context_en || DEFAULT_CONTEXT_EN);
    const tone = settings.pt_rewriter_tone || 'more-formal';

    const opts = {
      tone,
      length: 'as-is',
      format: 'as-is',
      sharedContext: context,
    };
    if (isSupported) {
      opts.expectedInputLanguages = [lang];
      opts.outputLanguage = lang;
    }
    rewriterCache[lang] = await Rewriter.create(opts);
    return rewriterCache[lang];
  }

  function removeSelBtnGroup() {
    if (selBtnGroup) { selBtnGroup.remove(); selBtnGroup = null; }
  }

  function escapeHtml(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  // --- Persistence ---

  function loadSavedCards() {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      const cards = result[STORAGE_KEY] || [];
      if (cards.length === 0) return;
      for (const { tag, src, body } of cards) {
        renderCard(tag || '', src, body, false);
      }
    });
  }

  function saveCards() {
    if (!cardContainer) return;
    const cards = Array.from(cardContainer.querySelectorAll('.pt-card:not(.pt-card-loading)'));
    const data = cards.slice(-MAX_CARDS).map(card => ({
      tag: card.dataset.tag || '',
      src: card.dataset.srcFull || card.querySelector('.pt-card-src').textContent,
      body: card.querySelector('.pt-card-body').textContent,
    }));
    chrome.storage.local.set({ [STORAGE_KEY]: data });
  }

  // --- Card Container ---

  function ensureCardContainer(show = true) {
    if (!cardContainer) {
      cardContainer = document.createElement('div');
      cardContainer.id = 'pt-cards';
      cardContainer.style.display = 'none';
      cardContainer.innerHTML =
        '<div id="pt-cards-hd"><span>Fluent</span><button id="pt-cards-close">\u00d7</button></div>' +
        '<div id="pt-cards-list"></div>';
      document.body.appendChild(cardContainer);

      cardContainer.querySelector('#pt-cards-close').addEventListener('click', () => {
        cardContainer.style.display = 'none';
        showBubble();
      });

      const list = cardContainer.querySelector('#pt-cards-list');
      list.addEventListener('scroll', () => {
        list.classList.toggle('pt-scrolled', list.scrollTop > 20);
      });

      // Resize edges (left + top)
      const edgeLeft = document.createElement('div');
      edgeLeft.id = 'pt-cards-edge-left';
      const edgeTop = document.createElement('div');
      edgeTop.id = 'pt-cards-edge-top';
      cardContainer.appendChild(edgeLeft);
      cardContainer.appendChild(edgeTop);

      let dragAxis = null, startPos, startSize;
      function onEdgeDown(axis, e) {
        e.preventDefault();
        dragAxis = axis;
        startPos = axis === 'x' ? e.clientX : e.clientY;
        startSize = axis === 'x' ? cardContainer.offsetWidth : cardContainer.offsetHeight;
      }
      edgeLeft.addEventListener('mousedown', (e) => onEdgeDown('x', e));
      edgeTop.addEventListener('mousedown', (e) => onEdgeDown('y', e));

      document.addEventListener('mousemove', (e) => {
        if (!dragAxis) return;
        const delta = startPos - (dragAxis === 'x' ? e.clientX : e.clientY);
        const max = dragAxis === 'x' ? window.innerWidth * 0.8 : window.innerHeight * 0.8;
        const val = Math.max(dragAxis === 'x' ? 280 : 200, Math.min(max, startSize + delta));
        cardContainer.style[dragAxis === 'x' ? 'width' : 'height'] = val + 'px';
      });
      document.addEventListener('mouseup', () => {
        if (!dragAxis) return;
        dragAxis = null;
        chrome.storage.local.set({
          pt_card_size: { w: cardContainer.style.width, h: cardContainer.style.height },
        });
      });

      // Restore saved size
      chrome.storage.local.get('pt_card_size', (r) => {
        if (r.pt_card_size) {
          cardContainer.style.width = r.pt_card_size.w;
          cardContainer.style.height = r.pt_card_size.h;
        }
      });
    }
    if (show) {
      cardContainer.style.display = '';
      hideBubble();
    }
    return cardContainer;
  }

  // --- Floating Bubble ---

  let bubble = null;
  let bubbleEnabled = true;

  chrome.storage.local.get('pt_enable_bubble', (r) => {
    bubbleEnabled = r.pt_enable_bubble !== false;
    if (bubbleEnabled) showBubble();
  });

  function ensureBubble() {
    if (bubble) return bubble;
    bubble = document.createElement('div');
    bubble.id = 'pt-bubble';
    bubble.innerHTML = '<svg viewBox="0 0 128 128"><text x="54" y="96" text-anchor="middle" font-family="sans-serif" font-size="80" font-weight="700" fill="white">F</text><circle cx="98" cy="28" r="8" fill="white" opacity="0.8"/><circle cx="98" cy="28" r="4" fill="white"/></svg>';
    bubble.title = 'Fluent';
    bubble.style.display = 'none';
    bubble.addEventListener('click', () => {
      bubble.style.display = 'none';
      ensureCardContainer(true);
    });
    document.body.appendChild(bubble);
    return bubble;
  }

  function showBubble() {
    if (!bubbleEnabled) return;
    ensureBubble();
    bubble.style.display = '';
  }

  function hideBubble() {
    if (bubble) bubble.style.display = 'none';
  }

  function toggleCardContainer() {
    ensureCardContainer(false);
    if (cardContainer.style.display === 'none') {
      hideBubble();
      cardContainer.style.display = '';
    } else {
      cardContainer.style.display = 'none';
      showBubble();
    }
  }

  function attachSrcCopy(card) {
    const src = card.querySelector('.pt-card-src');
    if (!src) return;
    src.title = '클릭하여 원문 복사';
    src.addEventListener('click', () => {
      const fullText = card.dataset.srcFull || src.textContent;
      navigator.clipboard.writeText(fullText).then(() => {
        src.classList.add('pt-src-copied');
        const orig = src.textContent;
        src.textContent = '원문 복사됨!';
        setTimeout(() => { src.textContent = orig; src.classList.remove('pt-src-copied'); }, 1200);
      });
    });
  }

  function attachBodyCopy(card) {
    const body = card.querySelector('.pt-card-body');
    if (!body) return;
    body.title = '클릭하여 결과 복사';
    body.addEventListener('click', () => {
      navigator.clipboard.writeText(body.textContent).then(() => {
        body.classList.add('pt-body-copied');
        const orig = body.textContent;
        body.textContent = '결과 복사됨!';
        setTimeout(() => { body.textContent = orig; body.classList.remove('pt-body-copied'); }, 1200);
      });
    });
  }

  function renderCard(tag, srcText, bodyText, show = true) {
    const container = ensureCardContainer(show);
    const list = container.querySelector('#pt-cards-list');

    const card = document.createElement('div');
    card.className = 'pt-card';
    card.dataset.tag = tag;
    card.dataset.srcFull = srcText;
    const snippet = srcText.length > 100 ? srcText.slice(0, 100) + '\u2026' : srcText;
    card.innerHTML =
      (tag ? '<div class="pt-card-tag">' + escapeHtml(tag) + '</div>' : '') +
      '<div class="pt-card-src">' + escapeHtml(snippet) + '</div>' +
      '<div class="pt-card-body">' + escapeHtml(bodyText) + '</div>';
    list.appendChild(card);
    attachBodyCopy(card);
    attachSrcCopy(card);
    list.scrollTop = list.scrollHeight;
    return card;
  }

  function addCard(tag, sourceText, loadingText) {
    const container = ensureCardContainer();
    const list = container.querySelector('#pt-cards-list');

    while (list.querySelectorAll('.pt-card').length >= MAX_CARDS) {
      list.querySelector('.pt-card').remove();
    }

    const card = document.createElement('div');
    card.className = 'pt-card pt-card-loading';
    card.dataset.tag = tag;
    card.dataset.srcFull = sourceText;
    const snippet = sourceText.length > 100 ? sourceText.slice(0, 100) + '\u2026' : sourceText;
    card.innerHTML =
      '<div class="pt-card-tag">' + escapeHtml(tag) + '</div>' +
      '<div class="pt-card-src">' + escapeHtml(snippet) + '</div>' +
      '<div class="pt-card-body">' + escapeHtml(loadingText) + '</div>';
    list.appendChild(card);
    list.scrollTop = list.scrollHeight;

    return { card, bodyEl: card.querySelector('.pt-card-body') };
  }

  function finalizeCard(card) {
    card.classList.remove('pt-card-loading');
    attachBodyCopy(card);
    attachSrcCopy(card);
    saveCards();
  }

  // Load saved cards on page load
  loadSavedCards();

  // --- Pre-warm instances (only if model already downloaded) ---

  setTimeout(async () => {
    try {
      // Translator en↔ko
      if ('Translator' in self) {
        const a1 = await Translator.availability({ sourceLanguage: 'en', targetLanguage: 'ko' });
        if (a1 === 'available' && !translator) {
          translator = await Translator.create({ sourceLanguage: 'en', targetLanguage: 'ko' });
        }
      }
      // Summarizer
      if ('Summarizer' in self) {
        const a2 = await Summarizer.availability();
        if (a2 === 'available' && !summarizer) {
          summarizer = await Summarizer.create(await getSummarizerOpts());
        }
      }
      // Rewriter (ko, en)
      if ('Rewriter' in self) {
        const a3 = await Rewriter.availability();
        if (a3 === 'available') {
          if (!rewriterCache['ko']) await getRewriter('ko');
          if (!rewriterCache['en']) await getRewriter('en');
        }
      }
    } catch { /* silent — pre-warm is best-effort */ }
  }, 3000);

  // --- Selection listeners ---

  function showBtnGroup(text, x, y) {
    removeSelBtnGroup();

    selBtnGroup = document.createElement('div');
    selBtnGroup.id = 'pt-sel-group';
    selBtnGroup.style.left = `${x}px`;
    selBtnGroup.style.top = `${y}px`;

    const btnSummarize = document.createElement('button');
    btnSummarize.className = 'pt-sel-btn';
    btnSummarize.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14"><path d="M2 4a1 1 0 011-1h10a1 1 0 110 2H3a1 1 0 01-1-1zm0 4a1 1 0 011-1h10a1 1 0 110 2H3a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H3z"/></svg><span>요약</span>';
    btnSummarize.addEventListener('click', (ev) => { ev.stopPropagation(); summarizeSelection(text); });

    const btnTranslate = document.createElement('button');
    btnTranslate.className = 'pt-sel-btn';
    btnTranslate.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14"><path d="M1.5 1h6a.5.5 0 01.5.5v3a.5.5 0 01-.5.5h-6a.5.5 0 01-.5-.5v-3a.5.5 0 01.5-.5zm8 5h6a.5.5 0 01.5.5v3a.5.5 0 01-.5.5h-6a.5.5 0 01-.5-.5v-3a.5.5 0 01.5-.5zM6 8.5a.5.5 0 01.5-.5h1a.5.5 0 010 1H7v2h1.5a.5.5 0 010 1h-4a.5.5 0 010-1H6V8.5z"/></svg><span>번역</span>';
    btnTranslate.addEventListener('click', (ev) => { ev.stopPropagation(); translateSelectionToCard(text); });

    const btnRewrite = document.createElement('button');
    btnRewrite.className = 'pt-sel-btn';
    btnRewrite.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14"><path d="M11.013 1.427a1.75 1.75 0 012.474 0l1.086 1.086a1.75 1.75 0 010 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 01-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61zM11.189 3L3 11.19v.001l-.463 1.62 1.62-.464L12.998 3.5 11.189 3z"/></svg><span>다듬기</span>';
    btnRewrite.addEventListener('click', (ev) => { ev.stopPropagation(); rewriteSelection(text); });

    if (featureEnabled.summarize) selBtnGroup.appendChild(btnSummarize);
    if (featureEnabled.translate) selBtnGroup.appendChild(btnTranslate);
    if (featureEnabled.rewrite) selBtnGroup.appendChild(btnRewrite);

    // Don't show if no buttons available
    if (!selBtnGroup.children.length) { selBtnGroup = null; return; }
    document.body.appendChild(selBtnGroup);
  }

  // Mouse selection
  document.addEventListener('mouseup', (e) => {
    if (e.target.closest('#pt-sel-group, #pt-cards')) return;
    setTimeout(() => {
      const text = window.getSelection()?.toString().trim();
      removeSelBtnGroup();
      if (!text || text.length < 20) return;
      showBtnGroup(text, e.pageX + 10, e.pageY - 10);
    }, 10);
  });

  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('#pt-sel-group, #pt-cards')) removeSelBtnGroup();
  });

  // --- Translate selection to card ---

  async function translateSelectionToCard(text) {
    removeSelBtnGroup();

    const srcLang = detectLang(text);
    const tgtLang = srcLang === 'ko' ? 'en' : 'ko';
    const useNano = useNanoTranslate && 'LanguageModel' in self;
    const engine = useNano ? 'Nano' : 'API';

    const { card, bodyEl } = addCard(`번역 ${srcLang}\u2192${tgtLang} (${engine})`, text, '번역 중\u2026');

    try {
      // Drag selection: always use Nano when enabled (ignore threshold)
      const result = useNano
        ? await nanoTranslate(text, srcLang, tgtLang)
        : await doTranslate(text, srcLang, tgtLang);
      bodyEl.textContent = result || '번역 결과가 비어있습니다';
      finalizeCard(card);
    } catch (err) {
      bodyEl.textContent = `오류: ${err.message}`;
      card.classList.remove('pt-card-loading');
    }
  }

  // --- Summarize ---

  async function summarizeSelection(text) {
    removeSelBtnGroup();

    if (!('Summarizer' in self)) {
      flashIndicator('Summarizer API 미지원 (Chrome 138+)', 'pt-error', 3000);
      return;
    }

    const { card, bodyEl } = addCard('요약', text, '요약 중\u2026');

    try {
      if (!summarizer) {
        const avail = await Summarizer.availability();
        if (avail === 'unavailable') {
          bodyEl.textContent = 'Summarizer 사용 불가';
          card.classList.remove('pt-card-loading');
          return;
        }
        if (avail !== 'available') {
          bodyEl.textContent = '모델 다운로드 대기 중 (첫 사용 시 수 분 소요)\u2026';
        }

        summarizer = await Summarizer.create({
          ...await getSummarizerOpts(),
          monitor(m) {
            m.addEventListener('downloadprogress', (e) => {
              const pct = Math.round(e.loaded * 100);
              bodyEl.textContent = pct > 0
                ? `모델 다운로드 중 ${pct}%`
                : '모델 다운로드 대기 중 (첫 사용 시 수 분 소요)\u2026';
            });
          },
        });
      }

      bodyEl.textContent = '요약 중\u2026';

      let summary = '';
      try {
        const stream = summarizer.summarizeStreaming(text);
        for await (const chunk of stream) {
          summary += chunk;
          bodyEl.textContent = summary;
        }
      } catch {
        summary = await summarizer.summarize(text);
      }

      if (!summary) {
        bodyEl.textContent = '요약 결과가 비어있습니다';
        card.classList.remove('pt-card-loading');
        return;
      }

      // Translate summary to Korean if result is not Korean
      if (detectLang(summary) !== 'ko' && 'Translator' in self) {
        bodyEl.textContent = '번역 중\u2026';
        const srcLang = getSourceLang();
        if (!translator) {
          translator = await Translator.create({ sourceLanguage: srcLang, targetLanguage: 'ko' });
        }
        summary = await translator.translate(summary);
      }

      bodyEl.textContent = summary;
      finalizeCard(card);
    } catch (err) {
      bodyEl.textContent = `오류: ${err.message}`;
      card.classList.remove('pt-card-loading');
    }
  }

  // --- Rewrite ---

  async function rewriteSelection(text) {
    removeSelBtnGroup();

    if (!('Rewriter' in self)) {
      flashIndicator('Rewriter API 미지원 (Chrome 138+)', 'pt-error', 3000);
      return;
    }

    const lang = detectLang(text);
    const { card, bodyEl } = addCard('다듬기', text, '다듬는 중\u2026');

    try {
      const avail = await Rewriter.availability();
      if (avail === 'unavailable') {
        bodyEl.textContent = 'Rewriter 사용 불가';
        card.classList.remove('pt-card-loading');
        return;
      }
      if (avail !== 'available') {
        bodyEl.textContent = '모델 다운로드 대기 중\u2026';
      }

      const rw = await getRewriter(lang);
      bodyEl.textContent = '다듬는 중\u2026';

      let result = '';
      try {
        const stream = rw.rewriteStreaming(text);
        for await (const chunk of stream) {
          result += chunk;
          bodyEl.textContent = result;
        }
      } catch {
        result = await rw.rewrite(text);
      }

      if (!result) {
        bodyEl.textContent = '결과가 비어있습니다';
        card.classList.remove('pt-card-loading');
        return;
      }

      bodyEl.textContent = result;
      finalizeCard(card);
    } catch (err) {
      bodyEl.textContent = `오류: ${err.message}`;
      card.classList.remove('pt-card-loading');
    }
  }

  // --- In-place helpers ---

  function getEditableText() {
    const active = document.activeElement;
    const isEditable = active &&
      (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' ||
       active.isContentEditable);
    if (!isEditable) return null;

    let text, selStart, selEnd;
    if (active.isContentEditable) {
      text = window.getSelection()?.toString() || active.innerText;
      selStart = 0; selEnd = 0;
    } else {
      selStart = active.selectionStart;
      selEnd = active.selectionEnd;
      text = selStart !== selEnd
        ? active.value.slice(selStart, selEnd)
        : active.value;
    }
    return { active, text: text.trim(), selStart, selEnd };
  }

  function replaceEditableText({ active, selStart, selEnd }, result) {
    if (active.isContentEditable) {
      const sel = window.getSelection();
      if (sel.toString()) {
        document.execCommand('insertText', false, result);
      } else {
        active.innerText = result;
      }
    } else {
      const hasSelection = selStart !== selEnd;
      const before = hasSelection ? active.value.slice(0, selStart) : '';
      const after = hasSelection ? active.value.slice(selEnd) : '';
      active.value = before + result + after;
      active.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // --- Translate in place (⇧⌥T) ---

  async function translateInPlace() {
    const ctx = getEditableText();
    if (!ctx) { flashIndicator('입력 필드를 선택하세요', 'pt-info'); return; }
    if (!ctx.text) { flashIndicator('번역할 텍스트가 없습니다', 'pt-info'); return; }

    const srcLang = detectLang(ctx.text);
    const tgtLang = srcLang === 'ko' ? 'en' : 'ko';
    const useNano = useNanoTranslate && 'LanguageModel' in self;
    const engine = useNano ? 'Nano' : 'API';

    try {
      showIndicator(`번역 중 (${srcLang} \u2192 ${tgtLang}, ${engine})\u2026`, 'pt-progress');
      // In-place: always use Nano when enabled (ignore threshold)
      const result = useNano
        ? await nanoTranslate(ctx.text, srcLang, tgtLang)
        : await doTranslate(ctx.text, srcLang, tgtLang);
      if (!result) { flashIndicator('번역 결과가 비어있습니다', 'pt-error', 2000); return; }
      replaceEditableText(ctx, result);
      const card = renderCard(`번역 ${srcLang}\u2192${tgtLang} (${engine})`, ctx.text, result, false);
      attachBodyCopy(card); saveCards();
      flashIndicator('번역 완료', 'pt-done', 2000);
    } catch (err) {
      flashIndicator(`오류: ${err.message}`, 'pt-error', 3000);
    }
  }

  // --- Summarize in place (⇧⌥S) ---

  async function summarizeInPlace() {
    const ctx = getEditableText();
    if (!ctx) { flashIndicator('입력 필드를 선택하세요', 'pt-info'); return; }
    if (!ctx.text) { flashIndicator('요약할 텍스트가 없습니다', 'pt-info'); return; }
    if (!('Summarizer' in self)) { flashIndicator('Summarizer API 미지원 (Chrome 138+)', 'pt-error', 3000); return; }

    try {
      if (!summarizer) {
        showIndicator('요약 인스턴스 생성 중\u2026', 'pt-progress');
        summarizer = await Summarizer.create(await getSummarizerOpts());
      }

      showIndicator('요약 중\u2026', 'pt-progress');
      let result = '';
      try {
        const stream = summarizer.summarizeStreaming(ctx.text);
        for await (const chunk of stream) { result += chunk; }
      } catch {
        result = await summarizer.summarize(ctx.text);
      }

      if (!result) { flashIndicator('요약 결과가 비어있습니다', 'pt-error', 2000); return; }

      const inputLang = detectLang(ctx.text);
      const resultLang = detectLang(result);
      if (inputLang !== resultLang && 'Translator' in self) {
        showIndicator('번역 중\u2026', 'pt-progress');
        const src = resultLang === 'ko' ? 'ko' : 'en';
        const tgt = inputLang === 'ko' ? 'ko' : 'en';
        const t = await Translator.create({ sourceLanguage: src, targetLanguage: tgt });
        result = await t.translate(result);
      }

      replaceEditableText(ctx, result);
      const card = renderCard('요약', ctx.text, result, false);
      attachBodyCopy(card); saveCards();
      flashIndicator('요약 완료', 'pt-done', 2000);
    } catch (err) {
      flashIndicator(`오류: ${err.message}`, 'pt-error', 3000);
    }
  }

  // --- Rewrite in place (⇧⌥R) ---

  async function rewriteInPlace() {
    const ctx = getEditableText();
    if (!ctx) { flashIndicator('입력 필드를 선택하세요', 'pt-info'); return; }
    if (!ctx.text) { flashIndicator('다듬을 텍스트가 없습니다', 'pt-info'); return; }
    if (!('Rewriter' in self)) { flashIndicator('Rewriter API 미지원 (Chrome 138+)', 'pt-error', 3000); return; }

    const lang = detectLang(ctx.text);

    try {
      if (!rewriterCache[lang]) {
        showIndicator('다듬기 인스턴스 생성 중\u2026', 'pt-progress');
      }
      const rw = await getRewriter(lang);
      showIndicator('다듬는 중\u2026', 'pt-progress');

      let result = '';
      try {
        const stream = rw.rewriteStreaming(ctx.text);
        for await (const chunk of stream) { result += chunk; }
      } catch {
        result = await rw.rewrite(ctx.text);
      }

      if (!result) { flashIndicator('결과가 비어있습니다', 'pt-error', 2000); return; }
      replaceEditableText(ctx, result);
      const card = renderCard('다듬기', ctx.text, result, false);
      attachBodyCopy(card); saveCards();
      flashIndicator('다듬기 완료', 'pt-done', 2000);
    } catch (err) {
      flashIndicator(`오류: ${err.message}`, 'pt-error', 3000);
    }
  }

  // --- React to settings changes ---

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.pt_rewriter_context_ko || changes.pt_rewriter_context_en || changes.pt_rewriter_tone) {
      for (const key of Object.keys(rewriterCache)) {
        delete rewriterCache[key];
      }
    }
    if (changes.pt_summarize_type || changes.pt_summarize_length) {
      summarizer = null;
    }
    if (changes.pt_max_cards) {
      MAX_CARDS = changes.pt_max_cards.newValue || 10;
    }
  });

  // --- Listen ---

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === 'toggle-translate') toggle();
    if (msg.action === 'toggle-card-panel') toggleCardContainer();
    if (msg.action === 'translate-in-place') translateInPlace();
    if (msg.action === 'summarize-in-place') summarizeInPlace();
    if (msg.action === 'rewrite-in-place') rewriteInPlace();
  });
})();
