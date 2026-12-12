import React, { forwardRef, useState } from 'react'
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'

export interface AppInputProps extends TextInputProps {
  label?: string
  error?: string | null
  helperText?: string | null
  leftIcon?: React.ReactNode
  rightAccessory?: React.ReactNode
  containerStyle?: StyleProp<ViewStyle>
}

export type AppInputRef = React.ComponentRef<typeof TextInput>

export const AppInput = forwardRef<AppInputRef, AppInputProps>(function AppInput(
  {
    label,
    error,
    helperText,
    leftIcon,
    rightAccessory,
    containerStyle,
    style,
    onFocus,
    onBlur,
    ...rest
  },
  ref
) {
  const [focused, setFocused] = useState(false)

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.inputWrapper,
          focused && styles.inputWrapperFocused,
          !!error && styles.inputWrapperError,
        ]}
      >
        {leftIcon ? <View style={styles.leftIcon}>{leftIcon}</View> : null}
        <TextInput
          ref={ref}
          placeholderTextColor={colors.subtle}
          selectionColor={colors.accent}
          {...rest}
          onFocus={(e) => {
            setFocused(true)
            onFocus?.(e)
          }}
          onBlur={(e) => {
            setFocused(false)
            onBlur?.(e)
          }}
          style={[styles.input, style]}
        />
        {rightAccessory ? <View style={styles.rightAccessory}>{rightAccessory}</View> : null}
      </View>
      {error ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          {error}
        </Text>
      ) : helperText ? (
        <Text style={styles.helperText}>{helperText}</Text>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  label: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.ink,
    marginBottom: spacing.xs + 2,
  },
  inputWrapper: {
    minHeight: touchTargets.buttonHeight,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
  },
  inputWrapperFocused: {
    borderColor: colors.accent,
    backgroundColor: colors.elevated,
  },
  inputWrapperError: {
    borderColor: colors.danger,
  },
  leftIcon: {
    marginRight: spacing.sm,
  },
  rightAccessory: {
    marginLeft: spacing.sm,
  },
  input: {
    flex: 1,
    color: colors.ink,
    fontSize: typography.sizes.base,
    paddingVertical: spacing.md,
  },
  errorText: {
    marginTop: spacing.xs,
    fontSize: typography.sizes.xs,
    color: colors.danger,
  },
  helperText: {
    marginTop: spacing.xs,
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
})
