import {memo} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';

import {uiCopy} from '../i18n/uiCopy';
import {useSettingsStore} from '../store/settingsStore';
import {useTheme} from '../theme/ThemeProvider';
import {type} from '../theme/typography';

type Props = {
  onPress: () => void;
  /** Shown when there is a destination to swap with. */
  onSwap?: () => void;
};

/** "From: my location". A tap opens the field for a start point A of the driver's own. */
export const OriginChip = memo(function OriginChip({onPress, onSwap}: Props) {
  const {colors} = useTheme();
  const copy = uiCopy(useSettingsStore(state => state.language));
  return (
    <View style={styles.line}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.originWhere}
        onPress={onPress}
        hitSlop={6}
        style={styles.chip}>
        <View style={[styles.ring, {borderColor: colors.accent}]}>
          <View style={[styles.core, {backgroundColor: colors.accent}]} />
        </View>
        <Text numberOfLines={1} style={[type.caption, styles.label, {color: colors.textSecondary}]}>
          {copy.originFrom} <Text style={{color: colors.textPrimary}}>{copy.originHere}</Text>
        </Text>
        <Text style={[type.caption, styles.change, {color: colors.accent}]}>{'›'}</Text>
      </Pressable>
      {onSwap ? <SwapButton onPress={onSwap} /> : null}
    </View>
  );
});

/** ⇅: point A becomes the destination and the destination becomes point A. */
export const SwapButton = memo(function SwapButton({onPress}: {onPress: () => void}) {
  const {colors} = useTheme();
  const copy = uiCopy(useSettingsStore(state => state.language));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copy.originSwap}
      onPress={onPress}
      hitSlop={8}
      style={[styles.swap, {backgroundColor: colors.surfaceMuted}]}>
      <Text style={[styles.swapGlyph, {color: colors.accent}]}>{'⇅'}</Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  line: {flexDirection: 'row', alignItems: 'center', gap: 8},
  chip: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, paddingHorizontal: 4},
  swap: {width: 36, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center'},
  swapGlyph: {fontSize: 18, lineHeight: 22, fontWeight: '800'},
  ring: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  core: {width: 5, height: 5, borderRadius: 3},
  label: {flex: 1, fontWeight: '600'},
  change: {fontSize: 20, lineHeight: 22, fontWeight: '700'},
});
