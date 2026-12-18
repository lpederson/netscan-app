import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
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
        kind === 'plain' && styles.plainButton,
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

/** A label, an optional explanation, and a switch. */
export function ToggleRow({
  label,
  detail,
  value,
  onChange,
  disabled,
  badge,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  badge?: ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleText}>
        <View style={styles.toggleTitleRow}>
          <Text style={[styles.toggleLabel, { color: colors.text }]}>
            {label}
          </Text>
          {badge}
        </View>
        {detail ? (
          <Text style={[styles.toggleDetail, { color: colors.muted }]}>
            {detail}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
      />
    </View>
  );
}

/** A row of mutually exclusive choices. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  label: string;
}) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.segmented, { backgroundColor: colors.background }]}
    >
      {options.map(option => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`${label}: ${option.label}`}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              selected && { backgroundColor: colors.accent },
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                { color: selected ? colors.accentText : colors.text },
              ]}
              numberOfLines={1}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const colors = useColors();
  const { label, style, ...rest } = props;
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.muted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        {...rest}
        style={[
          styles.input,
          { color: colors.text, borderColor: colors.border },
          style,
        ]}
      />
    </View>
  );
}

/** A small coloured label, such as "Blocked". */
export function Tag({ text, color }: { text: string; color: string }) {
  return (
    <View style={[styles.tag, { borderColor: color }]}>
      <Text style={[styles.tagText, { color }]}>{text}</Text>
    </View>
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
  // Text-only buttons sit in rows with others: keep them tight.
  plainButton: { paddingVertical: 8, paddingHorizontal: 10 },
  buttonText: { fontSize: 17, fontWeight: '600' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 12,
  },
  toggleText: { flex: 1 },
  toggleTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  toggleLabel: { fontSize: 16 },
  toggleDetail: { marginTop: 2, fontSize: 13, lineHeight: 18 },
  segmented: { flexDirection: 'row', borderRadius: 10, padding: 3 },
  segment: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
  },
  segmentText: { fontSize: 14, fontWeight: '600' },
  field: { marginBottom: 12 },
  fieldLabel: { fontSize: 13, marginBottom: 4 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  tag: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    alignSelf: 'flex-start',
  },
  tagText: { fontSize: 11, fontWeight: '700' },
  section: {
    marginTop: 12,
    marginBottom: 8,
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
});
