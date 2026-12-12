import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { colors, radii } from '@/shared/theme/tokens'

export interface ProgressBarProps {
  /** Value between 0 and 100 */
  progress: number
  height?: number
  color?: string
  trackColor?: string
  style?: StyleProp<ViewStyle>
  accessibilityLabel?: string
}

export function ProgressBar({
  progress,
  height = 6,
  color = colors.accent,
  trackColor = 'rgba(245, 242, 235, 0.12)',
  style,
  accessibilityLabel,
}: ProgressBarProps) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(progress) ? progress : 0))

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped) }}
      style={[
        styles.track,
        {
          height,
          borderRadius: radii.full,
          backgroundColor: trackColor,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.fill,
          {
            width: `${clamped}%`,
            height,
            borderRadius: radii.full,
            backgroundColor: color,
          },
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    minWidth: 0,
  },
})
