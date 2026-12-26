import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewProps,
} from 'react-native-webview'
import * as Haptics from 'expo-haptics'
import { ChevronLeft, ChevronRight, Image as ImageIcon } from 'lucide-react-native'
import { useAudioStore } from '@/features/audio/store'
import type { SelectionWordRange } from '@/features/ai/types'
import {
  colors,
  radii,
  readingThemes,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import type { BookIndexItem, HighlightStyle, ReadingTheme } from '@/types'
import type { ExtractedPdfPage, WordPosition } from '../pdfSync'
import { useReaderStore, type PdfZoomPreset } from '../store'

type WebViewHandle = {
  injectJavaScript: (script: string) => void
}

const NativeWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebViewHandle> }
>

export interface PdfHighlightRange {
  start: number
  end: number
  color: string
  bookmarkId?: string
}

export interface PdfPageCanvasProps {
  pdfUrl: string
  pdfBase64?: string | null
  pdfHeaders?: Record<string, string>
  wordPositions: WordPosition[]
  pageNumber: number
  totalPages: number
  syncProgress?: { indexed: number; total: number } | null
  highlights: PdfHighlightRange[]
  activePenColor: string | null
  aiSelectionRange?: SelectionWordRange | null
  autoPausedOnImage: boolean
  onWordTap: (wordIndex: number) => void
  onWordLongPressForAi?: (wordIndex: number) => void
  onExtendAiSelection?: (wordIndex: number) => void
  onPageCount: (numPages: number) => void
  onOutlineExtracted?: (items: BookIndexItem[]) => void
  onPagesExtracted: (pages: ExtractedPdfPage[], isPriority: boolean) => void
  onImageOnlyPage: (pageNumber: number, isImageOnly: boolean) => void
  onCreateHighlightRange?: (startIndex: number, endIndex: number) => void
  onNextPage: () => void
  onPrevPage: () => void
  onCanvasTap?: () => void
  onFatalPdfError?: (message: string) => void
}

type BridgeMessage =
  | { type: 'ready' }
  | { type: 'pageCount'; numPages: number }
  | { type: 'outline'; items: BookIndexItem[] }
  | { type: 'pageRendered'; pageNumber: number; isImageOnly: boolean; wordCount: number }
  | { type: 'pagesExtracted'; pages: ExtractedPdfPage[]; isPriority: boolean }
  | { type: 'wordTap'; wordIndex: number }
  | { type: 'wordLongPress'; wordIndex: number }
  | { type: 'wordExtendAi'; wordIndex: number }
  | { type: 'rangeSelect'; start: number; end: number }
  | { type: 'canvasTap' }
  | { type: 'error'; message: string; fatal?: boolean }

function buildPdfBridgeHtml(
  pdfUrl: string,
  pdfBase64: string | null | undefined,
  pdfHeaders: Record<string, string> | undefined,
  initialPage: number,
  initialTheme: ReadingTheme,
  initialZoom: PdfZoomPreset,
  initialHighlight: HighlightStyle
): string {
  const safeUrl = JSON.stringify(pdfUrl)
  const safeBase64 = JSON.stringify(pdfBase64 ?? null)
  const safeHeaders = JSON.stringify(pdfHeaders ?? null)
  const safeTheme = JSON.stringify(initialTheme)
  const safeHighlight = JSON.stringify(initialHighlight)

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=3.0, user-scalable=yes" />
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  html, body {
    width: 100%;
    min-height: 100%;
    overflow: auto;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    background: #F6F0E4;
    transition: background-color 180ms ease;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
  }
  #stage {
    position: relative;
    margin: 8px auto;
    box-shadow: 0 6px 24px rgba(0,0,0,0.18);
  }
  canvas {
    display: block;
    transition: filter 180ms ease;
  }
  #overlay {
    position: absolute;
    inset: 0;
    overflow: hidden;
    user-select: none;
  }
  .word-box {
    position: absolute;
    border: none;
    background: transparent;
    padding: 0;
    margin: 0;
    border-radius: 3px;
    cursor: pointer;
    transition: background-color 70ms ease;
  }
  .word-box.active-blue {
    background: rgba(56, 130, 199, 0.30) !important;
    box-shadow: 0 0 0 1.5px rgba(56, 130, 199, 0.68);
  }
  .word-box.active-underline {
    background: rgba(224, 159, 76, 0.16) !important;
    border-bottom: 2.5px solid #E09F4C;
  }
  .word-box.active-focus {
    background: rgba(224, 159, 76, 0.44) !important;
    box-shadow: 0 0 0 2px rgba(224, 159, 76, 0.88);
  }
  .word-box.ai-selected {
    background: rgba(224, 159, 76, 0.34) !important;
    box-shadow: 0 0 0 1.5px rgba(224, 159, 76, 0.85);
  }
  #status {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #93A1B0;
    font-size: 13px;
    pointer-events: none;
  }
</style>
</head>
<body>
  <div id="status">Carregando folha...</div>
  <div id="stage">
    <canvas id="pdf-canvas"></canvas>
    <div id="overlay"></div>
  </div>
<script>
(function() {
  const PDF_URL = ${safeUrl};
  const PDF_BASE64 = ${safeBase64};
  const PDF_HEADERS = ${safeHeaders};
  let pdfDoc = null;
  let currentPage = ${initialPage};
  let currentTheme = ${safeTheme};
  let currentZoom = ${initialZoom};
  let currentHighlight = ${safeHighlight};
  let activeWordIndex = -1;
  let highlights = [];
  let activePenColor = null;
  let penStartWord = null;
  let aiSelectionRange = null;
  let suppressNextClick = false;
  let renderTask = null;
  let renderSeq = 0;

  // O(1) word highlight lookup & cached positions per page
  let wordElementsMap = new Map();
  let activeElements = [];
  let overlayPageNumber = -1;
  let pendingPositions = null;
  let extractedPages = new Set();
  let lastUserTouchMs = 0;

  const canvas = document.getElementById('pdf-canvas');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const stage = document.getElementById('stage');
  const statusEl = document.getElementById('status');

  window.addEventListener('touchmove', function() {
    lastUserTouchMs = Date.now();
  }, { passive: true });

  function post(payload) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function getActiveClass() {
    if (currentHighlight === 'underline') return 'active-underline';
    if (currentHighlight === 'focus') return 'active-focus';
    return 'active-blue';
  }

  function findSavedHighlightColor(wIdx) {
    for (let h = 0; h < highlights.length; h++) {
      if (wIdx >= highlights[h].start && wIdx <= highlights[h].end) {
        return highlights[h].color + (currentTheme === 'night' ? '55' : '44');
      }
    }
    return '';
  }

  function applyThemeVisuals() {
    const bg = currentTheme === 'night' ? '#141519' : currentTheme === 'light' ? '#FFFFFF' : '#F6F0E4';
    document.documentElement.style.background = bg;
    document.body.style.background = bg;
    canvas.style.filter =
      currentTheme === 'night'
        ? 'invert(0.92) hue-rotate(180deg) brightness(0.92) contrast(0.95)'
        : currentTheme === 'sepia'
        ? 'sepia(0.2) contrast(1.02)'
        : 'none';
  }

  function reapplyAllSavedHighlights() {
    const boxes = overlay.children;
    for (let i = 0; i < boxes.length; i++) {
      const el = boxes[i];
      const wIdx = Number(el.dataset.wordIndex);
      if (wIdx === activeWordIndex) continue;
      el.classList.remove('active-blue', 'active-underline', 'active-focus');
      el.style.backgroundColor = findSavedHighlightColor(wIdx);
    }
    applyAiSelectionRange();
    updateActiveWord(activeWordIndex, false);
  }

  function applyAiSelectionRange() {
    const boxes = overlay.children;
    for (let i = 0; i < boxes.length; i++) {
      const el = boxes[i];
      const wIdx = Number(el.dataset.wordIndex);
      const isSelected = Boolean(
        aiSelectionRange &&
        wIdx >= aiSelectionRange.start &&
        wIdx <= aiSelectionRange.end
      );
      if (isSelected) {
        el.classList.add('ai-selected');
      } else {
        el.classList.remove('ai-selected');
      }
    }
  }

  function scrollElementIntoViewIfNeeded(el) {
    if (!el) return;
    if (Date.now() - lastUserTouchMs < 1800) return;
    const rect = el.getBoundingClientRect();
    const viewH = window.innerHeight || document.documentElement.clientHeight || 600;
    const margin = Math.min(80, Math.round(viewH * 0.14));
    if (rect.top < margin || rect.bottom > viewH - margin) {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      } catch (e) {
        el.scrollIntoView();
      }
    }
  }

  function updateActiveWord(nextIdx, allowScroll) {
    // Clear only previously highlighted elements (O(1))
    for (let i = 0; i < activeElements.length; i++) {
      const prevEl = activeElements[i];
      prevEl.classList.remove('active-blue', 'active-underline', 'active-focus');
      const prevIdx = Number(prevEl.dataset.wordIndex);
      prevEl.style.backgroundColor = findSavedHighlightColor(prevIdx);
    }
    activeElements = [];
    activeWordIndex = nextIdx;

    if (nextIdx < 0 || overlayPageNumber !== currentPage) return;
    const els = wordElementsMap.get(nextIdx);
    if (!els || els.length === 0) return;

    const cls = getActiveClass();
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      el.style.backgroundColor = '';
      el.classList.add(cls);
      activeElements.push(el);
    }

    if (allowScroll) {
      scrollElementIntoViewIfNeeded(els[0]);
    }
  }

  function renderOverlay(pageNum, positions) {
    if (pageNum !== currentPage) return;
    overlayPageNumber = pageNum;
    overlay.innerHTML = '';
    wordElementsMap = new Map();
    activeElements = [];

    if (!Array.isArray(positions) || positions.length === 0) return;

    const frag = document.createDocumentFragment();
    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      const wIdx = pos.wordIndex;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'word-box';
      btn.dataset.wordIndex = String(wIdx);
      btn.style.left = pos.leftPercent + '%';
      btn.style.top = pos.topPercent + '%';
      btn.style.width = pos.widthPercent + '%';
      btn.style.height = pos.heightPercent + '%';

      const savedBg = findSavedHighlightColor(wIdx);
      if (savedBg) {
        btn.style.backgroundColor = savedBg;
      }

      let lpTimer = null;
      let lpStartX = 0;
      let lpStartY = 0;

      function clearLpTimer() {
        if (lpTimer !== null) {
          clearTimeout(lpTimer);
          lpTimer = null;
        }
      }

      btn.addEventListener('touchstart', function(ev) {
        if (activePenColor) return;
        const touch = ev.touches && ev.touches[0];
        if (!touch) return;
        lpStartX = touch.clientX;
        lpStartY = touch.clientY;
        clearLpTimer();
        lpTimer = setTimeout(function() {
          lpTimer = null;
          suppressNextClick = true;
          post({ type: 'wordLongPress', wordIndex: wIdx });
        }, 420);
      }, { passive: true });

      btn.addEventListener('touchmove', function(ev) {
        if (lpTimer === null) return;
        const touch = ev.touches && ev.touches[0];
        if (!touch) {
          clearLpTimer();
          return;
        }
        if (Math.abs(touch.clientX - lpStartX) > 10 || Math.abs(touch.clientY - lpStartY) > 10) {
          clearLpTimer();
        }
      }, { passive: true });

      btn.addEventListener('touchend', clearLpTimer, { passive: true });
      btn.addEventListener('touchcancel', clearLpTimer, { passive: true });

      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        if (suppressNextClick) {
          suppressNextClick = false;
          return;
        }
        if (activePenColor) {
          if (penStartWord === null) {
            penStartWord = wIdx;
            btn.style.backgroundColor = activePenColor + '77';
          } else {
            const start = Math.min(penStartWord, wIdx);
            const end = Math.max(penStartWord, wIdx);
            penStartWord = null;
            post({ type: 'rangeSelect', start, end });
          }
        } else if (aiSelectionRange) {
          post({ type: 'wordExtendAi', wordIndex: wIdx });
        } else {
          post({ type: 'wordTap', wordIndex: wIdx });
        }
      });

      let list = wordElementsMap.get(wIdx);
      if (!list) {
        list = [];
        wordElementsMap.set(wIdx, list);
      }
      list.push(btn);
      frag.appendChild(btn);
    }

    overlay.appendChild(frag);
    applyAiSelectionRange();
    updateActiveWord(activeWordIndex, true);
  }

  async function extractCompactTokensFromPage(page) {
    const baseViewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();
    const compact = [];

    for (const item of textContent.items) {
      if (!item.str || !item.str.trim()) continue;
      const tx = item.transform[4];
      const ty = item.transform[5];
      const fontH = Math.hypot(item.transform[2], item.transform[3]) || item.height || 12;
      const pt = baseViewport.convertToViewportPoint(tx, ty + fontH * 0.92);
      const parts = item.str.split(/\\s+/).filter(Boolean);
      const strLen = Math.max(1, item.str.length);
      let searchFrom = 0;

      for (const text of parts) {
        const offset = item.str.indexOf(text, searchFrom);
        const safeOffset = offset >= 0 ? offset : searchFrom;
        searchFrom = safeOffset + text.length;
        const partLeft = pt[0] + (safeOffset / strLen) * item.width;
        const partWidth = Math.max(4, (text.length / strLen) * item.width);

        compact.push([
          text,
          round2(Math.max(0, Math.min(100, (partLeft / baseViewport.width) * 100))),
          round2(Math.max(0, Math.min(100, (pt[1] / baseViewport.height) * 100))),
          round2(Math.max(0.6, Math.min(100, (partWidth / baseViewport.width) * 100))),
          round2(Math.max(0.8, Math.min(100, ((fontH * 1.15) / baseViewport.height) * 100)))
        ]);
      }
    }
    return compact;
  }

  async function resolveDestPage(doc, dest) {
    if (!dest) return null;
    try {
      let explicitDest = null;
      if (typeof dest === 'string') {
        explicitDest = await doc.getDestination(dest);
      } else if (Array.isArray(dest)) {
        explicitDest = dest;
      }
      if (Array.isArray(explicitDest) && explicitDest.length > 0) {
        const ref = explicitDest[0];
        if (typeof ref === 'number' && Number.isFinite(ref)) {
          return Math.max(1, Math.min(doc.numPages, Math.floor(ref) + 1));
        }
        if (ref && typeof ref === 'object' && 'num' in ref && 'gen' in ref) {
          const idx = await doc.getPageIndex(ref);
          if (typeof idx === 'number' && Number.isFinite(idx)) {
            return Math.max(1, Math.min(doc.numPages, Math.floor(idx) + 1));
          }
        }
      }
    } catch (e) {}
    return null;
  }

  async function parseOutlineNodes(doc, rawNodes, prefix, depth) {
    if (!Array.isArray(rawNodes) || rawNodes.length === 0 || depth > 3) return [];
    const list = [];
    for (let idx = 0; idx < rawNodes.length; idx++) {
      const node = rawNodes[idx];
      if (!node || typeof node !== 'object') continue;
      const rawTitle = typeof node.title === 'string' ? node.title.replace(/\\s+/g, ' ').trim() : '';
      const resolvedPage = await resolveDestPage(doc, node.dest);
      const id = 'pdf-' + prefix + (idx + 1);
      const children = Array.isArray(node.items) && node.items.length > 0
        ? await parseOutlineNodes(doc, node.items, prefix + (idx + 1) + '-', depth + 1)
        : [];
      const pageNumber = resolvedPage || (children[0] && children[0].pageNumber) || 1;
      if (!rawTitle && children.length === 0) continue;
      const entry = {
        id: id,
        title: rawTitle || ('Página ' + pageNumber),
        pageNumber: pageNumber
      };
      if (children.length > 0) {
        entry.items = children;
      }
      list.push(entry);
    }
    return list;
  }

  async function extractOutlineInBackground() {
    if (!pdfDoc || typeof pdfDoc.getOutline !== 'function') return;
    try {
      const rawOutline = await pdfDoc.getOutline();
      if (Array.isArray(rawOutline) && rawOutline.length > 0) {
        const items = await parseOutlineNodes(pdfDoc, rawOutline, '', 0);
        if (items.length > 0) {
          post({ type: 'outline', items: items });
        }
      }
    } catch (e) {}
  }

  async function extractAllPagesInBackground() {
    if (!pdfDoc) return;
    const total = pdfDoc.numPages;
    const BATCH_SIZE = 8;
    let batch = [];

    for (let p = 1; p <= total; p++) {
      if (extractedPages.has(p)) continue;
      try {
        const page = await pdfDoc.getPage(p);
        const tokens = await extractCompactTokensFromPage(page);
        extractedPages.add(p);
        batch.push({ pageNumber: p, tokens });

        if (batch.length >= BATCH_SIZE) {
          post({ type: 'pagesExtracted', pages: batch, isPriority: false });
          batch = [];
          await new Promise(function(r) { setTimeout(r, 12); });
        }
      } catch (e) {
        // Skip unreadable page without halting background extraction
      }
    }

    if (batch.length > 0) {
      post({ type: 'pagesExtracted', pages: batch, isPriority: false });
    }
  }

  async function renderPage(pageNum) {
    if (!pdfDoc) return;
    const clamped = Math.max(1, Math.min(pdfDoc.numPages, pageNum));
    currentPage = clamped;
    const mySeq = ++renderSeq;

    if (renderTask) {
      try { renderTask.cancel(); } catch (e) {}
      renderTask = null;
    }

    // Clear stale overlay immediately so previous page's boxes never sit over the new page
    overlay.innerHTML = '';
    wordElementsMap = new Map();
    activeElements = [];
    overlayPageNumber = -1;

    try {
      statusEl.style.display = 'flex';
      statusEl.textContent = 'Renderizando página ' + clamped + '...';
      const page = await pdfDoc.getPage(clamped);
      if (mySeq !== renderSeq) return;

      const baseViewport = page.getViewport({ scale: 1.0 });
      const availWidth = Math.max(280, window.innerWidth - 16);
      const baseScale = availWidth / baseViewport.width;
      const scale = baseScale * (currentZoom || 1.0);
      const viewport = page.getViewport({ scale });

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const displayW = Math.floor(viewport.width);
      const displayH = Math.floor(viewport.height);

      stage.style.width = displayW + 'px';
      stage.style.height = displayH + 'px';
      canvas.width = Math.floor(displayW * dpr);
      canvas.height = Math.floor(displayH * dpr);
      canvas.style.width = displayW + 'px';
      canvas.style.height = displayH + 'px';

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, displayW, displayH);

      applyThemeVisuals();
      window.scrollTo(0, 0);

      renderTask = page.render({ canvasContext: ctx, viewport });
      await renderTask.promise;
      if (mySeq !== renderSeq) return;
      statusEl.style.display = 'none';

      let wordCount = 0;
      if (!extractedPages.has(clamped)) {
        const tokens = await extractCompactTokensFromPage(page);
        if (mySeq !== renderSeq) return;
        extractedPages.add(clamped);
        wordCount = tokens.length;
        post({
          type: 'pagesExtracted',
          pages: [{ pageNumber: clamped, tokens }],
          isPriority: true
        });
      } else {
        wordCount = pendingPositions && pendingPositions.pageNumber === clamped
          ? pendingPositions.positions.length
          : 3;
      }

      if (pendingPositions && pendingPositions.pageNumber === clamped) {
        renderOverlay(clamped, pendingPositions.positions);
      }

      post({
        type: 'pageRendered',
        pageNumber: clamped,
        isImageOnly: wordCount < 3,
        wordCount: wordCount
      });
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      statusEl.style.display = 'flex';
      statusEl.textContent = 'Não foi possível renderizar esta folha.';
      post({ type: 'error', message: String(err && err.message ? err.message : err) });
    }
  }

  document.body.addEventListener('click', function() {
    post({ type: 'canvasTap' });
  });

  window.__AUDITECA_BRIDGE__ = {
    setPage: function(p) {
      if (p !== currentPage) renderPage(p);
    },
    setPagePositions: function(pageNum, positions) {
      pendingPositions = { pageNumber: pageNum, positions: positions || [] };
      if (pageNum === currentPage) {
        renderOverlay(pageNum, positions || []);
      }
    },
    setActiveWord: function(idx) {
      updateActiveWord(idx, true);
    },
    setTheme: function(t) {
      currentTheme = t;
      applyThemeVisuals();
      reapplyAllSavedHighlights();
    },
    setZoom: function(z) {
      if (z !== currentZoom) {
        currentZoom = z;
        renderPage(currentPage);
      }
    },
    setHighlightStyle: function(h) {
      currentHighlight = h;
      updateActiveWord(activeWordIndex, false);
    },
    setHighlights: function(list) {
      highlights = Array.isArray(list) ? list : [];
      reapplyAllSavedHighlights();
    },
    setPenColor: function(color) {
      activePenColor = color || null;
      penStartWord = null;
    },
    setSelectionRange: function(range) {
      aiSelectionRange = range && typeof range.start === 'number' && typeof range.end === 'number'
        ? { start: Math.min(range.start, range.end), end: Math.max(range.start, range.end) }
        : null;
      applyAiSelectionRange();
    }
  };

  async function init() {
    applyThemeVisuals();
    if (!window.pdfjsLib) {
      statusEl.textContent = 'Motor PDF indisponível offline.';
      post({ type: 'error', message: 'pdfjsLib unavailable', fatal: true });
      return;
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    try {
      let docOptions;
      if (PDF_BASE64) {
        const raw = atob(PDF_BASE64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        docOptions = { data: bytes };
      } else {
        docOptions = { url: PDF_URL, withCredentials: false };
        if (PDF_HEADERS && typeof PDF_HEADERS === 'object') {
          docOptions.httpHeaders = PDF_HEADERS;
        }
      }
      pdfDoc = await window.pdfjsLib.getDocument(docOptions).promise;
      post({ type: 'pageCount', numPages: pdfDoc.numPages });
      post({ type: 'ready' });
      await renderPage(currentPage);
      void extractOutlineInBackground();
      void extractAllPagesInBackground();
    } catch (err) {
      statusEl.textContent = 'Erro ao carregar PDF. Alterne para Texto Corrido.';
      post({ type: 'error', message: String(err && err.message ? err.message : err), fatal: true });
    }
  }

  init();
})();
</script>
</body>
</html>`
}

export const PdfPageCanvas = React.memo(function PdfPageCanvas({
  pdfUrl,
  pdfBase64,
  pdfHeaders,
  wordPositions,
  pageNumber,
  totalPages,
  syncProgress,
  highlights,
  activePenColor,
  aiSelectionRange,
  autoPausedOnImage,
  onWordTap,
  onWordLongPressForAi,
  onExtendAiSelection,
  onPageCount,
  onOutlineExtracted,
  onPagesExtracted,
  onImageOnlyPage,
  onCreateHighlightRange,
  onNextPage,
  onPrevPage,
  onCanvasTap,
  onFatalPdfError,
}: PdfPageCanvasProps) {
  const webViewRef = useRef<WebViewHandle>(null)
  const [bridgeReady, setBridgeReady] = useState(false)
  const [webError, setWebError] = useState<string | null>(null)

  const activeWordIndex = useAudioStore((s) => s.activeWordIndex)
  const theme = useReaderStore((s) => s.theme)
  const pdfZoom = useReaderStore((s) => s.pdfZoom)
  const highlightStyle = useReaderStore((s) => s.highlight)

  const themeTokens = readingThemes[theme]
  const headersKey = useMemo(() => (pdfHeaders ? JSON.stringify(pdfHeaders) : ''), [pdfHeaders])
  const hasBase64 = Boolean(pdfBase64)

  // Build HTML only when pdfUrl, local base64 availability, or auth headers change
  const initialHtml = useMemo(
    () => buildPdfBridgeHtml(pdfUrl, pdfBase64, pdfHeaders, pageNumber, theme, pdfZoom, highlightStyle),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pdfUrl, hasBase64, headersKey]
  )

  // Reset bridge readiness whenever the WebView reloads a new document
  useEffect(() => {
    setBridgeReady(false)
    setWebError(null)
  }, [pdfUrl, hasBase64, headersKey])

  const inject = useCallback(
    (code: string) => {
      if (!bridgeReady) return
      webViewRef.current?.injectJavaScript(`window.__AUDITECA_BRIDGE__ && ${code}; true;`)
    },
    [bridgeReady]
  )

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setPage(${pageNumber})`)
  }, [inject, pageNumber])

  useEffect(() => {
    inject(
      `window.__AUDITECA_BRIDGE__.setPagePositions(${pageNumber}, ${JSON.stringify(wordPositions)})`
    )
  }, [inject, pageNumber, wordPositions])

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setActiveWord(${activeWordIndex})`)
  }, [inject, activeWordIndex])

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setTheme(${JSON.stringify(theme)})`)
  }, [inject, theme])

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setZoom(${pdfZoom})`)
  }, [inject, pdfZoom])

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setHighlightStyle(${JSON.stringify(highlightStyle)})`)
  }, [inject, highlightStyle])

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setHighlights(${JSON.stringify(highlights)})`)
  }, [inject, highlights])

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setPenColor(${JSON.stringify(activePenColor)})`)
  }, [inject, activePenColor])

  useEffect(() => {
    inject(
      `window.__AUDITECA_BRIDGE__.setSelectionRange(${JSON.stringify(aiSelectionRange ?? null)})`
    )
  }, [inject, aiSelectionRange])

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const msg = JSON.parse(event.nativeEvent.data) as BridgeMessage
        switch (msg.type) {
          case 'ready':
            setBridgeReady(true)
            setWebError(null)
            break
          case 'pageCount':
            onPageCount(msg.numPages)
            break
          case 'outline':
            if (Array.isArray(msg.items) && msg.items.length > 0) {
              onOutlineExtracted?.(msg.items)
            }
            break
          case 'pagesExtracted':
            if (Array.isArray(msg.pages) && msg.pages.length > 0) {
              onPagesExtracted(msg.pages, Boolean(msg.isPriority))
            }
            break
          case 'pageRendered':
            onImageOnlyPage(msg.pageNumber, msg.isImageOnly)
            break
          case 'wordTap':
            void Haptics.selectionAsync().catch(() => {})
            onWordTap(msg.wordIndex)
            break
          case 'wordLongPress':
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
            onWordLongPressForAi?.(msg.wordIndex)
            break
          case 'wordExtendAi':
            void Haptics.selectionAsync().catch(() => {})
            onExtendAiSelection?.(msg.wordIndex)
            break
          case 'rangeSelect':
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
            onCreateHighlightRange?.(msg.start, msg.end)
            break
          case 'canvasTap':
            onCanvasTap?.()
            break
          case 'error':
            setWebError(msg.message)
            if (msg.fatal) {
              onFatalPdfError?.(msg.message)
            }
            break
        }
      } catch {
        // Ignore malformed bridge messages
      }
    },
    [
      onCanvasTap,
      onCreateHighlightRange,
      onExtendAiSelection,
      onFatalPdfError,
      onImageOnlyPage,
      onOutlineExtracted,
      onPageCount,
      onPagesExtracted,
      onWordLongPressForAi,
      onWordTap,
    ]
  )

  const isIndexing = Boolean(
    syncProgress && syncProgress.total > 0 && syncProgress.indexed < syncProgress.total
  )

  return (
    <View style={[styles.container, { backgroundColor: themeTokens.background }]}>
      {autoPausedOnImage ? (
        <View style={styles.imageBanner}>
          <ImageIcon size={16} color={colors.accent} />
          <Text style={styles.imageBannerText}>
            Página ilustrada · Áudio pausado para visualização
          </Text>
          {pageNumber < totalPages ? (
            <Pressable
              onPress={onNextPage}
              accessibilityRole="button"
              accessibilityLabel="Avançar para a próxima página"
              style={styles.imageBannerBtn}
            >
              <Text style={styles.imageBannerBtnText}>Avançar</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.webWrap}>
        <NativeWebView
          ref={webViewRef}
          source={{ html: initialHtml }}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          mixedContentMode="compatibility"
          allowsInlineMediaPlayback
          onMessage={handleMessage}
          style={[styles.webView, { backgroundColor: themeTokens.background }]}
          startInLoadingState
          renderLoading={() => (
            <View style={[styles.loadingOverlay, { backgroundColor: themeTokens.background }]}>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={[styles.loadingText, { color: themeTokens.muted }]}>
                Preparando folha real...
              </Text>
            </View>
          )}
        />

        {webError ? (
          <View style={styles.errorPill}>
            <Text style={styles.errorPillText} numberOfLines={2}>
              Aviso PDF: {webError}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Bottom page turner */}
      <View style={[styles.pageFooter, { borderTopColor: themeTokens.border }]}>
        <Pressable
          onPress={onPrevPage}
          disabled={pageNumber <= 1}
          accessibilityRole="button"
          accessibilityLabel="Página anterior"
          style={({ pressed }) => [
            styles.pageNavBtn,
            pageNumber <= 1 && styles.pageNavDisabled,
            pressed && styles.pressed,
          ]}
        >
          <ChevronLeft size={18} color={themeTokens.muted} />
          <Text style={[styles.pageNavText, { color: themeTokens.muted }]}>Anterior</Text>
        </Pressable>

        <View style={styles.pageCounterWrap}>
          <Text
            style={[
              styles.pageCounter,
              { color: themeTokens.muted },
              typography.tabularNums,
            ]}
          >
            Folha {pageNumber} de {Math.max(1, totalPages)}
          </Text>
          {isIndexing && syncProgress ? (
            <Text
              style={[
                styles.syncHint,
                { color: themeTokens.muted },
                typography.tabularNums,
              ]}
            >
              Sincronizando {syncProgress.indexed}/{syncProgress.total}
            </Text>
          ) : null}
        </View>

        <Pressable
          onPress={onNextPage}
          disabled={pageNumber >= totalPages}
          accessibilityRole="button"
          accessibilityLabel="Próxima página"
          style={({ pressed }) => [
            styles.pageNavBtn,
            pageNumber >= totalPages && styles.pageNavDisabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.pageNavText, { color: themeTokens.muted }]}>Próxima</Text>
          <ChevronRight size={18} color={themeTokens.muted} />
        </Pressable>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  imageBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.elevated,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  imageBannerText: {
    flex: 1,
    color: colors.ink,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  imageBannerBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  imageBannerBtnText: {
    color: colors.accentForeground,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  webWrap: {
    flex: 1,
    position: 'relative',
  },
  webView: {
    flex: 1,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    fontSize: typography.sizes.sm,
  },
  errorPill: {
    position: 'absolute',
    bottom: spacing.md,
    left: spacing.base,
    right: spacing.base,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.danger,
    padding: spacing.sm,
  },
  errorPillText: {
    color: colors.danger,
    fontSize: typography.sizes.xs,
    textAlign: 'center',
  },
  pageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    minHeight: touchTargets.minIOS,
  },
  pageNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.sm,
    gap: 2,
  },
  pageNavDisabled: {
    opacity: 0.3,
  },
  pageNavText: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  pageCounterWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageCounter: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  syncHint: {
    fontSize: 10,
    opacity: 0.75,
    marginTop: 1,
  },
  pressed: {
    opacity: 0.65,
  },
})
