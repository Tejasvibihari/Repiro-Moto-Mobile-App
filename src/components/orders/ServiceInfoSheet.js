// components/orders/ServiceInfoSheet.js
// Bottom sheet opened when the customer taps a service in the booking flow (step 4).
// Shows the full, nicely formatted description plus price / time, and lets them add or remove
// the service without leaving the sheet.
//
// Props:
//   visible   bool
//   svc       { _id, name, description, price, estimatedMinutes }   (kept while the sheet animates out)
//   selected  bool        — is this service currently selected
//   onToggle  fn          — add / remove the service
//   onClose   fn
//   theme, isDark

import React, { useEffect, useRef, useState } from 'react';
import {
    View,
    Text,
    Modal,
    ScrollView,
    Animated,
    Dimensions,
    TouchableOpacity,
    TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import RichText from '../common/RichText';
import { formatINR, formatMinutes } from '../../utils/priceUtils';

const { height: SCREEN_H } = Dimensions.get('window');

export default function ServiceInfoSheet({ visible, svc, selected, onToggle, onClose, theme, isDark }) {
    const insets = useSafeAreaInsets();
    const [mounted, setMounted] = useState(visible);
    const translateY = useRef(new Animated.Value(SCREEN_H)).current;
    const backdrop = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (visible) {
            setMounted(true);
            Animated.parallel([
                Animated.timing(backdrop, { toValue: 1, duration: 200, useNativeDriver: true }),
                Animated.spring(translateY, { toValue: 0, speed: 18, bounciness: 4, useNativeDriver: true }),
            ]).start();
        } else if (mounted) {
            Animated.parallel([
                Animated.timing(backdrop, { toValue: 0, duration: 160, useNativeDriver: true }),
                Animated.timing(translateY, { toValue: SCREEN_H, duration: 200, useNativeDriver: true }),
            ]).start(() => setMounted(false));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);

    if (!mounted || !svc) return null;

    const c = theme.colors;
    const accent = c.primary;

    return (
        <Modal transparent visible={mounted} animationType="none" statusBarTranslucent onRequestClose={onClose}>
            <TouchableWithoutFeedback onPress={onClose}>
                <Animated.View
                    style={{
                        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                        opacity: backdrop,
                        backgroundColor: isDark ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0.45)',
                    }}
                />
            </TouchableWithoutFeedback>

            <Animated.View
                style={{
                    position: 'absolute', left: 0, right: 0, bottom: 0,
                    maxHeight: SCREEN_H * 0.82,
                    backgroundColor: isDark ? '#1C1A14' : '#FFFFFF',
                    borderTopLeftRadius: 28, borderTopRightRadius: 28,
                    paddingBottom: Math.max(insets.bottom, 16),
                    transform: [{ translateY }],
                }}
            >
                {/* Grab handle */}
                <View style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 4 }}>
                    <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: c.border }} />
                </View>

                {/* Header */}
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14 }}>
                    <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: accent + '22', alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name="construct-outline" size={22} color={accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 18, fontWeight: '900', color: c.textPrimary }}>{svc.name}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                            <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: accent + '22' }}>
                                <Text style={{ fontSize: 13, fontWeight: '900', color: accent }}>{formatINR(svc.price)}</Text>
                            </View>
                            {svc.estimatedMinutes > 0 && (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: isDark ? c.surfaceLow : '#F4EFE4' }}>
                                    <Ionicons name="time-outline" size={13} color={c.textMuted} />
                                    <Text style={{ fontSize: 12, fontWeight: '700', color: c.textSecondary }}>≈ {formatMinutes(svc.estimatedMinutes)}</Text>
                                </View>
                            )}
                        </View>
                    </View>
                    <TouchableOpacity
                        onPress={onClose}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: isDark ? c.surfaceLow : '#F4EFE4', alignItems: 'center', justifyContent: 'center' }}
                    >
                        <Ionicons name="close" size={18} color={c.textSecondary} />
                    </TouchableOpacity>
                </View>

                <View style={{ height: 1, backgroundColor: c.border, marginHorizontal: 20 }} />

                {/* Description */}
                <ScrollView
                    style={{ flexGrow: 0 }}
                    contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16 }}
                    showsVerticalScrollIndicator={false}
                >
                    <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: c.textMuted, textTransform: 'uppercase', marginBottom: 10 }}>
                        What's included
                    </Text>
                    <RichText html={svc.description} theme={theme} size={14} />

                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 18 }}>
                        <Ionicons name="information-circle-outline" size={14} color={c.textMuted} style={{ marginTop: 1 }} />
                        <Text style={{ flex: 1, fontSize: 11, lineHeight: 16, color: c.textMuted }}>
                            Price is an estimate. The final bill may change depending on the repair and any parts needed.
                        </Text>
                    </View>
                </ScrollView>

                {/* Action */}
                <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
                    <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={onToggle}
                        style={{
                            flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
                            paddingVertical: 15, borderRadius: 16,
                            backgroundColor: selected ? 'transparent' : accent,
                            borderWidth: selected ? 1.5 : 0,
                            borderColor: selected ? c.error : accent,
                        }}
                    >
                        <Ionicons
                            name={selected ? 'remove-circle-outline' : 'add-circle-outline'}
                            size={19}
                            color={selected ? c.error : '#1a1a1a'}
                        />
                        <Text style={{ fontSize: 15, fontWeight: '900', letterSpacing: 0.3, color: selected ? c.error : '#1a1a1a' }}>
                            {selected ? 'Remove service' : 'Add service'}
                        </Text>
                    </TouchableOpacity>
                </View>
            </Animated.View>
        </Modal>
    );
}
