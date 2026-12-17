import React from 'react'
import { type StyleProp } from 'react-native'
import { Image, type ImageStyle } from 'expo-image'

const BOOK_ICON_SOURCE = require('../../../assets/images/book-icon.png')

export interface BookIconProps {
  size?: number
  tintColor?: string
  opacity?: number
  style?: StyleProp<ImageStyle>
}

export function BookIcon({ size = 20, tintColor, opacity, style }: BookIconProps) {
  return (
    <Image
      source={BOOK_ICON_SOURCE}
      style={[
        { width: size, height: size },
        opacity !== undefined ? { opacity } : null,
        style,
      ]}
      tintColor={tintColor}
      contentFit="contain"
      accessible={false}
    />
  )
}
