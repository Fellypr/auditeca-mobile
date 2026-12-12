import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { Image } from 'expo-image'
import { BookOpen } from 'lucide-react-native'
import { resolveAssetUrl } from '@/shared/api/client'
import { colors, radii, spacing, typography } from '@/shared/theme/tokens'

export type BookCoverSize = 'sm' | 'md' | 'lg' | 'hero'

export interface BookCoverProps {
  name: string
  coverUrl?: string | null
  size?: BookCoverSize
  width?: number
  height?: number
  style?: StyleProp<ViewStyle>
}

const SIZE_DIMENSIONS: Record<
  BookCoverSize,
  { width: number; height: number; initialSize: number; brandSize: number; iconSize: number }
> = {
  sm: { width: 52, height: 76, initialSize: 15, brandSize: 7, iconSize: 16 },
  md: { width: 68, height: 100, initialSize: 18, brandSize: 8, iconSize: 20 },
  lg: { width: 104, height: 154, initialSize: 24, brandSize: 9, iconSize: 24 },
  hero: { width: 116, height: 172, initialSize: 28, brandSize: 9, iconSize: 28 },
}

function getBookInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toLocaleUpperCase('pt-BR')
}

export function BookCover({
  name,
  coverUrl,
  size = 'md',
  width,
  height,
  style,
}: BookCoverProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null)
  const dims = SIZE_DIMENSIONS[size]
  const resolvedWidth = width ?? dims.width
  const resolvedHeight = height ?? dims.height
  const resolvedUri = useMemo(() => {
    const trimmed = typeof coverUrl === 'string' ? coverUrl.trim() : ''
    return trimmed ? resolveAssetUrl(trimmed) : null
  }, [coverUrl])
  const initials = useMemo(() => getBookInitials(name), [name])

  const showImage = Boolean(resolvedUri) && failedUri !== resolvedUri

  return (
    <View
      style={[
        styles.container,
        {
          width: resolvedWidth,
          height: resolvedHeight,
        },
        style,
      ]}
      accessible={false}
    >
      {showImage && resolvedUri ? (
        <Image
          source={{ uri: resolvedUri }}
          style={styles.image}
          contentFit="cover"
          transition={200}
          cachePolicy="memory-disk"
          onError={() => setFailedUri(resolvedUri)}
          accessibilityLabel={`Capa de ${name}`}
        />
      ) : (
        <View style={styles.fallback}>
          <Text
            numberOfLines={1}
            style={[styles.brandLabel, { fontSize: dims.brandSize }]}
          >
            AUDITECA
          </Text>

          <View style={styles.initialsCenter}>
            {initials ? (
              <Text
                numberOfLines={1}
                style={[styles.initialsText, { fontSize: dims.initialSize }]}
              >
                {initials}
              </Text>
            ) : (
              <BookOpen size={dims.iconSize} color={colors.accent} />
            )}
          </View>

          {size === 'lg' || size === 'hero' ? (
            <Text numberOfLines={2} style={styles.fallbackTitle}>
              {name}
            </Text>
          ) : (
            <View style={styles.bottomRule} />
          )}
        </View>
      )}

      {/* Subtle hardcover spine crease & highlight */}
      <View pointerEvents="none" style={styles.spineDark} />
      <View pointerEvents="none" style={styles.spineHighlight} />
      <View pointerEvents="none" style={styles.innerFrame} />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radii.xs,
    overflow: 'hidden',
    backgroundColor: colors.elevated,
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    flex: 1,
    backgroundColor: colors.elevated,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brandLabel: {
    fontWeight: '700',
    letterSpacing: 1.4,
    color: colors.muted,
    textTransform: 'uppercase',
  },
  initialsCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialsText: {
    fontFamily: typography.fontBrand,
    color: colors.accent,
    letterSpacing: 0.6,
  },
  fallbackTitle: {
    fontSize: 10,
    lineHeight: 13,
    color: colors.ink,
    opacity: 0.78,
    textAlign: 'center',
  },
  bottomRule: {
    height: 2,
    width: '72%',
    borderRadius: radii.full,
    backgroundColor: 'rgba(224, 159, 76, 0.3)',
  },
  spineDark: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.34)',
  },
  spineHighlight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 3,
    width: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  innerFrame: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radii.xs,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
})
