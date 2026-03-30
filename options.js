(() => {
  'use strict';

  const DEFAULT_CONTEXT_KO = '문법 교정에 집중하세요. 맞춤법, 띄어쓰기, 문법 오류를 수정하되 원래 의미를 유지하세요. 반드시 한국어로 출력하세요. 절대 다른 언어로 번역하지 마세요.';
  const DEFAULT_CONTEXT_EN = 'Focus on grammar correction. Fix spelling, punctuation, and grammatical errors while maintaining the original meaning.';
  const DEFAULT_TONE = 'more-formal';
  const DEFAULT_SUMMARIZE_TYPE = 'tldr';
  const DEFAULT_SUMMARIZE_LENGTH = 'short';
  const DEFAULT_MAX_CARDS = 10;

  const $translatePrompt = document.getElementById('translate-prompt');
  const $contextKo = document.getElementById('context-ko');
  const $contextEn = document.getElementById('context-en');
  const $tone = document.getElementById('tone');
  const $summarizeType = document.getElementById('summarize-type');
  const $summarizeLength = document.getElementById('summarize-length');
  const $maxCards = document.getElementById('max-cards');
  const $enableTranslate = document.getElementById('enable-translate');
  const $enableSummarize = document.getElementById('enable-summarize');
  const $enableRewrite = document.getElementById('enable-rewrite');
  const $enableBubble = document.getElementById('enable-bubble');
  const $nanoTranslate = document.getElementById('nano-translate');
  const $nanoThreshold = document.getElementById('nano-threshold');
  const $nanoThresholdVal = document.getElementById('nano-threshold-val');
  const $nanoThresholdRow = document.getElementById('nano-threshold-row');
  const $maxCardsVal = document.getElementById('max-cards-val');
  const $btnSave = document.getElementById('btn-save');
  const $btnClear = document.getElementById('btn-clear');
  const $toast = document.getElementById('toast');

  // --- Load saved settings ---

  function loadSettings() {
    chrome.storage.local.get(
      ['pt_translate_prompt', 'pt_rewriter_context_ko', 'pt_rewriter_context_en', 'pt_rewriter_tone', 'pt_summarize_type', 'pt_summarize_length', 'pt_max_cards', 'pt_disable_translate', 'pt_disable_summarize', 'pt_disable_rewrite', 'pt_enable_bubble', 'pt_nano_translate', 'pt_nano_threshold'],
      (result) => {
        $translatePrompt.value = result.pt_translate_prompt ?? 'Translate naturally and accurately, preserving the original tone and meaning. Use appropriate formality for the target language. Keep technical terms, proper nouns, and code as-is. Output ONLY the translation.';
        $contextKo.value = result.pt_rewriter_context_ko ?? DEFAULT_CONTEXT_KO;
        $contextEn.value = result.pt_rewriter_context_en ?? DEFAULT_CONTEXT_EN;
        $tone.value = result.pt_rewriter_tone ?? DEFAULT_TONE;
        $summarizeType.value = result.pt_summarize_type ?? DEFAULT_SUMMARIZE_TYPE;
        $summarizeLength.value = result.pt_summarize_length ?? DEFAULT_SUMMARIZE_LENGTH;
        $maxCards.value = result.pt_max_cards ?? DEFAULT_MAX_CARDS;
        $enableTranslate.checked = !result.pt_disable_translate;
        $enableSummarize.checked = !result.pt_disable_summarize;
        $enableRewrite.checked = !result.pt_disable_rewrite;
        $enableBubble.checked = result.pt_enable_bubble !== false;
        $nanoTranslate.checked = !!result.pt_nano_translate;
        $nanoThreshold.value = result.pt_nano_threshold ?? 200;
        $nanoThresholdVal.textContent = $nanoThreshold.value + '자';
        $maxCardsVal.textContent = $maxCards.value + '개';
        toggleNanoThreshold();
      }
    );
  }

  // --- Save settings ---

  function saveSettings() {
    const maxCards = parseInt($maxCards.value, 10) || DEFAULT_MAX_CARDS;

    chrome.storage.local.set({
      pt_translate_prompt: $translatePrompt.value.trim() || '',
      pt_rewriter_context_ko: $contextKo.value.trim() || DEFAULT_CONTEXT_KO,
      pt_rewriter_context_en: $contextEn.value.trim() || DEFAULT_CONTEXT_EN,
      pt_rewriter_tone: $tone.value,
      pt_summarize_type: $summarizeType.value,
      pt_summarize_length: $summarizeLength.value,
      pt_max_cards: maxCards,
      pt_disable_translate: !$enableTranslate.checked,
      pt_disable_summarize: !$enableSummarize.checked,
      pt_disable_rewrite: !$enableRewrite.checked,
      pt_enable_bubble: $enableBubble.checked,
      pt_nano_translate: $nanoTranslate.checked,
      pt_nano_threshold: Math.max(0, Math.min(2000, parseInt($nanoThreshold.value, 10) || 200)),
    }, () => {
      showToast();
    });
  }

  // --- Nano threshold toggle ---

  function toggleNanoThreshold() {
    $nanoThresholdRow.style.display = $nanoTranslate.checked ? '' : 'none';
  }

  $nanoTranslate.addEventListener('change', toggleNanoThreshold);

  // Slider live value display
  $nanoThreshold.addEventListener('input', () => {
    $nanoThresholdVal.textContent = $nanoThreshold.value + '자';
  });
  $maxCards.addEventListener('input', () => {
    $maxCardsVal.textContent = $maxCards.value + '개';
  });

  // --- Toast ---

  function showToast() {
    $toast.classList.add('show');
    setTimeout(() => $toast.classList.remove('show'), 1800);
  }

  // --- Clear history ---

  function clearHistory() {
    if (!confirm('기록을 모두 삭제하시겠습니까?')) return;
    chrome.storage.local.remove('pt_cards', () => {
      showToastMessage('기록이 삭제되었습니다');
    });
  }

  function showToastMessage(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    setTimeout(() => {
      $toast.classList.remove('show');
      $toast.textContent = '저장됨';
    }, 1800);
  }

  // --- Event listeners ---

  $btnSave.addEventListener('click', saveSettings);
  $btnClear.addEventListener('click', clearHistory);

  // Copy chrome:// URLs on click
  document.querySelectorAll('.flag-url').forEach((el) => {
    el.addEventListener('click', () => {
      const text = el.textContent;
      navigator.clipboard.writeText(text).then(() => {
        const original = el.textContent;
        el.textContent = '복사됨!';
        el.style.background = '#d4edda';
        el.style.color = '#155724';
        setTimeout(() => {
          el.textContent = original;
          el.style.background = '';
          el.style.color = '';
        }, 1200);
      });
    });
  });

  // --- Init ---

  loadSettings();
})();
