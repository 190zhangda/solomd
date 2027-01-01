#!/usr/bin/env node
/**
 * Generate studio-grade ASO-optimized App Store screenshots for SoloMD v5.7.4.
 *
 * Uses a single persistent headless Chrome instance over CDP (`Page.captureScreenshot`)
 * to render crisp Retina PNGs at exact App Store Connect dimensions:
 *   - ios-iphone : 1320 x 2868 (APP_IPHONE_67)
 *   - ios-ipad   : 2064 x 2752 (APP_IPAD_PRO_3GEN_129)
 *   - macos      : 2880 x 1800 (APP_DESKTOP)
 *
 * Usage:
 *   node scripts/generate-aso-screenshots.mjs --locales zh-Hans,en-US
 *   node scripts/generate-aso-screenshots.mjs --all
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW_ROOT = path.join(ROOT, 'app-store', 'v5', 'screenshots-raw');
const OUT_ROOT = path.join(ROOT, 'app-store', 'v5', 'screenshots');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const DEVICES = {
  'ios-iphone': { width: 1320, height: 2868, kind: 'iphone' },
  'ios-ipad': { width: 2064, height: 2752, kind: 'ipad' },
  macos: { width: 2880, height: 1800, kind: 'macos' },
};

// 7 cohesive App Store story cards (Cards 1-3 are search-result hero cards!)
const COPY = {
  'zh-Hans': {
    badge: ['100% 永久免费开源', '0 订阅 · 无广告 · 纯本地 .md'],
    cards: [
      {
        id: '01-hero',
        theme: 'warm',
        eyebrow: '100% 永久免费开源 · 0 订阅无广告',
        title: '纯本地 Markdown 笔记',
        subtitle: '打开即写，普通 .md 文件永远属于你',
        pills: ['无需注册账号', '极速轻量原生', '十年可读'],
        rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' },
      },
      {
        id: '02-wysiwyg',
        theme: 'indigo',
        eyebrow: '实时所见即所得 · 精准排版',
        title: 'LaTeX 公式 & Mermaid 图表',
        subtitle: '光标离开自动隐藏标记，表格原地可视化编辑',
        pills: ['KaTeX 行内/块级公式', '流程图 / 时序图 / 甘特图', '分栏同步滚动'],
        rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' },
      },
      {
        id: '03-mindmap',
        theme: 'teal',
        eyebrow: '整篇文档一键可视化',
        title: '双向思维导图视图',
        subtitle: '标题与列表秒变脑图，节点修改无损同步回原文',
        pills: ['拖拽重组节点', '自定义图标', '保留公式与代码块'],
        custom: 'mindmap',
      },
      {
        id: '04-ai-whiteboard',
        theme: 'violet',
        eyebrow: 'AI 写作助手 · 自由白板',
        title: '本地知识库问答 & 手绘画板',
        subtitle: '接入 Ollama 或主流大模型，基于 [[双链]] 检索与润色',
        pills: ['按需启用不传隐私', 'tldraw / Excalidraw 白板', '润色 / 摘要 / 问答'],
        custom: 'ai',
      },
      {
        id: '05-sync-export',
        theme: 'sky',
        eyebrow: '多端零知识加密 · 9 格式导出',
        title: '多云同步 & 一键导出 PDF/Word',
        subtitle: 'iCloud / WebDAV / 坚果云 / 百度网盘 / OneDrive / R2',
        pills: ['端到端加密防误删', '矢量书签目录 PDF', 'Word / 离线 HTML'],
        custom: 'sync',
      },
      {
        id: '06-search-outline',
        theme: 'sand',
        eyebrow: '毫秒级全文检索 · 双向链接',
        title: '大纲目录 · 任务清单 · 全库搜索',
        subtitle: '轻松管理数千篇本地笔记，随时定位灵感与待办',
        pills: ['[[双链]] 反向链接', '正则查找替换', '可点选任务清单'],
        rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' },
      },
      {
        id: '07-dark-themes',
        theme: 'dark',
        eyebrow: '5 款护眼深色主题 · 中文深度优化',
        title: '沉浸专注写作 · 简繁转换校对',
        subtitle: '专注模式、打字机模式与 GBK / Big5 历史编码兼容',
        pills: ['5 款高质感深色主题', '中文标点一键校对', '简繁互转 & 拼音'],
        rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' },
      },
    ],
    ui: {
      seg: ['实时', '源码', '分栏', '脑图'],
      mindmapRoot: 'SoloMD v5.7 产品架构',
      mindmapBranches: [
        ['写作体验', ['实时所见即所得', 'KaTeX 数学公式', '表格原地编辑']],
        ['AI 与可视化', ['双向思维导图', '本地知识库 RAG', '自由手绘白板']],
        ['同步与导出', ['端到端加密云同步', '矢量目录 PDF', 'Word / HTML 手册']],
      ],
      aiTitle: 'AI 知识库助手 · 本地检索',
      aiQ: '总结 [[产品路线图]] 和 [[发布流程]] 的核心里程碑',
      aiA: '已检索本地 3 篇关联笔记（零隐私外泄）：\n1. 双向思维导图无损回写已上线\n2. 多端加密同步按通道独立基线守护\n3. 9 格式统一导出中心支持矢量 PDF 目录',
      aiCite: '引用来源：[[产品路线图.md]] · [[发布流程.md]]',
      wbTitle: '自由白板画板 · 嵌入式架构草图',
      syncTitle: '多端零知识加密同步',
      syncProviders: ['iCloud 云盘', 'WebDAV / 坚果云', '百度网盘', 'OneDrive', 'Dropbox', 'Cloudflare R2', 'Git 自动同步'],
      syncHighlights: [
        '按同步通道独立隔离基线，杜绝跨端误删',
        '零知识端到端 AES-256-GCM 文件加密',
        '多端冲突自动快照备份，随时一键还原',
      ],
      syncStatus: '独立通道基线 · 端到端 AES-GCM 加密 · 冲突版本快照',
      exportTitle: '9 格式统一导出中心',
      exportItems: ['矢量 PDF（书签目录）', 'Word (.docx 模板)', '离线搜索 HTML 手册', 'Reveal.js 幻灯片', 'EPUB 电子书', '公众号富文本复制'],
    },
  },
  'zh-Hant': {
    cards: [
      { id: '01-hero', theme: 'warm', eyebrow: '100% 永久免費開源 · 0 訂閱無廣告', title: '純本地 Markdown 筆記', subtitle: '打開即寫，普通 .md 檔案永遠屬於你', pills: ['無需註冊帳號', '極速輕量原生', '十年可讀'], rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' } },
      { id: '02-wysiwyg', theme: 'indigo', eyebrow: '即時所見即所得 · 精準排版', title: 'LaTeX 公式 & Mermaid 圖表', subtitle: '游標離開自動隱藏標記，表格原地視覺化編輯', pills: ['KaTeX 行內/區塊公式', '流程圖 / 時序圖 / 甘特圖', '分欄同步捲動'], rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' } },
      { id: '03-mindmap', theme: 'teal', eyebrow: '整篇文件一鍵視覺化', title: '雙向心智圖視圖', subtitle: '標題與清單秒變心智圖，節點修改無損寫回原文', pills: ['拖曳重組節點', '自訂圖示', '保留公式與程式碼'], custom: 'mindmap' },
      { id: '04-ai-whiteboard', theme: 'violet', eyebrow: 'AI 寫作助手 · 自由白板', title: '本地知識庫問答 & 手繪畫板', subtitle: '支援 Ollama 或主流大模型，基於 [[雙鏈]] 檢索與潤飾', pills: ['按需啟用不傳隱私', 'tldraw / Excalidraw 白板', '潤飾 / 摘要 / 問答'], custom: 'ai' },
      { id: '05-sync-export', theme: 'sky', eyebrow: '多端零知識加密 · 9 格式匯出', title: '多雲同步 & 一鍵匯出 PDF/Word', subtitle: 'iCloud / WebDAV / OneDrive / Dropbox / R2 / Git', pills: ['端對端加密防誤刪', '向量書籤目錄 PDF', 'Word / 離線 HTML'], custom: 'sync' },
      { id: '06-search-outline', theme: 'sand', eyebrow: '毫秒級全文檢索 · 雙向連結', title: '大綱目錄 · 任務清單 · 全庫搜尋', subtitle: '輕鬆管理數千篇本地筆記，隨時定位靈感與待辦', pills: ['[[雙鏈]] 反向連結', '正規表示式搜尋', '可點選任務清單'], rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' } },
      { id: '07-dark-themes', theme: 'dark', eyebrow: '5 款護眼深色主題 · 中文深度最佳化', title: '沉浸專注寫作 · 繁簡轉換校對', subtitle: '專注模式、打字機模式與 Big5 / GBK 編碼相容', pills: ['5 款高質感深色主題', '中文標點一鍵校對', '繁簡互轉 & 拼音'], rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' } },
    ],
    ui: {
      seg: ['即時', '原始碼', '分欄', '心智圖'],
      mindmapRoot: 'SoloMD v5.7 產品架構',
      mindmapBranches: [
        ['寫作體驗', ['即時所見即所得', 'KaTeX 數學公式', '表格原地編輯']],
        ['AI 與視覺化', ['雙向心智圖', '本地知識庫 RAG', '自由手繪白板']],
        ['同步與匯出', ['端對端加密雲同步', '向量目錄 PDF', 'Word / HTML 手冊']],
      ],
      aiTitle: 'AI 知識庫助手 · 本地檢索',
      aiQ: '總結 [[產品路線圖]] 與 [[發布流程]] 的核心里程碑',
      aiA: '已檢索本地 3 篇關聯筆記（零隱私外洩）：\n1. 雙向心智圖無損回寫已上線\n2. 多端加密同步按通道獨立基線守護\n3. 9 格式統一匯出中心支援向量 PDF 目錄',
      aiCite: '引用來源：[[產品路線圖.md]] · [[發布流程.md]]',
      wbTitle: '自由白板畫板 · 嵌入式架構草圖',
      syncTitle: '多端零知識加密同步',
      syncProviders: ['iCloud 雲碟', 'WebDAV', 'OneDrive', 'Dropbox', 'Cloudflare R2', 'Git 自動同步'],
      syncHighlights: [
        '按同步通道獨立隔離基線，杜絕跨端誤刪',
        '零知識端對端 AES-256-GCM 檔案加密',
        '多端衝突自動快照備份，隨時一鍵還原',
      ],
      syncStatus: '獨立通道基線 · 端對端 AES-GCM 加密 · 衝突版本快照',
      exportTitle: '9 格式統一匯出中心',
      exportItems: ['向量 PDF（書籤目錄）', 'Word (.docx 範本)', '離線搜尋 HTML 手冊', 'Reveal.js 簡報', 'EPUB 電子書', '富文字一鍵複製'],
    },
  },
  'en-US': {
    cards: [
      { id: '01-hero', theme: 'warm', eyebrow: '100% FREE FOREVER · OPEN SOURCE · NO ADS', title: 'Local-First Markdown Notes', subtitle: 'Plain .md files you own forever — no account, no subscription', pills: ['Zero Subscriptions', 'Offline First', 'Fast & Native'], rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' } },
      { id: '02-wysiwyg', theme: 'indigo', eyebrow: 'LIVE WYSIWYG · REAL TYPOGRAPHY', title: 'KaTeX Math & Mermaid Diagrams', subtitle: 'Syntax hides as you write, with visual in-place table editing', pills: ['Inline & Display LaTeX', 'Flowcharts & Gantt', 'Synced Split View'], rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' } },
      { id: '03-mindmap', theme: 'teal', eyebrow: 'ONE-CLICK VISUAL THINKING', title: 'Two-Way Mindmap View', subtitle: 'Turn headings into a live mindmap — edits sync losslessly back', pills: ['Drag & Reorder Nodes', 'Custom Icons', 'Keeps Math & Code'], custom: 'mindmap' },
      { id: '04-ai-whiteboard', theme: 'violet', eyebrow: 'AI COPILOT · FREEFORM WHITEBOARD', title: 'Local Vault AI & Drawing Canvas', subtitle: 'Connect local Ollama or your API key for [[backlink]] Q&A & sketches', pills: ['Opt-In Privacy', 'tldraw & Excalidraw', 'Rewrite & Summarize'], custom: 'ai' },
      { id: '05-sync-export', theme: 'sky', eyebrow: 'ZERO-KNOWLEDGE SYNC · 9-FORMAT EXPORT', title: 'Encrypted Cloud Sync & PDF/Word', subtitle: 'iCloud, WebDAV, OneDrive, Dropbox, Cloudflare R2 & Git', pills: ['AES-GCM Encryption', 'Vector PDF with TOC', 'Word .docx & HTML'], custom: 'sync' },
      { id: '06-search-outline', theme: 'sand', eyebrow: 'INSTANT FULL-VAULT SEARCH', title: 'Backlinks, Outline & Task Lists', subtitle: 'Navigate thousands of plain-text notes with regex search & wiki links', pills: ['[[Wiki]] Backlinks', 'Regex Find & Replace', 'Tappable Checklists'], rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' } },
      { id: '07-dark-themes', theme: 'dark', eyebrow: '5 CRAFTED DARK THEMES · FOCUS MODE', title: 'Calm Distraction-Free Writing', subtitle: 'Focus mode, typewriter scroll, and 20+ carefully tuned color palettes', pills: ['5 Dark Themes', 'Typewriter Mode', 'Zero Tracking'], rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' } },
    ],
    ui: {
      seg: ['Live', 'Source', 'Split', 'Mindmap'],
      mindmapRoot: 'SoloMD v5.7 Architecture',
      mindmapBranches: [
        ['Writing First', ['Live WYSIWYG Edit', 'KaTeX Math Formulas', 'Visual Table Editor']],
        ['AI & Visuals', ['Two-Way Mindmap', 'Local Vault RAG Q&A', 'Freeform Whiteboard']],
        ['Sync & Export', ['Encrypted Multi-Cloud', 'Vector PDF + TOC', 'Word & Offline HTML']],
      ],
      aiTitle: 'Local Vault AI Assistant',
      aiQ: 'Summarize key milestones from [[Roadmap]] and [[Release Flow]]',
      aiA: 'Matched 3 local notes (100% private):\n1. Lossless two-way Mindmap View shipped\n2. Per-backend encrypted cloud sync isolation\n3. 9-format Export Center with vector PDF TOC',
      aiCite: 'Sources: [[Roadmap.md]] · [[Release Flow.md]]',
      wbTitle: 'Freeform Whiteboard · Embedded Sketch',
      syncTitle: 'Zero-Knowledge Encrypted Sync',
      syncProviders: ['iCloud Drive', 'WebDAV', 'OneDrive', 'Dropbox', 'Cloudflare R2', 'Git Auto-Sync'],
      syncHighlights: [
        'Per-backend isolated sync baselines — zero accidental deletes',
        'End-to-end AES-256-GCM encryption before files leave device',
        'Automatic conflict snapshots for one-click safe recovery',
      ],
      syncStatus: 'Isolated Baselines · End-to-End AES-GCM · Conflict Snapshots',
      exportTitle: '9-Format Export Center',
      exportItems: ['Vector PDF (TOC & Bookmarks)', 'Word (.docx Templates)', 'Searchable Offline HTML', 'Reveal.js Slides', 'EPUB eBook', 'Rich Text Copy'],
    },
  },
  ja: {
    cards: [
      { id: '01-hero', theme: 'warm', eyebrow: '永久無料・オープンソース・広告なし', title: 'ローカル保存の Markdown ノート', subtitle: 'アカウント不要、あなたの .md ファイルをそのまま高速編集', pills: ['サブスク不要', '完全オフライン', 'Appleシリコン最適化'], rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' } },
      { id: '02-wysiwyg', theme: 'indigo', eyebrow: 'ライブ WYSIWYG 執筆', title: 'KaTeX 数式 & Mermaid 図表', subtitle: '記号を自動隠し、表もその場でビジュアル編集', pills: ['インライン/ブロック数式', 'フローチャート・ガント図', '同期分割ビュー'], rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' } },
      { id: '03-mindmap', theme: 'teal', eyebrow: '長文構成をワンクリック可視化', title: '双方向マインドマップ表示', subtitle: '見出しを即座にマップ化、編集は原文へ無劣化同期', pills: ['ドラッグ並び替え', 'アイコン設定', '数式・コードを保持'], custom: 'mindmap' },
      { id: '04-ai-whiteboard', theme: 'violet', eyebrow: 'AI 執筆支援・ホワイトボード', title: 'ローカル知識ベース Q&A & 白板', subtitle: 'Ollama や自前 API で [[リンク]] 検索と推敲を安全に実行', pills: ['オプトイン設計', 'tldraw / Excalidraw', '要約・リライト'], custom: 'ai' },
      { id: '05-sync-export', theme: 'sky', eyebrow: 'ゼロ知識暗号化同期・9形式出力', title: 'マルチクラウド同期 & PDF/Word 出力', subtitle: 'iCloud / WebDAV / OneDrive / Dropbox / R2 / Git 対応', pills: ['エンドツーエンド暗号化', '目次付きベクターPDF', 'Word / 検索付HTML'], custom: 'sync' },
      { id: '06-search-outline', theme: 'sand', eyebrow: '高速全文検索・双方向リンク', title: 'アウトライン・タスク・全文検索', subtitle: '数千件の Markdown メモも正規表現とバックリンクで瞬時に発見', pills: ['[[Wiki]] バックリンク', '正規表現検索置換', 'チェックリスト'], rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' } },
      { id: '07-dark-themes', theme: 'dark', eyebrow: '5種類のダークテーマ・集中モード', title: '目に優しい洗練された執筆空間', subtitle: 'フォーカスモード、タイプライター、20種以上の配色', pills: ['5種ダークテーマ', 'タイプライター表示', 'トラッキングゼロ'], rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' } },
    ],
  },
  ko: {
    cards: [
      { id: '01-hero', theme: 'warm', eyebrow: '100% 평생 무료 · 오픈소스 · 광고 없음', title: '로컬 우선 마크다운 노트', subtitle: '계정과 구독 없이 내 기기의 .md 파일을 바로 작성', pills: ['구독료 0원', '오프라인 우선', 'Apple Silicon 네이티브'], rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' } },
      { id: '02-wysiwyg', theme: 'indigo', eyebrow: '실시간 WYSIWYG 편집', title: 'KaTeX 수식 & Mermaid 다이어그램', subtitle: '커서가 떠나면 기호 자동 숨김, 시각적 표 편집 지원', pills: ['인라인/블록 수식', '플로우차트 · 간트차트', '분할 동기화 스크롤'], rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' } },
      { id: '03-mindmap', theme: 'teal', eyebrow: '원클릭 구조 시각화', title: '양방향 마인드맵 보기', subtitle: '문서 제목을 마인드맵으로 편집하고 원본에 무손실 반영', pills: ['드래그 노드 재정렬', '커스텀 아이콘', '수식·코드 보존'], custom: 'mindmap' },
      { id: '04-ai-whiteboard', theme: 'violet', eyebrow: 'AI 글쓰기 · 화이트보드', title: '로컬 볼트 AI & 자유 화이트보드', subtitle: '로컬 Ollama 또는 개인 API로 [[백링크]] 기반 질문과 윤문', pills: ['선택형 개인정보 보호', 'tldraw / Excalidraw', '요약 · 교정'], custom: 'ai' },
      { id: '05-sync-export', theme: 'sky', eyebrow: '제로 지식 암호화 동기화 · 9종 내보내기', title: '멀티 클라우드 동기화 & PDF/Word', subtitle: 'iCloud, WebDAV, OneDrive, Dropbox, R2, Git 지원', pills: ['종단간 암호화', '목차 포함 벡터 PDF', 'Word · 오프라인 HTML'], custom: 'sync' },
      { id: '06-search-outline', theme: 'sand', eyebrow: '초고속 전체 검색 · 양방향 링크', title: '개요 · 할 일 목록 · 전체 검색', subtitle: '수천 개의 노트도 정규식 검색과 위키 링크로 즉시 탐색', pills: ['[[위키]] 백링크', '정규식 찾기/바꾸기', '체크리스트'], rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' } },
      { id: '07-dark-themes', theme: 'dark', eyebrow: '5가지 다크 테마 · 집중 모드', title: '눈이 편안한 몰입 글쓰기', subtitle: '포커스 모드, 타자기 모드, 20+ 정교한 색상 테마', pills: ['5종 다크 테마', '타자기 스크롤', '추적 없음'], rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' } },
    ],
  },
  'de-DE': {
    cards: [
      { id: '01-hero', theme: 'warm', eyebrow: '100% KOSTENLOS · OPEN SOURCE · OHNE ABO', title: 'Lokaler Markdown-Editor', subtitle: 'Klare .md-Dateien auf deinem Gerät — ohne Konto, ohne Werbung', pills: ['Kein Abo', 'Offline-First', 'Apple Silicon Nativ'], rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' } },
      { id: '02-wysiwyg', theme: 'indigo', eyebrow: 'LIVE-WYSIWYG · KLARE TYPOGRAFIE', title: 'KaTeX-Formeln & Mermaid-Diagramme', subtitle: 'Syntax verschwindet beim Schreiben, inkl. visuellem Tabelleneditor', pills: ['Inline & Block LaTeX', 'Flussdiagramme', 'Geteilte Ansicht'], rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' } },
      { id: '03-mindmap', theme: 'teal', eyebrow: 'STRUKTUR AUF EINEN KLICK', title: 'Zwei-Wege-Mindmap-Ansicht', subtitle: 'Überschriften als Mindmap bearbeiten und verlustfrei zurückschreiben', pills: ['Drag & Drop', 'Eigene Icons', 'Kein Datenverlust'], custom: 'mindmap' },
      { id: '04-ai-whiteboard', theme: 'violet', eyebrow: 'KI-ASSISTENT · FREIHAND-WHITEBOARD', title: 'Lokale KI-Suche & Zeichenfläche', subtitle: 'Mit lokalem Ollama oder eigener API für [[Backlink]]-Q&A & Skizzen', pills: ['Volle Privatsphäre', 'tldraw & Excalidraw', 'Zusammenfassen'], custom: 'ai' },
      { id: '05-sync-export', theme: 'sky', eyebrow: 'VERSCHLÜSSELTER SYNC · 9-FORMAT-EXPORT', title: 'Cloud-Sync & Export als PDF/Word', subtitle: 'iCloud, WebDAV, OneDrive, Dropbox, Cloudflare R2 & Git', pills: ['Ende-zu-Ende AES', 'Vektor-PDF mit Inhaltsverz.', 'Word .docx & HTML'], custom: 'sync' },
      { id: '06-search-outline', theme: 'sand', eyebrow: 'BLITZSCHNELLE VOLLTEXTSUCHE', title: 'Backlinks, Gliederung & Aufgaben', subtitle: 'Tausende Notizen mühelos mit Regex-Suche & Wiki-Links verwalten', pills: ['[[Wiki]]-Backlinks', 'Regex Suchen', 'Checklisten'], rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' } },
      { id: '07-dark-themes', theme: 'dark', eyebrow: '5 DUNKLE THEMES · FOKUS-MODUS', title: 'Ruhiges, ablenkungsfreies Schreiben', subtitle: 'Fokus-Modus, Schreibmaschinen-Scroll und über 20 Farbpaletten', pills: ['5 Dark Themes', 'Fokus-Modus', 'Kein Tracking'], rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' } },
    ],
  },
  'es-ES': {
    cards: [
      { id: '01-hero', theme: 'warm', eyebrow: '100% GRATIS · CÓDIGO ABIERTO · SIN ANUNCIOS', title: 'Notas Markdown Locales', subtitle: 'Archivos .md siempre tuyos — sin cuenta y sin suscripciones', pills: ['Sin Suscripciones', 'Offline Primero', 'Rápido y Ligero'], rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' } },
      { id: '02-wysiwyg', theme: 'indigo', eyebrow: 'WYSIWYG EN VIVO · TIPOGRAFÍA REAL', title: 'Fórmulas KaTeX y Diagramas Mermaid', subtitle: 'Oculta los símbolos al escribir y edita tablas visualmente', pills: ['LaTeX en Línea/Bloque', 'Diagramas y Gantt', 'Vista Dividida'], rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' } },
      { id: '03-mindmap', theme: 'teal', eyebrow: 'VISUALIZACIÓN EN UN CLIC', title: 'Mapa Mental Bidireccional', subtitle: 'Convierte tus títulos en mapa mental y sincroniza sin pérdidas', pills: ['Arrastrar y Soltar', 'Íconos Propios', 'Conserva Código'], custom: 'mindmap' },
      { id: '04-ai-whiteboard', theme: 'violet', eyebrow: 'ASISTENTE IA · PIZARRA LIBRE', title: 'Bóveda IA Local y Pizarra Interactiva', subtitle: 'Conecta Ollama local o tu API para consultar [[enlaces]] y dibujar', pills: ['Privacidad Total', 'tldraw y Excalidraw', 'Resumir y Pulir'], custom: 'ai' },
      { id: '05-sync-export', theme: 'sky', eyebrow: 'SYNC CIFRADA · EXPORTACIÓN 9 FORMATOS', title: 'Nube Cifrada y Exportar PDF/Word', subtitle: 'iCloud, WebDAV, OneDrive, Dropbox, Cloudflare R2 y Git', pills: ['Cifrado AES-GCM', 'PDF Vectorial + Índice', 'Word .docx y HTML'], custom: 'sync' },
      { id: '06-search-outline', theme: 'sand', eyebrow: 'BÚSQUEDA INSTANTÁNEA EN TU BÓVEDA', title: 'Backlinks, Esquema y Tareas', subtitle: 'Encuentra al instante entre miles de notas con Regex y [[enlaces]]', pills: ['[[Wiki]] Backlinks', 'Buscar con Regex', 'Listas de Tareas'], rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' } },
      { id: '07-dark-themes', theme: 'dark', eyebrow: '5 TEMAS OSCUROS · MODO ENFOQUE', title: 'Escritura Serena sin Distracciones', subtitle: 'Modo enfoque, máquina de escribir y más de 20 paletas de color', pills: ['5 Temas Oscuros', 'Máquina de Escribir', 'Cero Rastreo'], rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' } },
    ],
  },
  'fr-FR': {
    cards: [
      { id: '01-hero', theme: 'warm', eyebrow: '100% GRATUIT · OPEN SOURCE · SANS PUB', title: 'Notes Markdown Locales', subtitle: 'Vos fichiers .md restent sur votre appareil — sans compte ni abonnement', pills: ['Sans Abonnement', 'Hors-ligne', 'Rapide et Natif'], rawKey: { iphone: '02-editor.png', ipad: '01-editor.png', macos: '01-live.png' } },
      { id: '02-wysiwyg', theme: 'indigo', eyebrow: 'WYSIWYG EN DIRECT · TYPOGRAPHIE SOIGNÉE', title: 'Maths KaTeX & Diagrammes Mermaid', subtitle: 'Les balises s’effacent en écrivant, éditeur de tableaux visuel inclus', pills: ['LaTeX Complet', 'Organigrammes & Gantt', 'Vue Scindée'], rawKey: { iphone: '03-preview.png', ipad: '02-split.png', macos: '02-split.png' } },
      { id: '03-mindmap', theme: 'teal', eyebrow: 'PENSÉE VISUELLE EN UN CLIC', title: 'Carte Mentale Bidirectionnelle', subtitle: 'Modifiez vos titres en carte mentale avec synchro sans perte', pills: ['Glisser-Déposer', 'Icônes Perso', 'Code Préservé'], custom: 'mindmap' },
      { id: '04-ai-whiteboard', theme: 'violet', eyebrow: 'ASSISTANT IA · TABLEAU BLANC', title: 'IA Locale & Croquis sur Tableau Blanc', subtitle: 'Connectez Ollama ou votre clé API pour vos notes [[liées]] et schémas', pills: ['100% Privé', 'tldraw & Excalidraw', 'Résumer & Réécrire'], custom: 'ai' },
      { id: '05-sync-export', theme: 'sky', eyebrow: 'SYNCHRO CHIFFRÉE · EXPORT 9 FORMATS', title: 'Cloud Chiffré & Export PDF/Word', subtitle: 'iCloud, WebDAV, OneDrive, Dropbox, Cloudflare R2 & Git', pills: ['Chiffrement AES', 'PDF Vectoriel + Sommaire', 'Word .docx & HTML'], custom: 'sync' },
      { id: '06-search-outline', theme: 'sand', eyebrow: 'RECHERCHE INSTANTANÉE', title: 'Liens Rétro, Plan & Tâches', subtitle: 'Parcourez des milliers de notes avec Regex et liens [[wiki]]', pills: ['Liens [[Wiki]]', 'Recherche Regex', 'Listes de Tâches'], rawKey: { iphone: '04-search.png', ipad: '03-outline-tasks.png', macos: '03-find.png' } },
      { id: '07-dark-themes', theme: 'dark', eyebrow: '5 THÈMES SOMBRES · MODE FOCUS', title: 'Écrire au Calme, Sans Distraction', subtitle: 'Mode focus, machine à écrire et plus de 20 palettes raffinées', pills: ['5 Thèmes Sombres', 'Machine à Écrire', 'Zéro Suivi'], rawKey: { iphone: '05-dark.png', ipad: '04-dark.png', macos: '04-dark.png' } },
    ],
  },
};

function resolveCopy(locale) {
  if (COPY[locale]) return { ...COPY[locale], ui: COPY[locale].ui || COPY['en-US'].ui };
  if (locale === 'en-GB' || locale === 'en-AU') return COPY['en-US'];
  if (locale === 'es-MX') return { ...COPY['es-ES'], ui: COPY['en-US'].ui };
  return COPY['en-US'];
}

function resolveRawImagePath(device, locale, fileName) {
  const candidates = [
    path.join(RAW_ROOT, device, locale, fileName),
    locale === 'zh-Hant' ? path.join(RAW_ROOT, device, 'zh-Hans', fileName) : null,
    locale === 'es-MX' ? path.join(RAW_ROOT, device, 'es-ES', fileName) : null,
    path.join(RAW_ROOT, device, 'en-US', fileName),
    path.join(RAW_ROOT, device, 'zh-Hans', fileName),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const THEMES = {
  warm: {
    bg: 'radial-gradient(circle at 18% 12%, #fff3e6 0%, #f7efe5 48%, #ede2d4 100%)',
    eyebrowBg: 'rgba(194, 89, 26, 0.12)',
    eyebrowColor: '#a8440e',
    titleColor: '#1b1917',
    subColor: '#575049',
    pillBg: 'rgba(255,255,255,0.85)',
    pillBorder: 'rgba(194, 89, 26, 0.22)',
    pillColor: '#6d3111',
    accent: '#c2591a',
  },
  indigo: {
    bg: 'radial-gradient(circle at 82% 10%, #e7ecff 0%, #eef2fb 46%, #dde5f7 100%)',
    eyebrowBg: 'rgba(59, 89, 214, 0.12)',
    eyebrowColor: '#2d46b9',
    titleColor: '#111827',
    subColor: '#475569',
    pillBg: 'rgba(255,255,255,0.86)',
    pillBorder: 'rgba(59, 89, 214, 0.22)',
    pillColor: '#25399c',
    accent: '#3b59d6',
  },
  teal: {
    bg: 'radial-gradient(circle at 20% 14%, #def7f1 0%, #e9f6f3 48%, #d4ece6 100%)',
    eyebrowBg: 'rgba(13, 148, 136, 0.14)',
    eyebrowColor: '#0f766e',
    titleColor: '#0f172a',
    subColor: '#3f5a57',
    pillBg: 'rgba(255,255,255,0.88)',
    pillBorder: 'rgba(13, 148, 136, 0.24)',
    pillColor: '#115e59',
    accent: '#0d9488',
  },
  violet: {
    bg: 'radial-gradient(circle at 80% 15%, #efe7ff 0%, #f3effc 48%, #e4dbf8 100%)',
    eyebrowBg: 'rgba(124, 58, 237, 0.12)',
    eyebrowColor: '#6d28d9',
    titleColor: '#181426',
    subColor: '#4f4668',
    pillBg: 'rgba(255,255,255,0.88)',
    pillBorder: 'rgba(124, 58, 237, 0.22)',
    pillColor: '#5b21b6',
    accent: '#7c3aed',
  },
  sky: {
    bg: 'radial-gradient(circle at 20% 10%, #dff2ff 0%, #ebf6fd 48%, #d4eaf9 100%)',
    eyebrowBg: 'rgba(2, 132, 199, 0.13)',
    eyebrowColor: '#0369a1',
    titleColor: '#0f172a',
    subColor: '#3f586b',
    pillBg: 'rgba(255,255,255,0.88)',
    pillBorder: 'rgba(2, 132, 199, 0.22)',
    pillColor: '#075985',
    accent: '#0284c7',
  },
  sand: {
    bg: 'radial-gradient(circle at 80% 12%, #f8f1dc 0%, #f5f2ea 48%, #e8e2d2 100%)',
    eyebrowBg: 'rgba(161, 98, 7, 0.13)',
    eyebrowColor: '#854d0e',
    titleColor: '#1c1917',
    subColor: '#57534e',
    pillBg: 'rgba(255,255,255,0.88)',
    pillBorder: 'rgba(161, 98, 7, 0.22)',
    pillColor: '#713f12',
    accent: '#a16207',
  },
  dark: {
    bg: 'radial-gradient(circle at 25% 12%, #232735 0%, #161822 52%, #0e1017 100%)',
    eyebrowBg: 'rgba(251, 146, 60, 0.18)',
    eyebrowColor: '#fdba74',
    titleColor: '#f8fafc',
    subColor: '#cbd5e1',
    pillBg: 'rgba(255,255,255,0.08)',
    pillBorder: 'rgba(255,255,255,0.18)',
    pillColor: '#f1f5f9',
    accent: '#fb923c',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderCustomInnerHtml(kind, card, ui, deviceKind) {
  const isPhone = deviceKind === 'iphone';
  const topLeft = isPhone
    ? `<div class="ios-clock">9:41</div>`
    : `<div class="mock-dots"><span></span><span></span><span></span></div>`;
  const seg = ui.seg || ['Live', 'Source', 'Split', 'Mindmap'];
  if (card.custom === 'mindmap') {
    const branches = ui.mindmapBranches;
    const colors = ['#0d9488', '#7c3aed', '#c2591a'];
    return `
      <div class="mock-app mock-mindmap ${isPhone ? 'mock-phone' : 'mock-wide'}">
        <div class="mock-topbar">
          ${topLeft}
          <div class="mock-seg"><span>${esc(seg[0])}</span><span>${esc(seg[1])}</span><span>${esc(seg[2])}</span><span class="active">${esc(seg[3])}</span></div>
          <div class="mock-tag">SoloMD v5.7</div>
        </div>
        <div class="mm-stage">
          <div class="mm-root">${esc(ui.mindmapRoot)}</div>
          <div class="mm-cols">
            ${branches
              .map(
                ([bTitle, items], idx) => `
              <div class="mm-branch" style="--bc:${colors[idx]}">
                <div class="mm-branch-head">${esc(bTitle)}</div>
                <div class="mm-leaves">
                  ${items.map((it) => `<div class="mm-leaf">${esc(it)}</div>`).join('')}
                </div>
              </div>`,
              )
              .join('')}
          </div>
          <div class="mm-sync-bar">
            <span class="mm-dot"></span>
            <span>Markdown ↔ Mindmap · 100% Lossless Sync</span>
          </div>
        </div>
      </div>`;
  }
  if (card.custom === 'ai') {
    return `
      <div class="mock-app mock-ai ${isPhone ? 'mock-phone' : 'mock-wide'}">
        <div class="mock-topbar">
          ${topLeft}
          <div class="mock-title">${esc(ui.aiTitle)}</div>
          <div class="mock-tag">Ollama / API</div>
        </div>
        <div class="ai-grid">
          <div class="ai-chat-card">
            <div class="ai-bubble user">${esc(ui.aiQ)}</div>
            <div class="ai-bubble assistant">${esc(ui.aiA).replace(/\n/g, '<br>')}</div>
            <div class="ai-cite">${esc(ui.aiCite)}</div>
          </div>
          <div class="wb-card">
            <div class="wb-head">${esc(ui.wbTitle)}</div>
            <svg viewBox="0 0 560 250" class="wb-svg">
              <rect x="24" y="88" width="138" height="68" rx="16" fill="#fff7ed" stroke="#c2591a" stroke-width="3"/>
              <text x="93" y="128" text-anchor="middle" font-size="20" font-weight="700" fill="#7c2d12">.md Vault</text>
              <path d="M164 122 C205 122, 205 64, 245 64" fill="none" stroke="#7c3aed" stroke-width="3.5" stroke-dasharray="6 5"/>
              <path d="M164 122 C205 122, 205 180, 245 180" fill="none" stroke="#0d9488" stroke-width="3.5"/>
              <rect x="248" y="30" width="142" height="68" rx="16" fill="#f5f3ff" stroke="#7c3aed" stroke-width="3"/>
              <text x="319" y="70" text-anchor="middle" font-size="20" font-weight="700" fill="#4c1d95">AI RAG</text>
              <rect x="248" y="146" width="142" height="68" rx="16" fill="#f0fdfa" stroke="#0d9488" stroke-width="3"/>
              <text x="319" y="186" text-anchor="middle" font-size="20" font-weight="700" fill="#134e4a">Mindmap</text>
              <path d="M392 64 C422 64, 422 122, 444 122" fill="none" stroke="#3b59d6" stroke-width="3.5"/>
              <path d="M392 180 C422 180, 422 122, 444 122" fill="none" stroke="#3b59d6" stroke-width="3.5"/>
              <rect x="446" y="88" width="96" height="68" rx="16" fill="#eff6ff" stroke="#2563eb" stroke-width="3"/>
              <text x="494" y="128" text-anchor="middle" font-size="19" font-weight="700" fill="#1e3a8a">Export</text>
            </svg>
          </div>
        </div>
      </div>`;
  }
  return `
    <div class="mock-app mock-sync ${isPhone ? 'mock-phone' : 'mock-wide'}">
      <div class="mock-topbar">
        ${topLeft}
        <div class="mock-title">${esc(ui.syncTitle)}</div>
        <div class="mock-tag">AES-256-GCM</div>
      </div>
      <div class="sync-grid">
        <div class="sync-panel">
          <div class="panel-h">${esc(ui.syncTitle)}</div>
          <div class="provider-grid">
            ${ui.syncProviders.map((p) => `<div class="prov-chip"><span class="ok-dot"></span>${esc(p)}</div>`).join('')}
          </div>
          <div class="sync-highlights">
            ${(ui.syncHighlights || []).map((h) => `<div class="sync-hl"><span class="hl-check">✓</span><span>${esc(h)}</span></div>`).join('')}
          </div>
          <div class="sync-foot">${esc(ui.syncStatus)}</div>
        </div>
        <div class="sync-panel">
          <div class="panel-h">${esc(ui.exportTitle)}</div>
          <div class="export-grid">
            ${ui.exportItems.map((e, i) => `<div class="exp-row"><span class="exp-num">0${i + 1}</span><span>${esc(e)}</span></div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;
}

function buildHtml({ deviceName, locale, card, ui, rawUrl }) {
  const { width, height, kind } = DEVICES[deviceName];
  const t = THEMES[card.theme];
  const isMac = kind === 'macos';
  const isIpad = kind === 'ipad';
  const isPhone = kind === 'iphone';
  const isDark = card.theme === 'dark';

  const titleSize = isMac ? 96 : isIpad ? 92 : 84;
  const subSize = isMac ? 42 : isIpad ? 40 : 38;
  const eyebrowSize = isMac ? 30 : isIpad ? 28 : 26;
  const pillSize = isMac ? 28 : isIpad ? 26 : 24;

  const contentInner = rawUrl
    ? `<img src="${rawUrl}" class="raw-shot" />`
    : renderCustomInnerHtml(kind, card, ui, kind);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "PingFang TC", "Hiragino Sans", "Apple SD Gothic Neo", "Segoe UI", sans-serif;
    background: ${t.bg};
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: ${isMac ? '68px 96px 0' : isIpad ? '110px 96px 0' : '118px 64px 0'};
  }
  .header {
    width: 100%;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: ${isMac ? '20px' : '24px'};
    flex-shrink: 0;
  }
  .eyebrow {
    display: inline-flex;
    align-items: center;
    padding: ${isMac ? '12px 28px' : '12px 26px'};
    border-radius: 999px;
    background: ${t.eyebrowBg};
    color: ${t.eyebrowColor};
    font-size: ${eyebrowSize}px;
    font-weight: 700;
    letter-spacing: 0.03em;
  }
  h1 {
    font-size: ${titleSize}px;
    line-height: 1.12;
    font-weight: 800;
    color: ${t.titleColor};
    letter-spacing: -0.025em;
    max-width: 96%;
  }
  .subtitle {
    font-size: ${subSize}px;
    line-height: 1.32;
    font-weight: 500;
    color: ${t.subColor};
    max-width: 92%;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 16px;
    margin-top: 4px;
  }
  .pill {
    padding: 10px 24px;
    border-radius: 999px;
    background: ${t.pillBg};
    border: 1.5px solid ${t.pillBorder};
    color: ${t.pillColor};
    font-size: ${pillSize}px;
    font-weight: 600;
    backdrop-filter: blur(8px);
  }
  .stage {
    flex: 1;
    width: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    margin-top: ${isMac ? '44px' : isIpad ? '56px' : '56px'};
    overflow: hidden;
  }
  .device-frame {
    position: relative;
    overflow: hidden;
    background: ${isDark ? '#181a22' : '#ffffff'};
    ${
      isPhone
        ? `width: 1060px; height: 2140px; border-radius: 86px 86px 0 0; border: 18px solid ${isDark ? '#3a3f4e' : '#1f2328'}; border-bottom: 0; box-shadow: 0 36px 90px rgba(0,0,0,0.22);`
        : isIpad
          ? `width: 1760px; height: 2040px; border-radius: 62px 62px 0 0; border: 20px solid ${isDark ? '#3a3f4e' : '#1f2328'}; border-bottom: 0; box-shadow: 0 40px 100px rgba(0,0,0,0.22);`
          : `width: 2460px; height: 1250px; border-radius: 32px 32px 0 0; border: 2px solid ${isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)'}; border-bottom: 0; box-shadow: 0 36px 100px rgba(15,23,42,0.22);`
    }
  }
  .raw-shot {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    ${isMac ? 'transform: scale(1.095) translateY(-4.8%); transform-origin: center top;' : ''}
    display: block;
  }
  .ios-clock {
    font-size: 30px;
    font-weight: 800;
    color: #1f2328;
    letter-spacing: -0.02em;
  }
  .sync-highlights {
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin-top: 8px;
  }
  .sync-hl {
    display: flex;
    align-items: center;
    gap: 16px;
    background: #f8fafc;
    border: 1.5px solid #e2e8f0;
    border-radius: 16px;
    padding: 16px 22px;
    font-size: ${isPhone ? '26px' : '27px'};
    font-weight: 600;
    color: #334155;
  }
  .hl-check {
    color: #059669;
    font-weight: 900;
    font-size: 28px;
  }

  /* Custom v5.7 native Retina UI mockups */
  .mock-app {
    width: 100%;
    height: 100%;
    background: #faf9f6;
    color: #1f2328;
    display: flex;
    flex-direction: column;
  }
  .mock-topbar {
    height: ${isMac ? '76px' : '96px'};
    padding: 0 36px;
    background: #f3f0ea;
    border-bottom: 2px solid #e5dfd4;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .mock-dots { display: flex; gap: 14px; }
  .mock-dots span { width: 18px; height: 18px; border-radius: 50%; background: #d6cfc2; }
  .mock-dots span:nth-child(1) { background: #ff5f56; }
  .mock-dots span:nth-child(2) { background: #ffbd2e; }
  .mock-dots span:nth-child(3) { background: #27c93f; }
  .mock-seg {
    display: flex; gap: 8px; background: #e8e2d7; padding: 6px; border-radius: 14px;
    font-size: ${isPhone ? '24px' : '26px'}; font-weight: 600; color: #57534e;
  }
  .mock-seg span { padding: 8px 22px; border-radius: 10px; }
  .mock-seg span.active { background: #ffffff; color: #0f766e; box-shadow: 0 2px 6px rgba(0,0,0,0.08); }
  .mock-title { font-size: ${isPhone ? '28px' : '30px'}; font-weight: 700; color: #1f2328; }
  .mock-tag {
    font-size: ${isPhone ? '22px' : '24px'}; font-weight: 700; color: ${t.accent};
    background: rgba(255,255,255,0.85); padding: 8px 20px; border-radius: 999px; border: 1.5px solid #e5dfd4;
  }

  /* Mindmap Canvas */
  .mm-stage {
    flex: 1;
    padding: ${isPhone ? '56px 40px' : '64px 72px'};
    background-image: radial-gradient(#d7d0c4 1.8px, transparent 1.8px);
    background-size: 32px 32px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
  }
  .mm-root {
    background: linear-gradient(135deg, #0f766e, #0d9488);
    color: #fff;
    font-size: ${isPhone ? '42px' : '48px'};
    font-weight: 800;
    padding: ${isPhone ? '26px 48px' : '28px 64px'};
    border-radius: 26px;
    box-shadow: 0 18px 42px rgba(13,148,136,0.28);
  }
  .mm-cols {
    width: 100%;
    display: grid;
    grid-template-columns: ${isPhone ? '1fr' : 'repeat(3, 1fr)'};
    gap: ${isPhone ? '36px' : '44px'};
  }
  .mm-branch {
    background: #ffffff;
    border-radius: 28px;
    padding: ${isPhone ? '32px' : '36px'};
    border: 3px solid var(--bc);
    box-shadow: 0 16px 36px rgba(15,23,42,0.08);
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .mm-branch-head {
    font-size: ${isPhone ? '34px' : '36px'};
    font-weight: 800;
    color: var(--bc);
    padding-bottom: 12px;
    border-bottom: 2px dashed rgba(0,0,0,0.08);
  }
  .mm-leaves { display: flex; flex-direction: column; gap: 16px; }
  .mm-leaf {
    background: #f8fafc;
    border-left: 6px solid var(--bc);
    padding: 18px 22px;
    border-radius: 14px;
    font-size: ${isPhone ? '29px' : '30px'};
    font-weight: 600;
    color: #1e293b;
  }
  .mm-sync-bar {
    display: inline-flex; align-items: center; gap: 16px;
    background: #ffffff; border: 2px solid #cbd5e1; border-radius: 999px;
    padding: 16px 34px; font-size: ${isPhone ? '26px' : '28px'}; font-weight: 700; color: #0f766e;
    box-shadow: 0 8px 24px rgba(0,0,0,0.06);
  }
  .mm-dot { width: 16px; height: 16px; border-radius: 50%; background: #10b981; }

  /* AI + Whiteboard */
  .ai-grid {
    flex: 1;
    padding: ${isPhone ? '44px 36px' : '52px 64px'};
    display: grid;
    grid-template-columns: ${isPhone ? '1fr' : '1.15fr 1fr'};
    gap: ${isPhone ? '36px' : '48px'};
    align-items: stretch;
  }
  .ai-chat-card, .wb-card {
    background: #ffffff;
    border-radius: 28px;
    padding: ${isPhone ? '36px' : '42px'};
    border: 2px solid #e6e0f0;
    box-shadow: 0 16px 40px rgba(76,29,149,0.07);
    display: flex;
    flex-direction: column;
    gap: 24px;
  }
  .ai-bubble {
    padding: 26px 30px;
    border-radius: 22px;
    font-size: ${isPhone ? '29px' : '31px'};
    line-height: 1.5;
    font-weight: 600;
  }
  .ai-bubble.user {
    background: #f3ecff;
    color: #4c1d95;
    align-self: flex-end;
    border-bottom-right-radius: 6px;
  }
  .ai-bubble.assistant {
    background: #f8fafc;
    color: #1e293b;
    border: 2px solid #e2e8f0;
    border-bottom-left-radius: 6px;
  }
  .ai-cite {
    margin-top: auto;
    font-size: ${isPhone ? '25px' : '26px'};
    font-weight: 700;
    color: #6d28d9;
    background: #f5f3ff;
    padding: 16px 24px;
    border-radius: 16px;
  }
  .wb-head {
    font-size: ${isPhone ? '30px' : '32px'};
    font-weight: 800;
    color: #312e81;
  }
  .wb-svg { width: 100%; height: auto; flex: 1; }

  /* Sync & Export */
  .sync-grid {
    flex: 1;
    padding: ${isPhone ? '44px 36px' : '52px 64px'};
    display: grid;
    grid-template-columns: ${isPhone ? '1fr' : '1fr 1fr'};
    gap: ${isPhone ? '36px' : '48px'};
  }
  .sync-panel {
    background: #ffffff;
    border-radius: 28px;
    padding: ${isPhone ? '36px' : '42px'};
    border: 2px solid #d7e7f5;
    box-shadow: 0 16px 40px rgba(2,132,199,0.08);
    display: flex;
    flex-direction: column;
    gap: 26px;
  }
  .panel-h {
    font-size: ${isPhone ? '34px' : '38px'};
    font-weight: 800;
    color: #075985;
  }
  .provider-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 18px;
  }
  .prov-chip {
    display: inline-flex; align-items: center; gap: 14px;
    background: #f0f9ff; border: 2px solid #bae6fd; color: #0c4a6e;
    padding: 18px 26px; border-radius: 18px;
    font-size: ${isPhone ? '28px' : '30px'}; font-weight: 700;
  }
  .ok-dot { width: 15px; height: 15px; border-radius: 50%; background: #10b981; }
  .sync-foot {
    margin-top: auto;
    background: #ecfeff; color: #0e7490;
    padding: 20px 24px; border-radius: 18px;
    font-size: ${isPhone ? '25px' : '26px'}; font-weight: 700;
  }
  .export-grid { display: flex; flex-direction: column; gap: 16px; }
  .exp-row {
    display: flex; align-items: center; gap: 20px;
    background: #f8fafc; border: 2px solid #e2e8f0; border-radius: 18px;
    padding: 18px 24px; font-size: ${isPhone ? '28px' : '30px'}; font-weight: 700; color: #1e293b;
  }
  .exp-num {
    background: #0284c7; color: #fff; font-size: 22px; font-weight: 800;
    padding: 6px 14px; border-radius: 10px;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="header">
      <div class="eyebrow">${esc(card.eyebrow)}</div>
      <h1>${esc(card.title)}</h1>
      <div class="subtitle">${esc(card.subtitle)}</div>
      <div class="pills">
        ${card.pills.map((p) => `<span class="pill">${esc(p)}</span>`).join('')}
      </div>
    </div>
    <div class="stage">
      <div class="device-frame">
        ${contentInner}
      </div>
    </div>
  </div>
</body>
</html>`;
}

// Minimal WebSocket CDP client using Node 22+ built-in WebSocket
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.seq = 0;
    this.pending = new Map();
    this.events = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method && this.events.has(msg.method)) {
        for (const fn of this.events.get(msg.method)) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method) {
    return new Promise((resolve) => {
      const set = this.events.get(method) || new Set();
      const wrap = (p) => {
        set.delete(wrap);
        resolve(p);
      };
      set.add(wrap);
      this.events.set(method, set);
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function main() {
  const args = process.argv.slice(2);
  const shared = JSON.parse(fs.readFileSync(path.join(ROOT, 'app-store', 'v5', 'shared.json'), 'utf8'));
  let locales = Object.keys(shared);
  const locIdx = args.indexOf('--locales');
  if (locIdx >= 0 && args[locIdx + 1]) {
    locales = args[locIdx + 1].split(',').map((s) => s.trim()).filter(Boolean);
  }
  let devices = Object.keys(DEVICES);
  const devIdx = args.indexOf('--devices');
  if (devIdx >= 0 && args[devIdx + 1]) {
    devices = args[devIdx + 1].split(',').map((s) => s.trim()).filter(Boolean);
  }

  // Serve raw screenshots over localhost HTTP
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url || '/').replace(/^\/+/, ''));
    const full = path.resolve(RAW_ROOT, rel);
    if (!full.startsWith(RAW_ROOT) || !fs.existsSync(full)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'image/png' });
    fs.createReadStream(full).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;

  // Launch one persistent headless Chrome with CDP
  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const userDataDir = fs.mkdtempSync('/tmp/solomd-aso-chrome-');
  const chromeProc = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  // Wait for CDP endpoint
  let pageWsUrl = null;
  for (let i = 0; i < 60; i++) {
    try {
      const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await resp.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        pageWsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!pageWsUrl) {
    chromeProc.kill('SIGKILL');
    server.close();
    throw new Error('Failed to connect to headless Chrome CDP');
  }

  const cdp = new CdpClient(pageWsUrl);
  await cdp.connect();
  await cdp.send('Page.enable');

  let rendered = 0;
  try {
    for (const deviceName of devices) {
      const { width, height, kind } = DEVICES[deviceName];
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });

      for (const locale of locales) {
        const copy = resolveCopy(locale);
        const outDir = path.join(OUT_ROOT, deviceName, locale);
        fs.mkdirSync(outDir, { recursive: true });
        // Clean old screenshots in this locale folder so only the new 7-card set remains
        for (const existing of fs.readdirSync(outDir)) {
          if (existing.endsWith('.png')) fs.unlinkSync(path.join(outDir, existing));
        }

        for (const card of copy.cards) {
          let rawUrl = null;
          if (card.rawKey) {
            const rawFile = card.rawKey[kind];
            const found = resolveRawImagePath(deviceName, locale, rawFile);
            if (found) {
              const rel = path.relative(RAW_ROOT, found).split(path.sep).map(encodeURIComponent).join('/');
              rawUrl = `http://127.0.0.1:${httpPort}/${rel}`;
            }
          }
          const html = buildHtml({ deviceName, locale, card, ui: copy.ui, rawUrl });
          const loadWait = cdp.once('Page.loadEventFired');
          await cdp.send('Page.setDocumentContent', {
            frameId: (await cdp.send('Page.getFrameTree')).frameTree.frame.id,
            html,
          });
          // Wait briefly for <img> decode & web fonts
          await Promise.race([loadWait, new Promise((r) => setTimeout(r, 400))]);
          await cdp.send('Runtime.evaluate', {
            expression: 'Promise.all(Array.from(document.images).map(i => i.decode().catch(() => {})))',
            awaitPromise: true,
          });
          const { data } = await cdp.send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: false,
          });
          const outPath = path.join(outDir, `${card.id}.png`);
          fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
          rendered++;
        }
        process.stdout.write(`  [OK] ${deviceName}/${locale} (${copy.cards.length} cards)\n`);
      }
    }
  } finally {
    cdp.close();
    chromeProc.kill('SIGKILL');
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
  console.log(`DONE: generated ${rendered} studio App Store screenshots.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
