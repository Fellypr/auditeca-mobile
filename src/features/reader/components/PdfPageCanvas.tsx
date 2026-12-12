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
import {
  colors,
  radii,
  readingThemes,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import type { HighlightStyle, ReadingTheme, WordTiming } from '@/types'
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
  words: WordTiming[]
  pageNumber: number
  totalPages: number
  highlights: PdfHighlightRange[]
  activePenColor: string | null
  autoPausedOnImage: boolean
  onWordTap: (wordIndex: number) => void
  onPageCount: (numPages: number) => void
  onImageOnlyPage: (pageNumber: number, isImageOnly: boolean) => void
  onCreateHighlightRange?: (startIndex: number, endIndex: number) => void
  onNextPage: () => void
  onPrevPage: () => void
  onCanvasTap?: () => void
}

type BridgeMessage =
  | { type: 'ready' }
  | { type: 'pageCount'; numPages: number }
  | { type: 'pageRendered'; pageNumber: number; isImageOnly: boolean; wordCount: number }
  | { type: 'wordTap'; wordIndex: number }
  | { type: 'rangeSelect'; start: number; end: number }
  | { type: 'canvasTap' }
  | { type: 'error'; message: string }

function buildPdfBridgeHtml(
  pdfUrl: string,
  initialPage: number,
  initialTheme: ReadingTheme,
  initialZoom: PdfZoomPreset,
  initialHighlight: HighlightStyle
): string {
  const safeUrl = JSON.stringify(pdfUrl)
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
    height: 100%;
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
    transition: background-color 80ms ease;
  }
  .word-box.active-blue {
    background: rgba(56, 130, 199, 0.28) !important;
    box-shadow: 0 0 0 1.5px rgba(56, 130, 199, 0.65);
  }
  .word-box.active-underline {
    background: rgba(224, 159, 76, 0.16) !important;
    border-bottom: 2.5px solid #E09F4C;
  }
  .word-box.active-focus {
    background: rgba(224, 159, 76, 0.42) !important;
    box-shadow: 0 0 0 2px rgba(224, 159, 76, 0.85);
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
  let pdfDoc = null;
  let currentPage = ${initialPage};
  let currentTheme = ${safeTheme};
  let currentZoom = ${initialZoom};
  let currentHighlight = ${safeHighlight};
  let activeWordIndex = 0;
  let totalWordCount = 0;
  let highlights = [];
  let activePenColor = null;
  let penStartWord = null;
  let renderTask = null;

  const canvas = document.getElementById('pdf-canvas');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const stage = document.getElementById('stage');
  const statusEl = document.getElementById('status');

  function post(payload) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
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

  function applyHighlightClasses() {
    const boxes = overlay.querySelectorAll('.word-box');
    for (let i = 0; i < boxes.length; i++) {
      const el = boxes[i];
      const wIdx = Number(el.dataset.wordIndex);
      el.classList.remove('active-blue', 'active-underline', 'active-focus');
      el.style.backgroundColor = '';

      if (wIdx === activeWordIndex) {
        const cls = currentHighlight === 'underline'
          ? 'active-underline'
          : currentHighlight === 'focus'
          ? 'active-focus'
          : 'active-blue';
        el.classList.add(cls);
      } else {
        for (let h = 0; h < highlights.length; h++) {
          if (wIdx >= highlights[h].start && wIdx <= highlights[h].end) {
            el.style.backgroundColor = highlights[h].color + (currentTheme === 'night' ? '55' : '44');
            break;
          }
        }
      }
    }
  }

  async function renderPage(pageNum) {
    if (!pdfDoc) return;
    const clamped = Math.max(1, Math.min(pdfDoc.numPages, pageNum));
    currentPage = clamped;

    if (renderTask) {
      try { renderTask.cancel(); } catch (e) {}
      renderTask = null;
    }

    try {
      statusEl.style.display = 'flex';
      statusEl.textContent = 'Renderizando página ' + clamped + '...';
      const page = await pdfDoc.getPage(clamped);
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

      renderTask = page.render({ canvasContext: ctx, viewport });
      await renderTask.promise;
      statusEl.style.display = 'none';

      // Extract interactive word overlay boxes
      const textContent = await page.getTextContent();
      overlay.innerHTML = '';
      const rawBoxes = [];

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

          rawBoxes.push({
            text,
            left: Math.max(0, Math.min(100, (partLeft / baseViewport.width) * 100)),
            top: Math.max(0, Math.min(100, (pt[1] / baseViewport.height) * 100)),
            width: Math.max(0.8, Math.min(100, (partWidth / baseViewport.width) * 100)),
            height: Math.max(1.0, Math.min(100, ((fontH * 1.15) / baseViewport.height) * 100))
          });
        }
      }

      const isImageOnly = rawBoxes.length < 3;
      const estimatedPageWords = totalWordCount > 0
        ? Math.max(1, Math.floor(totalWordCount / Math.max(1, pdfDoc.numPages)))
        : rawBoxes.length;
      const pageWordBase = Math.max(0, (clamped - 1) * estimatedPageWords);

      for (let i = 0; i < rawBoxes.length; i++) {
        const b = rawBoxes[i];
        const ratio = rawBoxes.length > 1 ? i / (rawBoxes.length - 1) : 0;
        const wIdx = Math.min(
          Math.max(0, totalWordCount - 1),
          pageWordBase + Math.round(ratio * Math.max(0, estimatedPageWords - 1))
        );
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'word-box';
        btn.dataset.wordIndex = String(wIdx);
        btn.style.left = b.left + '%';
        btn.style.top = b.top + '%';
        btn.style.width = b.width + '%';
        btn.style.height = b.height + '%';
        btn.addEventListener('click', function(ev) {
          ev.stopPropagation();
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
          } else {
            post({ type: 'wordTap', wordIndex: wIdx });
          }
        });
        overlay.appendChild(btn);
      }

      applyHighlightClasses();
      post({ type: 'pageRendered', pageNumber: clamped, isImageOnly, wordCount: rawBoxes.length });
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
    setActiveWord: function(idx) {
      activeWordIndex = idx;
      applyHighlightClasses();
    },
    setTotalWords: function(count) {
      totalWordCount = count || 0;
    },
    setTheme: function(t) {
      currentTheme = t;
      applyThemeVisuals();
      applyHighlightClasses();
    },
    setZoom: function(z) {
      if (z !== currentZoom) {
        currentZoom = z;
        renderPage(currentPage);
      }
    },
    setHighlightStyle: function(h) {
      currentHighlight = h;
      applyHighlightClasses();
    },
    setHighlights: function(list) {
      highlights = Array.isArray(list) ? list : [];
      applyHighlightClasses();
    },
    setPenColor: function(color) {
      activePenColor = color || null;
      penStartWord = null;
    }
  };

  async function init() {
    applyThemeVisuals();
    if (!window.pdfjsLib) {
      statusEl.textContent = 'Motor PDF indisponível offline.';
      post({ type: 'error', message: 'pdfjsLib unavailable' });
      return;
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    try {
      pdfDoc = await window.pdfjsLib.getDocument({ url: PDF_URL, withCredentials: false }).promise;
      post({ type: 'pageCount', numPages: pdfDoc.numPages });
      post({ type: 'ready' });
      await renderPage(currentPage);
    } catch (err) {
      statusEl.textContent = 'Erro ao carregar PDF. Alterne para Texto Corrido.';
      post({ type: 'error', message: String(err && err.message ? err.message : err) });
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
  words,
  pageNumber,
  totalPages,
  highlights,
  activePenColor,
  autoPausedOnImage,
  onWordTap,
  onPageCount,
  onImageOnlyPage,
  onCreateHighlightRange,
  onNextPage,
  onPrevPage,
  onCanvasTap,
}: PdfPageCanvasProps) {
  const webViewRef = useRef<WebViewHandle>(null)
  const [bridgeReady, setBridgeReady] = useState(false)
  const [webError, setWebError] = useState<string | null>(null)

  const activeWordIndex = useAudioStore((s) => s.activeWordIndex)
  const theme = useReaderStore((s) => s.theme)
  const pdfZoom = useReaderStore((s) => s.pdfZoom)
  const highlightStyle = useReaderStore((s) => s.highlight)

  const themeTokens = readingThemes[theme]

  // Build HTML only when pdfUrl changes; all subsequent updates go through injectJavaScript
  const initialHtml = useMemo(
    () => buildPdfBridgeHtml(pdfUrl, pageNumber, theme, pdfZoom, highlightStyle),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pdfUrl]
  )

  const inject = useCallback(
    (code: string) => {
      if (!bridgeReady) return
      webViewRef.current?.injectJavaScript(`window.__AUDITECA_BRIDGE__ && ${code}; true;`)
    },
    [bridgeReady]
  )

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setTotalWords(${words.length})`)
  }, [inject, words.length])

  useEffect(() => {
    inject(`window.__AUDITECA_BRIDGE__.setPage(${pageNumber})`)
  }, [inject, pageNumber])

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
          case 'pageRendered':
            onImageOnlyPage(msg.pageNumber, msg.isImageOnly)
            break
          case 'wordTap':
            void Haptics.selectionAsync().catch(() => {})
            onWordTap(msg.wordIndex)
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
            break
        }
      } catch {
        // Ignore malformed bridge messages
      }
    },
    [onCanvasTap, onCreateHighlightRange, onImageOnlyPage, onPageCount, onWordTap]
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

        <Text
          style={[
            styles.pageCounter,
            { color: themeTokens.muted },
            typography.tabularNums,
          ]}
        >
          Folha {pageNumber} de {Math.max(1, totalPages)}
        </Text>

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
  pageCounter: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.65,
  },
})
