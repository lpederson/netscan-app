import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import type { Severity } from '../analysis/rules';
import { useColors } from '../theme';
import { useBackHandler } from './useBackHandler';

const SEVERITY_LABEL: Record<Severity, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export function SeverityBadge({ severity }: { severity: Severity | null }) {
  const colors = useColors();
  if (!severity) {
    return null;
  }
  return (
    <View
      style={[styles.badge, { backgroundColor: colors.severityBg[severity] }]}
      accessibilityLabel={`${SEVERITY_LABEL[severity]} risk`}
    >
      <Text style={[styles.badgeText, { color: colors.severity[severity] }]}>
        {SEVERITY_LABEL[severity]}
      </Text>
    </View>
  );
}

/** Title row with an optional back button and something on the right. */
export function Header({
  title,
  onBack,
  right,
}: {
  title: string;
  onBack?: () => void;
  right?: ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={styles.header}>
      {onBack && <BackButton onBack={onBack} />}
      <Text
        style={[styles.title, { color: colors.text }]}
        numberOfLines={1}
        accessibilityRole="header"
      >
        {title}
      </Text>
      {right}
    </View>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  const colors = useColors();
  useBackHandler(onBack);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={onBack}
      hitSlop={12}
      style={({ pressed }) => [styles.back, pressed && styles.pressed]}
    >
      <Text style={[styles.backText, { color: colors.accent }]}>‹</Text>
    </Pressable>
  );
}

export function Card({
  children,
  onPress,
  style,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  const base = [styles.card, { backgroundColor: colors.card }, style];
  if (!onPress) {
    return <View style={base}>{children}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [base, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'danger' | 'plain';
  disabled?: boolean;
}) {
  const colors = useColors();
  const background =
    kind === 'primary'
      ? colors.accent
      : kind === 'danger'
      ? colors.danger
      : 'transparent';
  const text = kind === 'plain' ? colors.accent : colors.accentText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: background },
        (pressed || disabled) && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonText, { color: text }]}>{label}</Text>
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <Text style={[styles.section, { color: colors.muted }]}>{children}</Text>
  );
}

export const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: { flex: 1, fontSize: 30, fontWeight: 'bold' },
  back: { marginRight: 8, paddingRight: 4 },
  backText: { fontSize: 36, lineHeight: 38 },
  card: { padding: 16, marginBottom: 12, borderRadius: 12 },
  pressed: { opacity: 0.6 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  badgeText: { fontSize: 12, fontWeight: '700' },
  button: {
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: 'center',
  },
  buttonText: { fontSize: 17, fontWeight: '600' },
  section: {
    marginTop: 12,
    marginBottom: 8,
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
});
