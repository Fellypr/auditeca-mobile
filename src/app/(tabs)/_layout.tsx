import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Bell, PlusCircle, User } from 'lucide-react-native'
import { BookIcon } from '@/shared/components'
import { colors, spacing, typography } from '@/shared/theme/tokens'
import { MiniPlayer } from '@/features/audio/components/MiniPlayer'

export default function TabsLayout() {
  const insets = useSafeAreaInsets()
  const bottomInset = Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 8)
  const tabBarHeight = 56 + bottomInset

  return (
    <View style={styles.container}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.muted,
          tabBarStyle: {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            borderTopWidth: 1,
            height: tabBarHeight,
            paddingTop: spacing.xs + 2,
            paddingBottom: bottomInset,
          },
          tabBarLabelStyle: {
            fontSize: typography.sizes.xs - 1,
            fontWeight: '600',
            marginTop: 2,
          },
          tabBarItemStyle: {
            minHeight: 44,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Biblioteca',
            tabBarAccessibilityLabel: 'Biblioteca de audiolivros',
            tabBarIcon: ({ focused, size }) => (
              <BookIcon size={size} opacity={focused ? 1 : 0.48} />
            ),
          }}
        />
        <Tabs.Screen
          name="add"
          options={{
            title: 'Adicionar',
            tabBarAccessibilityLabel: 'Adicionar novo livro',
            tabBarIcon: ({ color, size }) => <PlusCircle size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="tasks"
          options={{
            title: 'Atividades',
            tabBarAccessibilityLabel: 'Central de tarefas e síntese',
            tabBarIcon: ({ color, size }) => <Bell size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Perfil',
            tabBarAccessibilityLabel: 'Perfil e configurações',
            tabBarIcon: ({ color, size }) => <User size={size} color={color} />,
          }}
        />
      </Tabs>

      <View
        pointerEvents="box-none"
        style={[styles.miniPlayerSlot, { bottom: tabBarHeight + spacing.xs }]}
      >
        <MiniPlayer />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  miniPlayerSlot: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    zIndex: 20,
  },
})
