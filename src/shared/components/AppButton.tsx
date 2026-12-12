import React from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'

export type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type AppButtonSize = 'md' | 'lg' | 'sm'

export interface AppButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  title: string
  variant?: AppButtonVariant
  size?: AppButtonSize
  loading?: boolean
  fullWidth?: boolean
  haptic?: boolean
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
  style?: StyleProp<ViewStyle>
  textStyle?: StyleProp<TextStyle>
}

export function AppButton({
  title,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  haptic = true,
  leftIcon,
  rightIcon,
  onPress,
  style,
  textStyle,
  accessibilityLabel,
  ...rest
}: AppButtonProps) {
  const isDisabled = disabled || loading

  const handlePress: PressableProps['onPress'] = (event) => {
    if (isDisabled) return
    if (haptic) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    }
    onPress?.(event)
  }

  const spinnerColor =
    variant === 'primary' ? colors.accentForeground : variant === 'danger' ? colors.danger : colors.ink

  return (
    <Pressable
      {...rest}
      onPress={handlePress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      style={({ pressed }) => [
        styles.base,
        styles[`size_${size}`],
        styles[`variant_${variant}`],
        fullWidth && styles.fullWidth,
        pressed && !isDisabled && styles[`pressed_${variant}`],
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : (
        <View style={styles.content}>
          {leftIcon ? <View style={styles.iconLeft}>{leftIcon}</View> : null}
          <Text
            numberOfLines={1}
            style={[
              styles.text,
              styles[`text_${variant}`],
              size === 'sm' && styles.textSm,
              textStyle,
            ]}
          >
            {title}
          </Text>
          {rightIcon ? <View style={styles.iconRight}>{rightIcon}</View> : null}
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    minHeight: touchTargets.buttonHeight,
    minWidth: touchTargets.buttonHeight,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  size_sm: {
    minHeight: touchTargets.compactHeight,
    paddingHorizontal: spacing.base,
    borderRadius: radii.sm,
  },
  size_md: {
    minHeight: touchTargets.buttonHeight,
    paddingHorizontal: spacing.lg,
  },
  size_lg: {
    minHeight: 54,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.lg,
  },
  fullWidth: {
    width: '100%',
  },
  variant_primary: {
    backgroundColor: colors.accent,
  },
  variant_secondary: {
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  variant_ghost: {
    backgroundColor: colors.transparent,
    borderWidth: 1,
    borderColor: colors.border,
  },
  variant_danger: {
    backgroundColor: colors.dangerMuted,
    borderWidth: 1,
    borderColor: 'rgba(248, 81, 73, 0.35)',
  },
  pressed_primary: {
    backgroundColor: colors.accentPressed,
    transform: [{ scale: 0.985 }],
  },
  pressed_secondary: {
    opacity: 0.85,
  },
  pressed_ghost: {
    backgroundColor: colors.accentMuted,
  },
  pressed_danger: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.5,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconLeft: {
    marginRight: spacing.sm,
  },
  iconRight: {
    marginLeft: spacing.sm,
  },
  text: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  textSm: {
    fontSize: typography.sizes.sm,
  },
  text_primary: {
    color: colors.accentForeground,
    fontWeight: '700',
  },
  text_secondary: {
    color: colors.ink,
  },
  text_ghost: {
    color: colors.ink,
  },
  text_danger: {
    color: colors.danger,
  },
})
