import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Image } from 'expo-image'
import * as Haptics from 'expo-haptics'
import { Pause, Play } from 'lucide-react-native'
import { BookIcon } from '@/shared/components'
import { colors, radii, shadows, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatClock } from '@/shared/utils/format'
import { useAudioStore } from '../store'

function MiniPlayerProgressLine() {
  const time = useAudioStore((s) => s.time)
  const duration = useAudioStore((s) => s.duration)
  const percent = duration > 0 ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0

  return (
    <View style={styles.progressTrack} accessibilityElementsHidden>
      <View style={[styles.progressFill, { width: `${percent}%` }]} />
    </View>
  )
}

function MiniPlayerTimeLabel() {
  const time = useAudioStore((s) => s.time)
  const duration = useAudioStore((s) => s.duration)
  const playing = useAudioStore((s) => s.playing)

  return (
    <Text style={[styles.subtitle, typography.tabularNums]} numberOfLines={1}>
      {playing ? 'Ouvindo agora' : 'Pausado'}
      {duration > 0 ? ` · ${formatClock(time)} / ${formatClock(duration)}` : ''}
    </Text>
  )
}

export function MiniPlayer() {
  const router = useRouter()
  const bookId = useAudioStore((s) => s.bookId)
  const title = useAudioStore((s) => s.title)
  const coverUrl = useAudioStore((s) => s.coverUrl)
  const playing = useAudioStore((s) => s.playing)
  const toggleHandler = useAudioStore((s) => s.toggleHandler)

  if (!bookId || !title) {
    return null
  }

  const handleOpenReader = () => {
    void Haptics.selectionAsync().catch(() => {})
    router.push({ pathname: '/reader/[id]', params: { id: bookId } })
  }

  const handleTogglePlay = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    if (toggleHandler) {
      toggleHandler()
    } else {
      router.push({ pathname: '/reader/[id]', params: { id: bookId } })
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.body}>
        <Pressable
          onPress={handleOpenReader}
          accessibilityRole="button"
          accessibilityLabel={`Abrir leitor de ${title}`}
          style={({ pressed }) => [styles.mainPress, pressed && styles.bodyPressed]}
        >
          <View style={styles.coverWrap}>
            {coverUrl ? (
              <Image
                source={{ uri: coverUrl }}
                style={styles.coverImage}
                contentFit="cover"
                transition={150}
              />
            ) : (
              <BookIcon size={20} />
            )}
          </View>

          <View style={styles.meta}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <MiniPlayerTimeLabel />
          </View>
        </Pressable>

        <Pressable
          onPress={handleTogglePlay}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pausar narração' : 'Retomar narração'}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          style={({ pressed }) => [styles.playButton, pressed && styles.playButtonPressed]}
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
      </View>

      <MiniPlayerProgressLine />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.elevated,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.floating,
  },
  body: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: spacing.md,
    minHeight: 60,
  },
  mainPress: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  bodyPressed: {
    opacity: 0.92,
  },
  coverWrap: {
    width: 38,
    height: 48,
    borderRadius: radii.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  meta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.sm + 1,
  },
  subtitle: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
  },
  playButton: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButtonPressed: {
    backgroundColor: colors.accentPressed,
    transform: [{ scale: 0.95 }],
  },
  playIconOffset: {
    marginLeft: 2,
  },
  progressTrack: {
    height: 3,
    width: '100%',
    backgroundColor: colors.borderStrong,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
})
