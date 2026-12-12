import React, { useCallback, useMemo, useRef, useState } from 'react'
import {
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import {
  ChevronDown,
  ChevronUp,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
} from 'lucide-react-native'
import { colors, radii, shadows, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatClock } from '@/shared/utils/format'
import { useAudioStore } from '../store'

export interface AudioPlayerDockProps {
  onTogglePlay: () => void
  onSeek: (seconds: number) => void
  onSkip: (deltaSeconds: number) => void
  onCycleSpeed: () => void
  onCycleSleepTimer: () => void
  focusMode?: boolean
  collapsed?: boolean
  onToggleCollapse?: () => void
  subtitle?: string | null
}

interface ScrubberProps {
  onSeek: (seconds: number) => void
}

const AudioScrubber = React.memo(function AudioScrubber({ onSeek }: ScrubberProps) {
  const time = useAudioStore((s) => s.time)
  const duration = useAudioStore((s) => s.duration)

  const trackWidthRef = useRef(1)
  const [scrubTime, setScrubTime] = useState<number | null>(null)

  const displayTime = scrubTime !== null ? scrubTime : time
  const safeDuration = Math.max(duration, 1)
  const ratio = Math.min(1, Math.max(0, displayTime / safeDuration))

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    trackWidthRef.current = Math.max(1, e.nativeEvent.layout.width)
  }, [])

  const computeTimeFromEvent = useCallback(
    (e: GestureResponderEvent) => {
      const x = e.nativeEvent.locationX
      const clampedRatio = Math.min(1, Math.max(0, x / trackWidthRef.current))
      return clampedRatio * safeDuration
    },
    [safeDuration]
  )

  const handleGrant = useCallback(
    (e: GestureResponderEvent) => {
      setScrubTime(computeTimeFromEvent(e))
    },
    [computeTimeFromEvent]
  )

  const handleMove = useCallback(
    (e: GestureResponderEvent) => {
      setScrubTime(computeTimeFromEvent(e))
    },
    [computeTimeFromEvent]
  )

  const handleRelease = useCallback(
    (e: GestureResponderEvent) => {
      const target = computeTimeFromEvent(e)
      setScrubTime(null)
      onSeek(target)
    },
    [computeTimeFromEvent, onSeek]
  )

  return (
    <View style={styles.scrubberRow}>
      <Text style={[styles.clockText, styles.clockCurrent, typography.tabularNums]}>
        {formatClock(displayTime)}
      </Text>

      <View
        style={styles.scrubberHitArea}
        onLayout={handleLayout}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={handleGrant}
        onResponderMove={handleMove}
        onResponderRelease={handleRelease}
        onResponderTerminate={() => setScrubTime(null)}
        accessibilityRole="adjustable"
        accessibilityLabel="Linha do tempo do áudio"
        accessibilityValue={{
          min: 0,
          max: Math.round(safeDuration),
          now: Math.round(displayTime),
        }}
      >
        <View style={styles.scrubberTrack}>
          <View style={[styles.scrubberFill, { width: `${ratio * 100}%` }]} />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.scrubberThumb,
            { left: `${ratio * 100}%` },
            scrubTime !== null && styles.scrubberThumbActive,
          ]}
        />
      </View>

      <Text style={[styles.clockText, styles.clockTotal, typography.tabularNums]}>
        {formatClock(duration)}
      </Text>
    </View>
  )
})

function formatSleepBadge(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return 'Timer'
  if (seconds >= 60) {
    return `${Math.ceil(seconds / 60)}m`
  }
  return `${seconds}s`
}

export function AudioPlayerDock({
  onTogglePlay,
  onSeek,
  onSkip,
  onCycleSpeed,
  onCycleSleepTimer,
  focusMode = false,
  collapsed = false,
  onToggleCollapse,
  subtitle,
}: AudioPlayerDockProps) {
  const insets = useSafeAreaInsets()
  const playing = useAudioStore((s) => s.playing)
  const speed = useAudioStore((s) => s.speed)
  const sleepRemaining = useAudioStore((s) => s.sleepTimerRemainingSeconds)

  const bottomPadding = Math.max(insets.bottom, spacing.md)

  const sleepLabel = useMemo(() => formatSleepBadge(sleepRemaining), [sleepRemaining])
  const hasSleepTimer = sleepRemaining !== null && sleepRemaining > 0

  if (focusMode && collapsed) {
    return (
      <View
        pointerEvents="box-none"
        style={[styles.collapsedWrap, { paddingBottom: bottomPadding }]}
      >
        <View style={styles.collapsedPill}>
          <Pressable
            onPress={onTogglePlay}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pausar narração' : 'Reproduzir narração'}
            style={({ pressed }) => [styles.collapsedPlayBtn, pressed && styles.pressedScale]}
          >
            {playing ? (
              <Pause size={18} color={colors.accentForeground} fill={colors.accentForeground} />
            ) : (
              <Play
                size={18}
                color={colors.accentForeground}
                fill={colors.accentForeground}
                style={styles.playIconOffset}
              />
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onToggleCollapse?.()
            }}
            accessibilityRole="button"
            accessibilityLabel="Expandir controles de áudio"
            style={({ pressed }) => [styles.collapsedExpandBtn, pressed && styles.pressedOpacity]}
          >
            <ChevronUp size={18} color={colors.ink} />
            <Text style={styles.collapsedLabel}>Controles</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  return (
    <View
      style={[
        styles.dock,
        focusMode && styles.dockFocus,
        { paddingBottom: bottomPadding },
      ]}
      accessibilityRole="toolbar"
      accessibilityLabel="Controles de reprodução de áudio"
    >
      {focusMode && onToggleCollapse ? (
        <View style={styles.focusHeaderRow}>
          <Text style={styles.focusSubtitle} numberOfLines={1}>
            {subtitle || 'Modo Foco · Áudio sincronizado'}
          </Text>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onToggleCollapse()
            }}
            accessibilityRole="button"
            accessibilityLabel="Recolher controles de áudio"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={({ pressed }) => [styles.collapseBtn, pressed && styles.pressedOpacity]}
          >
            <ChevronDown size={18} color={colors.muted} />
          </Pressable>
        </View>
      ) : null}

      <AudioScrubber onSeek={onSeek} />

      <View style={styles.controlsRow}>
        {/* Left: Speed Pill */}
        <Pressable
          onPress={onCycleSpeed}
          accessibilityRole="button"
          accessibilityLabel={`Velocidade de reprodução ${speed} vezes`}
          style={({ pressed }) => [styles.pillBtn, pressed && styles.pressedOpacity]}
        >
          <Text style={[styles.pillText, typography.tabularNums]}>{speed}x</Text>
        </Pressable>

        {/* Center: -10s, Play/Pause (52dp), +15s */}
        <View style={styles.transportGroup}>
          <Pressable
            onPress={() => onSkip(-10)}
            accessibilityRole="button"
            accessibilityLabel="Voltar 10 segundos"
            style={({ pressed }) => [styles.skipBtn, pressed && styles.pressedOpacity]}
          >
            <RotateCcw size={20} color={colors.ink} />
            <Text style={[styles.skipLabel, typography.tabularNums]}>10</Text>
          </Pressable>

          <Pressable
            onPress={onTogglePlay}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pausar narração' : 'Reproduzir narração'}
            style={({ pressed }) => [styles.playCircle, pressed && styles.pressedScale]}
          >
            {playing ? (
              <Pause size={24} color={colors.accentForeground} fill={colors.accentForeground} />
            ) : (
              <Play
                size={24}
                color={colors.accentForeground}
                fill={colors.accentForeground}
                style={styles.playIconOffset}
              />
            )}
          </Pressable>

          <Pressable
            onPress={() => onSkip(15)}
            accessibilityRole="button"
            accessibilityLabel="Avançar 15 segundos"
            style={({ pressed }) => [styles.skipBtn, pressed && styles.pressedOpacity]}
          >
            <RotateCw size={20} color={colors.ink} />
            <Text style={[styles.skipLabel, typography.tabularNums]}>15</Text>
          </Pressable>
        </View>

        {/* Right: Sleep Timer Pill */}
        <Pressable
          onPress={onCycleSleepTimer}
          accessibilityRole="button"
          accessibilityLabel={
            hasSleepTimer
              ? `Temporizador de sono ativo: ${sleepLabel}`
              : 'Ativar temporizador de sono'
          }
          style={({ pressed }) => [
            styles.pillBtn,
            hasSleepTimer && styles.pillBtnActive,
            pressed && styles.pressedOpacity,
          ]}
        >
          <Moon size={14} color={hasSleepTimer ? colors.accent : colors.muted} />
          <Text
            style={[
              styles.pillText,
              hasSleepTimer && styles.pillTextActive,
              typography.tabularNums,
            ]}
          >
            {sleepLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  dock: {
    backgroundColor: colors.surfaceAlt,
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    gap: spacing.sm,
    ...shadows.floating,
  },
  dockFocus: {
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
  },
  focusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xxs,
  },
  focusSubtitle: {
    flex: 1,
    fontSize: typography.sizes.xs,
    color: colors.muted,
    marginRight: spacing.sm,
  },
  collapseBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.elevated,
  },
  scrubberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  clockText: {
    fontSize: typography.sizes.xs,
    minWidth: 44,
  },
  clockCurrent: {
    color: colors.accent,
    textAlign: 'right',
    fontWeight: '600',
  },
  clockTotal: {
    color: colors.muted,
    textAlign: 'left',
  },
  scrubberHitArea: {
    flex: 1,
    height: 36,
    justifyContent: 'center',
    position: 'relative',
  },
  scrubberTrack: {
    height: 4,
    width: '100%',
    borderRadius: radii.full,
    backgroundColor: colors.borderStrong,
    overflow: 'hidden',
  },
  scrubberFill: {
    height: '100%',
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  scrubberThumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
    marginLeft: -7,
    borderWidth: 2,
    borderColor: colors.ink,
  },
  scrubberThumbActive: {
    transform: [{ scale: 1.25 }],
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xxs,
  },
  transportGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  skipBtn: {
    minWidth: touchTargets.minIOS,
    minHeight: touchTargets.minIOS,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  skipLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
    marginTop: 1,
  },
  playCircle: {
    width: 52,
    height: 52,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.card,
  },
  playIconOffset: {
    marginLeft: 2,
  },
  pillBtn: {
    minWidth: 64,
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  pillBtnActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  pillText: {
    color: colors.ink,
    fontSize: typography.sizes.xs + 1,
    fontWeight: '600',
  },
  pillTextActive: {
    color: colors.accent,
  },
  collapsedWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    zIndex: 30,
  },
  collapsedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.elevated,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.xs,
    paddingLeft: spacing.xs,
    paddingRight: spacing.base,
    gap: spacing.sm,
    ...shadows.floating,
  },
  collapsedPlayBtn: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapsedExpandBtn: {
    minHeight: touchTargets.minIOS,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  collapsedLabel: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '600',
  },
  pressedOpacity: {
    opacity: 0.72,
  },
  pressedScale: {
    transform: [{ scale: 0.94 }],
  },
})
