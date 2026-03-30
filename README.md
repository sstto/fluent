# Fluent

On-device AI Chrome Extension — 번역, 요약, 다듬기를 클라우드 없이 브라우저에서 처리합니다.

Chrome의 내장 AI API(Translator, Summarizer, Rewriter)를 활용하며, 모든 처리가 로컬에서 이루어져 데이터가 외부로 전송되지 않습니다.

## 요구 사항

- **Chrome 138+** (Canary / Dev 채널)
- **Gemini Nano 모델** 다운로드 완료 (최초 1회, 약 22GB 여유 공간 필요)

## 설치

1. `chrome://extensions` 접속
2. 우측 상단 **개발자 모드** 활성화
3. **압축해제된 확장 프로그램을 로드합니다** 클릭 → 이 폴더 선택

## Chrome 플래그 설정

아래 주소를 주소창에 붙여넣고 각각 **Enabled** 로 변경 후 Chrome을 재시작하세요.

| 플래그 | 용도 |
|--------|------|
| `chrome://flags/#optimization-guide-on-device-model` | On-device 모델 활성화 |
| `chrome://flags/#prompt-api-for-gemini-nano` | Prompt API |
| `chrome://flags/#rewriter-api-for-gemini-nano` | Rewriter API (다듬기) |

모델 다운로드 상태는 `chrome://on-device-internals/` 에서 확인할 수 있습니다.

## 핵심 기능

### 1. 전체 페이지 번역 (플립플랍)

페이지 전체를 한국어로 번역합니다. 원문과 번역문을 즉시 전환할 수 있습니다.

- 단축키: `⇧⌥A`
- 첫 번역 시 API 호출, 이후 토글은 캐시에서 즉시 전환
- MathJax, SVG, CODE 등 특수 요소는 보존

### 2. 드래그 선택 메뉴

텍스트를 20자 이상 드래그하면 커서 옆에 버튼 그룹이 나타납니다.

| 버튼 | 기능 | 결과 위치 |
|------|------|----------|
| **요약** | 선택한 텍스트를 TL;DR 요약 | Fluent 카드 패널 |
| **번역** | 한↔영 자동 감지 번역 | Fluent 카드 패널 |
| **다듬기** | 문법 교정 및 문체 개선 | Fluent 카드 패널 |

### 3. 인플레이스 (입력 필드 내 직접 교체)

입력 필드(`textarea`, `input`, `contenteditable`)에서 텍스트를 선택하고 단축키를 누르면 결과가 원문을 대체합니다.

| 단축키 | 기능 |
|--------|------|
| `⇧⌥T` | 선택 텍스트 번역 (한↔영 자동) |
| `⇧⌥S` | 선택 텍스트 요약 |
| `⇧⌥R` | 선택 텍스트 다듬기 (문법 교정) |

인플레이스 결과도 Fluent 카드 패널에 히스토리로 남습니다.

### 4. Fluent 카드 패널

우하단 카드 패널에 요약/번역/다듬기 결과가 쌓입니다.

- **원문 클릭** → 원문 전체 클립보드 복사
- **결과 클릭** → 결과 클립보드 복사
- 왼쪽 변/위쪽 변 드래그로 크기 조절 (새로고침 후 유지)
- 카드 히스토리는 `chrome.storage`에 저장되어 새로고침/재방문 시 복원
- 최대 카드 수 설정 가능 (기본 10개)

### 5. Fluent 버블

우하단 플로팅 아이콘(F)으로, 클릭하면 카드 패널이 열립니다. 패널을 닫으면 다시 버블로 표시됩니다. 설정에서 비활성화 가능합니다.

## 설정

확장 프로그램 아이콘 우클릭 → **옵션** 또는 `chrome://extensions` 에서 Fluent의 **세부정보** → **확장 프로그램 옵션**

| 항목 | 설명 |
|------|------|
| 기능 활성화 | 번역 / 요약 / 다듬기 개별 on/off |
| Fluent 버블 | 플로팅 아이콘 on/off |
| 다듬기 프롬프트 | 한국어/영어 별도 커스텀 프롬프트 |
| 다듬기 문체 | 격식체 / 원문 유지 / 구어체 |
| 요약 타입 | TL;DR / Key Points / Teaser / Headline |
| 요약 길이 | 짧게 / 보통 / 길게 |
| 최대 카드 수 | 1~50개 (기본 10) |
| 기록 전체 삭제 | 저장된 카드 히스토리 초기화 |

단축키 변경은 `chrome://extensions/shortcuts` 에서 가능합니다.

## 단축키 요약

| 단축키 | 기능 |
|--------|------|
| `⇧⌥A` | 전체 페이지 번역 토글 |
| `⇧⌥T` | 인플레이스 번역 |
| `⇧⌥S` | 인플레이스 요약 |
| `⇧⌥R` | 인플레이스 다듬기 |

## 개발

```bash
npm install
npm test           # vitest 단위 테스트 실행
npm run test:watch  # watch 모드
```

## 파일 구조

```
manifest.json    — MV3 매니페스트
background.js    — 단축키/아이콘 → content script 메시지 전달
content.js       — 번역, 요약, 다듬기, 카드 UI, 플립플랍
styles.css       — 인디케이터, 버튼, 카드, 버블 스타일
options.html/js  — 설정 페이지
lib.js           — 테스트 가능한 순수 로직
icons/           — 확장 아이콘 (16/32/48/128px)
tests/           — vitest 단위 테스트
```

## 라이선스

MIT
