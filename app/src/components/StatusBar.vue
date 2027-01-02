<script setup lang="ts">
/**
 * 底部状态栏 — 字数统计 / 排版面板 / 阅读进度 / 阅读时间
 * 参考 morz 编辑器底部状态栏设计
 */
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { useSettingsStore } from '../stores/settings';
import { useTabsStore } from '../stores/tabs';
import { cjkWordCount } from '../lib/chinese';
import Icon from './Icons.vue';

const settings = useSettingsStore();
const tabs = useTabsStore();
const emit = defineEmits<{ 'toggle-sidebar': []; 'open-settings': [] }>();

const showTypographyPanel = ref(false);

const activeContent = computed(() => tabs.activeTab?.content ?? '');
const stats = computed(() => cjkWordCount(activeContent.value));
const wordLabel = computed(() => {
  const n = stats.value.total;
  return n >= 10000 ? `${(n / 10000).toFixed(1)}万` : n.toLocaleString();
});

// 阅读进度 — 监听编辑区滚动
const scrollProgress = ref(0);
let scrollEl: HTMLElement | null = null;

function findScroller(): HTMLElement | null {
  // CodeMirror scroller
  const cm = document.querySelector('.cm-scroller');
  if (cm) return cm as HTMLElement;
  // fallback: content area
  const content = document.querySelector('.content');
  if (content) return content as HTMLElement;
  return null;
}

function onEditorScroll() {
  const el = scrollEl ?? findScroller();
  if (!el) return;
  const max = el.scrollHeight - el.clientHeight;
  if (max > 0) {
    scrollProgress.value = Math.min(100, Math.round((el.scrollTop / max) * 100));
  }
}

// 阅读时间 — 真实计时（从打开文档开始，关闭清空，重开重计）
const elapsedSeconds = ref(0);
let timerInterval: ReturnType<typeof setInterval> | null = null;

function startTimer() {
  stopTimer();
  elapsedSeconds.value = 0;
  timerInterval = setInterval(() => {
    elapsedSeconds.value++;
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

const readingTime = computed(() => {
  const s = elapsedSeconds.value;
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const sec = s % 60;
  if (m < 60) return sec > 0 ? `${m} 分 ${sec} 秒` : `${m} 分钟`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm > 0 ? `${h} 时 ${mm} 分` : `${h} 时`;
});

// 时间显示格式切换（点击时间文字循环切换）
type TimeFormat = 'full' | 'min-sec' | 'sec-only' | 'min-only' | 'hour-min';
const timeFormat = ref<TimeFormat>('full');
const timeFormats: { value: TimeFormat; label: string }[] = [
  { value: 'full', label: '完整' },
  { value: 'min-sec', label: '分秒' },
  { value: 'sec-only', label: '仅秒' },
  { value: 'min-only', label: '仅分' },
  { value: 'hour-min', label: '时分' },
];
function cycleTimeFormat() {
  const idx = timeFormats.findIndex((f) => f.value === timeFormat.value);
  timeFormat.value = timeFormats[(idx + 1) % timeFormats.length].value;
}

const displayTime = computed(() => {
  const s = elapsedSeconds.value;
  switch (timeFormat.value) {
    case 'sec-only':
      return `${s} 秒`;
    case 'min-only': {
      const m = Math.floor(s / 60);
      return m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 时 ${m % 60} 分`;
    }
    case 'min-sec': {
      const m = Math.floor(s / 60);
      const sec = s % 60;
      return m < 60 ? (sec > 0 ? `${m} 分 ${sec} 秒` : `${m} 分钟`) : `${Math.floor(m / 60)} 时 ${m % 60} 分`;
    }
    case 'hour-min': {
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      return m > 0 ? `${h} 时 ${m} 分` : `${h} 时`;
    }
    default: {
      if (s < 60) return `${s} 秒`;
      const m = Math.floor(s / 60);
      const sec = s % 60;
      if (m < 60) return sec > 0 ? `${m} 分 ${sec} 秒` : `${m} 分钟`;
      const h = Math.floor(m / 60);
      const mm = m % 60;
      return mm > 0 ? `${h} 时 ${mm} 分` : `${h} 时`;
    }
  }
});

const progressLabel = computed(() => `${scrollProgress.value}%`);

// 排版面板选项
const fontSizeOptions = ['小', '中', '大', '特大'];
const lineHeightOptions = ['紧凑', '标准', '舒适', '宽松'];
const paragraphSpacingOptions = ['紧凑', '标准', '舒适', '松散'];
const editorWidthOptions = ['窄', '中', '宽', '全宽'];

const currentFontSize = ref(1);
const currentLineHeight = ref(1);
const currentParaSpacing = ref(0);
const currentEditorWidth = ref(1);
const firstLineIndent = ref(true);
const textJustify = ref(false);

function applyEditorStyles() {
  const root = document.documentElement;
  const fontSizes = ['14px', '16px', '18px', '20px'];
  const lineHeights = ['1.5', '1.7', '1.9', '2.1'];
  const paraSpacings = ['0.3em', '0.6em', '1em', '1.5em'];
  const editorWidths = ['600px', '720px', '860px', '100%'];

  root.style.setProperty('--editor-font-size', fontSizes[currentFontSize.value]);
  root.style.setProperty('--editor-line-height', lineHeights[currentLineHeight.value]);
  root.style.setProperty('--editor-para-spacing', paraSpacings[currentParaSpacing.value]);
  root.style.setProperty('--editor-width', editorWidths[currentEditorWidth.value]);
  root.style.setProperty('--editor-first-indent', firstLineIndent.value ? '2em' : '0');
  root.style.setProperty('--editor-justify', textJustify.value ? '1' : '0');
}

function toggleTypographyPanel() {
  showTypographyPanel.value = !showTypographyPanel.value;
  if (showTypographyPanel.value) applyEditorStyles();
}

onMounted(() => {
  applyEditorStyles();
  scrollEl = findScroller();
  if (scrollEl) {
    scrollEl.addEventListener('scroll', onEditorScroll, { passive: true });
  }
  // 监听 DOM 变化以重新获取 scroller（切换文档时）
  const observer = new MutationObserver(() => {
    const newEl = findScroller();
    if (newEl !== scrollEl) {
      if (scrollEl) scrollEl.removeEventListener('scroll', onEditorScroll);
      scrollEl = newEl;
      if (scrollEl) scrollEl.addEventListener('scroll', onEditorScroll, { passive: true });
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  // 开始计时
  startTimer();
});
onBeforeUnmount(() => {
  stopTimer();
  if (scrollEl) scrollEl.removeEventListener('scroll', onEditorScroll);
  document.documentElement.style.removeProperty('--editor-font-size');
  document.documentElement.style.removeProperty('--editor-line-height');
  document.documentElement.style.removeProperty('--editor-para-spacing');
  document.documentElement.style.removeProperty('--editor-width');
  document.documentElement.style.removeProperty('--editor-first-indent');
  document.documentElement.style.removeProperty('--editor-justify');
});

// 切换文档时重置计时器
watch(() => tabs.activeTab?.id, () => {
  startTimer();
});
</script>

<template>
  <footer class="status-bar" :class="{ 'status-bar--panel-open': showTypographyPanel }">
    <!-- 左侧：功能图标 -->
    <div class="status-bar__left">
      <button class="status-bar__icon-btn" type="button" title="切换侧边栏" @click="emit('toggle-sidebar')">
        <Icon name="sidebar" :size="18" />
      </button>
      <button class="status-bar__icon-btn" type="button" title="切换浅色/深色" @click="settings.toggleTheme()">
        <Icon name="moon" :size="18" />
      </button>
      <button class="status-bar__icon-btn" type="button" title="同步" @click="settings.viewMode = 'liveEdit'">
        <Icon name="sync" :size="18" />
      </button>
      <button class="status-bar__icon-btn" type="button" title="预览" @click="settings.viewMode = 'preview'">
        <Icon name="eye" :size="18" />
      </button>
      <button class="status-bar__icon-btn" type="button" title="设置" @click="emit('open-settings')">
        <Icon name="settings" :size="18" />
      </button>
    </div>

    <!-- 右侧：状态信息 -->
    <div class="status-bar__right">
      <span class="status-bar__info">{{ wordLabel }} 字</span>
      <button class="status-bar__typography-btn" type="button" title="排版面板" @click="toggleTypographyPanel">
        T
      </button>
      <button class="status-bar__info status-bar__time-btn" type="button" title="点击切换时间格式" @click="cycleTimeFormat">
        {{ progressLabel }} · {{ displayTime }}
      </button>
    </div>

    <!-- 排版面板浮层 -->
    <Teleport to="body">
      <div v-if="showTypographyPanel" class="typography-panel">
        <div class="typography-panel__group">
          <span class="typography-panel__label">字号</span>
          <div class="typography-panel__seg">
            <button
              v-for="(opt, i) in fontSizeOptions"
              :key="opt"
              type="button"
              class="typography-panel__seg-btn"
              :class="{ 'is-active': currentFontSize === i }"
              @click="currentFontSize = i; applyEditorStyles()"
            >{{ opt }}</button>
          </div>
        </div>
        <div class="typography-panel__group">
          <span class="typography-panel__label">行高</span>
          <div class="typography-panel__seg">
            <button
              v-for="(opt, i) in lineHeightOptions"
              :key="opt"
              type="button"
              class="typography-panel__seg-btn"
              :class="{ 'is-active': currentLineHeight === i }"
              @click="currentLineHeight = i; applyEditorStyles()"
            >{{ opt }}</button>
          </div>
        </div>
        <div class="typography-panel__group">
          <span class="typography-panel__label">段间距</span>
          <div class="typography-panel__seg">
            <button
              v-for="(opt, i) in paragraphSpacingOptions"
              :key="opt"
              type="button"
              class="typography-panel__seg-btn"
              :class="{ 'is-active': currentParaSpacing === i }"
              @click="currentParaSpacing = i; applyEditorStyles()"
            >{{ opt }}</button>
          </div>
        </div>
        <div class="typography-panel__group">
          <span class="typography-panel__label">编辑宽度</span>
          <div class="typography-panel__seg">
            <button
              v-for="(opt, i) in editorWidthOptions"
              :key="opt"
              type="button"
              class="typography-panel__seg-btn"
              :class="{ 'is-active': currentEditorWidth === i }"
              @click="currentEditorWidth = i; applyEditorStyles()"
            >{{ opt }}</button>
          </div>
        </div>
        <div class="typography-panel__divider" />
        <div class="typography-panel__toggles">
          <label class="typography-panel__toggle">
            <span>首行缩进</span>
            <button
              type="button"
              class="typography-panel__switch"
              :class="{ 'is-on': firstLineIndent }"
              @click="firstLineIndent = !firstLineIndent; applyEditorStyles()"
            >
              <span class="typography-panel__knob" />
            </button>
          </label>
          <label class="typography-panel__toggle">
            <span>两端对齐</span>
            <button
              type="button"
              class="typography-panel__switch"
              :class="{ 'is-on': textJustify }"
              @click="textJustify = !textJustify; applyEditorStyles()"
            >
              <span class="typography-panel__knob" />
            </button>
          </label>
        </div>
        <div class="typography-panel__foot">
          <button class="typography-panel__link" type="button" @click="showTypographyPanel = false">跟随主题</button>
          <button class="typography-panel__gear" type="button" title="高级设置">
            <Icon name="settings" :size="18" />
          </button>
        </div>
      </div>
    </Teleport>
  </footer>
</template>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 32px;
  padding: 0 12px;
  background: var(--bg-elev, var(--bg));
  border-top: 1px solid var(--hairline);
  font-size: 12px;
  color: var(--text-2);
  user-select: none;
  flex-shrink: 0;
}
.status-bar__left,
.status-bar__right {
  display: flex;
  align-items: center;
  gap: 4px;
}
.status-bar__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  border-radius: 6px;
}
.status-bar__icon-btn:hover {
  background: var(--fill-1);
  color: var(--text);
}
.status-bar__info {
  padding: 0 6px;
  color: var(--text-2);
  white-space: nowrap;
}
.status-bar__time-btn {
  border: none;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  border-radius: 4px;
  padding: 0 6px;
}
.status-bar__time-btn:hover {
  background: var(--fill-1);
  color: var(--text);
}
.status-bar__typography-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--text-2);
  font-weight: 700;
  font-size: 15px;
  cursor: pointer;
  border-radius: 6px;
}
.status-bar__typography-btn:hover {
  background: var(--fill-1);
  color: var(--text);
}

/* 排版面板 */
.typography-panel {
  position: fixed;
  bottom: 36px;
  right: 16px;
  z-index: var(--z-popover, 1000);
  background: var(--bg, #fff);
  border: 1px solid var(--hairline);
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);
  padding: 16px;
  min-width: 320px;
  max-width: 360px;
}
.typography-panel__group {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.typography-panel__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
}
.typography-panel__seg {
  display: flex;
  gap: 2px;
  background: var(--fill-1);
  border-radius: 8px;
  padding: 2px;
}
.typography-panel__seg-btn {
  border: none;
  background: transparent;
  color: var(--text-3);
  font-size: 12px;
  padding: 4px 10px;
  cursor: pointer;
  border-radius: 6px;
  transition: all 0.15s;
}
.typography-panel__seg-btn.is-active {
  background: var(--bg, #fff);
  color: var(--text);
  font-weight: 600;
}
.typography-panel__divider {
  height: 1px;
  background: var(--hairline);
  margin: 12px 0;
}
.typography-panel__toggles {
  display: flex;
  gap: 12px;
}
.typography-panel__toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text);
}
.typography-panel__switch {
  width: 40px;
  height: 22px;
  border-radius: 11px;
  border: none;
  background: var(--fill-1);
  cursor: pointer;
  position: relative;
  transition: background 0.2s;
}
.typography-panel__switch.is-on {
  background: var(--accent, #4a9eff);
}
.typography-panel__knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.2s;
}
.typography-panel__switch.is-on .typography-panel__knob {
  transform: translateX(18px);
}
.typography-panel__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
}
.typography-panel__link {
  border: none;
  background: transparent;
  color: var(--accent, #4a9eff);
  font-size: 12px;
  cursor: pointer;
}
.typography-panel__gear {
  border: none;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
}
.typography-panel__gear:hover {
  color: var(--text);
}
</style>
