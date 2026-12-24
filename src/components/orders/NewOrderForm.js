// screens/order/NewOrderForm.js
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    ScrollView,
    TextInput,
    TouchableOpacity,
    Animated,
    Platform,
    KeyboardAvoidingView,
    ActivityIndicator,
    Dimensions,
    Modal,
    StatusBar,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSelector, useDispatch } from 'react-redux';
import { LightTheme, DarkTheme } from '../../styles/Theme';
import axiosClient from '../../services/axiosClient';
import {
    getFastPosition,
    checkServiceability,
    reverseGeocode,
    searchPlaces,
    formatAddress,
    cityOf,
    distanceMeters,
} from '../../services/locationService';
import { updateLocationAnchor } from '../../store/slices/locationSlice';
import { useMovedFromPoint } from '../../hooks/useMovedFromPoint';
import Alert from '../../components/common/Alert';
import useBike from '../../hooks/useBikes';
import useCoupon from '../../hooks/useCoupon';
import useServicePricing from '../../hooks/useServicePricing';
import { formatINR, formatMinutes } from '../../utils/priceUtils';
import { useShopStatus } from '../../context/ShopStatusContext';
import { checkBookingAvailability, isBookingPolicyError } from '../../services/bookingAvailability';
import { isSlotError, getSlotErrorMessage } from '../../services/bookingTimeSlots';
import useBookingSlots from '../../hooks/useBookingSlots';
import TimeSlotPicker from './TimeSlotPicker';
import ServiceInfoSheet from './ServiceInfoSheet';
import { htmlToPlainText } from '../../utils/htmlToBlocks';
import MapView, { PROVIDER_GOOGLE } from 'react-native-maps';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// ─── Static data ──────────────────────────────────────────────────────────────
const SERVICE_TYPES = [
    { id: 'servicing', label: 'General\nServicing', icon: 'construct-outline', color: '#4CAF8A' },
    { id: 'inspection', label: 'Inspection', icon: 'search-outline', color: '#5B9BD5' },
    { id: 'full_engine', label: 'Engine\nOverhaul', icon: 'settings-outline', color: '#E07B54' },
    { id: 'other', label: 'Other', icon: 'ellipsis-horizontal-outline', color: '#9B8EA8' },
];

const QUICK_SERVICES = [
    { id: 'general_service', label: 'General Service', icon: 'construct-outline', color: '#4CAF8A' },
    { id: 'oil_change', label: 'Oil Change', icon: 'water-outline', color: '#E8A838' },
    { id: 'brake_repair', label: 'Brake Repair', icon: 'stop-circle-outline', color: '#E05454' },
    { id: 'clutch_gear', label: 'Clutch & Gear Service', icon: 'settings-outline', color: '#9B59B6' }, // ← NEW
    { id: 'tyre_care', label: 'Tyre Care', icon: 'ellipse-outline', color: '#5B9BD5' },
    { id: 'engine_tune', label: 'Engine Tune-Up', icon: 'flash-outline', color: '#E07B54' },
    { id: 'chain_sprocket', label: 'Chain & Sprocket', icon: 'git-network-outline', color: '#7B68EE' },
];

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toYmd = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const STEPS = [
    { id: 'location', title: 'Where are you?', subtitle: "We'll check if your area is covered" },
    { id: 'contact', title: 'Who are we helping?', subtitle: 'Your name and contact number' },
    { id: 'bike', title: 'Which bike?', subtitle: 'Tell us about your motorcycle' },
    { id: 'service', title: 'What do you need?', subtitle: 'Choose a service type' },
    { id: 'schedule', title: 'When to come?', subtitle: 'Pick a date and time slot' },
    { id: 'notes', title: 'Anything else?', subtitle: 'Optional notes for the mechanic' },
];

const BS_STANDARDS = [
    { label: 'BS1', value: 'BS1' },
    { label: 'BS2', value: 'BS2' },
    { label: 'BS3', value: 'BS3' },
    { label: 'BS4', value: 'BS4' },
    { label: 'BS5', value: 'BS5' },
    { label: 'BS6', value: 'BS6' },
    { label: 'BSVI', value: 'BSVI' },
];

const getServiceLabel = (id) => {
    const found = [...SERVICE_TYPES, ...QUICK_SERVICES].find(s => s.id === id);
    return found ? found.label.replace('\n', ' ') : id;
};

const STATIC_SERVICE_IDS = [...SERVICE_TYPES, ...QUICK_SERVICES].map((s) => s.id);

// ─── Helper: parse time string "HH:MM AM/PM" into minutes since midnight ─────
const parseTimeToMinutes = (timeStr) => {
    const [time, modifier] = timeStr.split(' ');
    let [hours, minutes] = time.split(':').map(Number);
    if (modifier === 'PM' && hours !== 12) hours += 12;
    if (modifier === 'AM' && hours === 12) hours = 0;
    return hours * 60 + minutes;
};

const todayYmd = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);   // the day in India

// ─── Check if a time slot on a given date is within the next hour ───────────
const isWithinNextHour = (date, timeSlotValue) => {
    const now = new Date();
    const slotDate = new Date(date);
    const minutes = parseTimeToMinutes(timeSlotValue);
    slotDate.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    const diffMs = slotDate - now;
    return diffMs > 0 && diffMs <= 60 * 60 * 1000;
};

// ─── Style helper ─────────────────────────────────────────────────────────────
function labelStyle(theme) {
    return { fontSize: 13, fontWeight: '700', letterSpacing: 0.5, color: theme.colors.textMuted, textTransform: 'uppercase' };
}

// ─── Progress bar ─────────────────────────────────────────────────────────────
function ProgressBar({ step, total, theme }) {
    const anim = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        Animated.spring(anim, { toValue: (step + 1) / total, useNativeDriver: false, tension: 60, friction: 10 }).start();
    }, [step]);
    const barWidth = anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
    return (
        <View style={{ marginBottom: 28 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textMuted, letterSpacing: 0.8, textTransform: 'uppercase' }}>
                    Step {step + 1} of {total}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.primary }}>
                    {Math.round(((step + 1) / total) * 100)}%
                </Text>
            </View>
            <View style={{ height: 5, backgroundColor: theme.colors.border, borderRadius: 10, overflow: 'hidden' }}>
                <Animated.View style={{ height: '100%', width: barWidth, backgroundColor: theme.colors.primary, borderRadius: 10 }} />
            </View>
        </View>
    );
}

// ─── Pill chip ────────────────────────────────────────────────────────────────
function Pill({ label, selected, onPress, theme, isDark, loading }) {
    return (
        <TouchableOpacity
            onPress={onPress}
            activeOpacity={0.75}
            disabled={loading}
            style={{
                paddingHorizontal: 18, paddingVertical: 10, borderRadius: 50,
                borderWidth: 1.5,
                borderColor: selected ? theme.colors.primary : theme.colors.border,
                backgroundColor: selected
                    ? theme.colors.primary + (isDark ? '28' : '18')
                    : isDark ? theme.colors.surfaceLow : '#FFF',
                marginRight: 8, marginBottom: 8,
                opacity: loading ? 0.5 : 1,
            }}
        >
            <Text style={{
                fontSize: 13.5, fontWeight: selected ? '700' : '500',
                color: selected ? theme.colors.primary : theme.colors.textSecondary,
            }}>
                {label}
            </Text>
        </TouchableOpacity>
    );
}

// ─── Styled input ─────────────────────────────────────────────────────────────
function StyledInput({ value, onChangeText, placeholder, keyboardType, multiline, numberOfLines, theme, isDark, icon, prefix, hasError }) {
    const [focused, setFocused] = useState(false);
    const borderColor = hasError ? theme.colors.error : focused ? theme.colors.primary : theme.colors.border;
    return (
        <View style={{
            flexDirection: 'row',
            alignItems: multiline ? 'flex-start' : 'center',
            backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF',
            borderWidth: 1.5,
            borderColor,
            borderRadius: 16, paddingHorizontal: 16,
            paddingVertical: multiline ? 14 : 0,
            minHeight: multiline ? 100 : 54,
        }}>
            {icon && <Ionicons name={icon} size={18} color={hasError ? theme.colors.error : focused ? theme.colors.primary : theme.colors.textMuted} style={{ marginRight: 10, marginTop: multiline ? 2 : 0 }} />}
            {prefix && <Text style={{ fontSize: 15, fontWeight: '600', color: theme.colors.textMuted, marginRight: 6 }}>{prefix}</Text>}
            <TextInput
                value={value} onChangeText={onChangeText} placeholder={placeholder}
                placeholderTextColor={theme.colors.textMuted} keyboardType={keyboardType}
                multiline={multiline} numberOfLines={numberOfLines}
                onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
                style={{
                    flex: 1, fontSize: 15, color: theme.colors.textPrimary, fontWeight: '500',
                    textAlignVertical: multiline ? 'top' : 'center',
                    paddingVertical: multiline ? 0 : Platform.OS === 'ios' ? 16 : 0,
                }}
            />
        </View>
    );
}

// ─── Service step ─────────────────────────────────────────────────────────────
// Shows the services (and prices) admin configured for the chosen brand + model, fetched live.
// Bikes without a price list (model "Other", nothing configured yet, or the request failed) fall
// back to the generic list below, which has no prices.
function ServiceStep({ theme, isDark, bikeLabel, pricing, selectedServices, setSelectedServices, otherServiceText, setOtherServiceText }) {
    const priced = pricing.services;
    const isDynamic = priced.length > 0;
    // Service whose full description is open in the bottom sheet (null = closed).
    const [infoId, setInfoId] = useState(null);
    const infoSvc = infoId ? priced.find((svc) => svc._id === infoId) : null;
    // Keeps the last opened service so the sheet's content doesn't vanish while it slides out.
    const lastInfoSvc = useRef(null);
    if (infoSvc) lastInfoSvc.current = infoSvc;

    const toggleService = (serviceId) => {
        if (serviceId === 'other') {
            // Tapping "Other" again deselects it; tapping it otherwise makes it the only selection.
            if (selectedServices.includes('other')) {
                setSelectedServices([]);
            } else {
                setSelectedServices(['other']);
            }
            setOtherServiceText('');
        } else {
            setSelectedServices(prev => {
                let newSelection = prev.filter(id => id !== 'other');
                if (newSelection.includes(serviceId)) {
                    return newSelection.filter(id => id !== serviceId);
                } else {
                    return [...newSelection, serviceId];
                }
            });
        }
    };

    const isOtherSelected = selectedServices.includes('other');

    const otherBox = isOtherSelected && (
        <View style={{ marginTop: 4, padding: 16, borderRadius: 18, borderWidth: 1.5, borderColor: '#9B8EA8' + '66', backgroundColor: isDark ? theme.colors.surfaceLow : '#FAF8FF' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Ionicons name="create-outline" size={16} color="#9B8EA8" />
                <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.6, color: '#9B8EA8', textTransform: 'uppercase' }}>Describe your service</Text>
            </View>
            <StyledInput
                value={otherServiceText}
                onChangeText={setOtherServiceText}
                placeholder="e.g. Chain replacement, tyre change, clutch repair…"
                multiline
                numberOfLines={3}
                theme={theme}
                isDark={isDark}
            />
        </View>
    );

    // ── Loading the price list ──────────────────────────────────────────────
    if (pricing.loading) {
        return (
            <View style={{ alignItems: 'center', paddingVertical: 48, gap: 12 }}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={{ fontSize: 13, color: theme.colors.textMuted, fontWeight: '600' }}>
                    Fetching service prices for {bikeLabel}…
                </Text>
            </View>
        );
    }

    // ── Dynamic, priced list ────────────────────────────────────────────────
    if (isDynamic) {
        const picked = priced.filter((svc) => selectedServices.includes(svc._id));
        const total = picked.reduce((sum, svc) => sum + (Number(svc.price) || 0), 0);
        const minutes = picked.reduce((sum, svc) => sum + (Number(svc.estimatedMinutes) || 0), 0);

        return (
            <View>
                <Text style={[labelStyle(theme), { marginBottom: 4 }]}>
                    Services for {bikeLabel}
                </Text>
                <Text style={{ fontSize: 12, color: theme.colors.textMuted, marginBottom: 14 }}>
                    Select one or more. Tap a service to read what's included.
                </Text>

                <View style={{ gap: 10, marginBottom: 14 }}>
                    {priced.map((svc) => (
                        <PricedServiceCard
                            key={svc._id}
                            svc={svc}
                            selected={selectedServices.includes(svc._id)}
                            onToggle={() => toggleService(svc._id)}
                            onOpen={() => setInfoId(svc._id)}
                            theme={theme}
                            isDark={isDark}
                        />
                    ))}

                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => toggleService('other')}
                        style={{
                            flexDirection: 'row', alignItems: 'center', gap: 12,
                            borderWidth: 1.5, borderRadius: 16, padding: 14,
                            borderColor: isOtherSelected ? '#9B8EA8' : theme.colors.border,
                            backgroundColor: isOtherSelected ? '#9B8EA8' + (isDark ? '22' : '15') : isDark ? theme.colors.surfaceLow : '#FFF',
                        }}
                    >
                        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#9B8EA8' + '20', alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="ellipsis-horizontal-outline" size={20} color="#9B8EA8" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: '800', color: isOtherSelected ? '#9B8EA8' : theme.colors.textPrimary }}>Other</Text>
                            <Text style={{ fontSize: 12, color: theme.colors.textMuted, marginTop: 2 }}>Something not listed? Describe it — the mechanic will quote after inspection.</Text>
                        </View>
                        {isOtherSelected && <Ionicons name="checkmark-circle" size={20} color="#9B8EA8" />}
                    </TouchableOpacity>
                </View>

                {otherBox}

                <ServiceInfoSheet
                    visible={!!infoSvc}
                    svc={infoSvc || lastInfoSvc.current}
                    selected={!!infoSvc && selectedServices.includes(infoSvc._id)}
                    onToggle={() => { if (!infoSvc) return; toggleService(infoSvc._id); setInfoId(null); }}
                    onClose={() => setInfoId(null)}
                    theme={theme}
                    isDark={isDark}
                />

                {picked.length > 0 && !isOtherSelected && (
                    <View style={{ marginTop: 6, padding: 16, borderRadius: 16, backgroundColor: theme.colors.primary + '18', borderWidth: 1, borderColor: theme.colors.primary + '44' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <View>
                                <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: theme.colors.textMuted, textTransform: 'uppercase' }}>Estimated cost</Text>
                                <Text style={{ fontSize: 11, color: theme.colors.textMuted, marginTop: 2 }}>
                                    {picked.length} service{picked.length > 1 ? 's' : ''} · approx. {formatMinutes(minutes)}
                                </Text>
                            </View>
                            <Text style={{ fontSize: 24, fontWeight: '900', color: theme.colors.primary }}>{formatINR(total)}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10 }}>
                            <Ionicons name="information-circle-outline" size={14} color={theme.colors.textMuted} style={{ marginTop: 1 }} />
                            <Text style={{ flex: 1, fontSize: 11, lineHeight: 16, color: theme.colors.textMuted }}>
                                This is an estimate, not the final bill. The actual cost may increase or decrease depending on the repair and any parts needed.
                            </Text>
                        </View>
                    </View>
                )}
            </View>
        );
    }

    // ── Fallback: generic list without prices ───────────────────────────────
    return (
        <View>
            {(pricing.error || (bikeLabel && !pricing.loading)) && (
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF8EC', marginBottom: 16 }}>
                    <Ionicons name="information-circle-outline" size={15} color={theme.colors.textMuted} style={{ marginTop: 1 }} />
                    <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, lineHeight: 17, color: theme.colors.textMuted }}>
                            {pricing.error
                                ? 'We could not load service prices right now. You can still book — the mechanic will quote after inspection.'
                                : 'Prices are not listed for this bike yet. You can still book — the mechanic will quote after inspection.'}
                        </Text>
                        {pricing.error && (
                            <TouchableOpacity onPress={pricing.reload} style={{ marginTop: 6 }}>
                                <Text style={{ fontSize: 12, fontWeight: '800', color: theme.colors.primary }}>Retry</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </View>
            )}

            <Text style={[labelStyle(theme), { marginBottom: 12 }]}>
                What services do you need?{'  '}
                <Text style={{ color: theme.colors.textMuted, fontWeight: 'normal', textTransform: 'none' }}>(select one or more)</Text>
            </Text>

            <View style={{ gap: 12, marginBottom: 20 }}>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                    {SERVICE_TYPES.slice(0, 2).map((item) => (
                        <ServiceCard
                            key={item.id}
                            item={item}
                            selected={selectedServices.includes(item.id)}
                            disabled={isOtherSelected && item.id !== 'other'}
                            onPress={() => toggleService(item.id)}
                            theme={theme}
                            isDark={isDark}
                        />
                    ))}
                </View>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                    {SERVICE_TYPES.slice(2, 4).map((item) => (
                        <ServiceCard
                            key={item.id}
                            item={item}
                            selected={selectedServices.includes(item.id)}
                            disabled={isOtherSelected && item.id !== 'other'}
                            onPress={() => toggleService(item.id)}
                            theme={theme}
                            isDark={isDark}
                        />
                    ))}
                </View>
            </View>

            {!isOtherSelected && (
                <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                        <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
                        <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: theme.colors.textMuted, textTransform: 'uppercase' }}>
                            Quick Pick
                        </Text>
                        <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
                    </View>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                        {QUICK_SERVICES.map((item) => {
                            const isSelected = selectedServices.includes(item.id);
                            return (
                                <TouchableOpacity
                                    key={item.id}
                                    onPress={() => toggleService(item.id)}
                                    activeOpacity={0.8}
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: 7,
                                        paddingHorizontal: 14,
                                        paddingVertical: 9,
                                        borderRadius: 50,
                                        borderWidth: 1.5,
                                        borderColor: isSelected ? item.color : theme.colors.border,
                                        backgroundColor: isSelected
                                            ? item.color + (isDark ? '22' : '18')
                                            : isDark ? theme.colors.surfaceLow : '#FFF',
                                    }}
                                >
                                    <Ionicons
                                        name={item.icon}
                                        size={14}
                                        color={isSelected ? item.color : theme.colors.textMuted}
                                    />
                                    <Text style={{
                                        fontSize: 13,
                                        fontWeight: isSelected ? '700' : '500',
                                        color: isSelected ? item.color : theme.colors.textSecondary,
                                    }}>
                                        {item.label}
                                    </Text>
                                    {isSelected && (
                                        <Ionicons name="checkmark-circle" size={13} color={item.color} />
                                    )}
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </>
            )}

            {otherBox}
        </View>
    );
}

// One priced service row: name, description preview, approximate time and the estimated price.
// - Tapping the round button on the left selects / deselects the service.
// - Tapping anywhere else opens the full (formatted) description in a bottom sheet.
//   Services without a description simply toggle on tap.
function PricedServiceCard({ svc, selected, disabled, onToggle, onOpen, theme, isDark }) {
    const accent = theme.colors.primary;
    // The description is HTML from the admin panel (e.g. "<p>...</p>"); show clean text in the preview.
    const preview = htmlToPlainText(svc.description);
    const hasDetails = !!preview;
    return (
        <TouchableOpacity
            activeOpacity={0.8}
            onPress={hasDetails ? onOpen : onToggle}
            disabled={disabled}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                borderWidth: 1.5,
                borderRadius: 16,
                padding: 14,
                borderColor: selected ? accent : theme.colors.border,
                backgroundColor: selected ? accent + (isDark ? '22' : '15') : isDark ? theme.colors.surfaceLow : '#FFF',
                opacity: disabled ? 0.5 : 1,
            }}
        >
            <TouchableOpacity
                activeOpacity={0.7}
                onPress={onToggle}
                disabled={disabled}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={`${selected ? 'Remove' : 'Add'} ${svc.name}`}
                style={{
                    width: 40, height: 40, borderRadius: 20,
                    backgroundColor: selected ? accent : accent + '15',
                    alignItems: 'center', justifyContent: 'center',
                }}
            >
                <Ionicons name={selected ? 'checkmark' : 'add'} size={22} color={selected ? '#1a1a1a' : accent} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: selected ? accent : theme.colors.textPrimary }} numberOfLines={2}>{svc.name}</Text>
                {hasDetails && (
                    <Text style={{ fontSize: 12, lineHeight: 17, color: theme.colors.textMuted, marginTop: 2 }} numberOfLines={2}>{preview}</Text>
                )}
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
                    {svc.estimatedMinutes > 0 && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Ionicons name="time-outline" size={12} color={theme.colors.textMuted} />
                            <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.textMuted }}>≈ {formatMinutes(svc.estimatedMinutes)}</Text>
                        </View>
                    )}
                    {hasDetails && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                            <Text style={{ fontSize: 11, fontWeight: '800', color: accent }}>Read details</Text>
                            <Ionicons name="chevron-forward" size={12} color={accent} />
                        </View>
                    )}
                </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 16, fontWeight: '900', color: selected ? accent : theme.colors.textPrimary }}>{formatINR(svc.price)}</Text>
                <Text style={{ fontSize: 10, fontWeight: '600', color: theme.colors.textMuted, marginTop: 1 }}>estimate</Text>
            </View>
        </TouchableOpacity>
    );
}

function ServiceCard({ item, selected, disabled, onPress, theme, isDark }) {
    return (
        <TouchableOpacity
            activeOpacity={0.8}
            onPress={onPress}
            disabled={disabled}
            style={{
                flex: 1,
                borderWidth: 1.5,
                borderColor: selected ? item.color : theme.colors.border,
                borderRadius: 18,
                padding: 18,
                alignItems: 'center',
                gap: 10,
                backgroundColor: selected
                    ? item.color + (isDark ? '22' : '15')
                    : isDark ? theme.colors.surfaceLow : '#FFF',
                opacity: disabled ? 0.5 : 1,
            }}
        >
            <View style={{
                width: 44, height: 44, borderRadius: 22,
                backgroundColor: item.color + (selected ? '25' : '15'),
                alignItems: 'center', justifyContent: 'center'
            }}>
                <Ionicons name={item.icon} size={22} color={selected ? item.color : theme.colors.textMuted} />
            </View>
            <Text style={{
                fontSize: 12.5,
                fontWeight: selected ? '800' : '600',
                color: selected ? item.color : theme.colors.textSecondary,
                textAlign: 'center', lineHeight: 17
            }}>
                {item.label}
            </Text>
        </TouchableOpacity>
    );
}

// ─── Date row (unchanged) ────────────────────────────────────────────────────
function DateRow({ selectedDate, onSelect, unavailableDates = {}, checkingDate, theme, isDark }) {
    const today = new Date();
    const CARD_WIDTH = 56;
    const CARD_GAP = 8;

    const days = Array.from({ length: 31 }, (_, i) => {
        const d = new Date(today);
        d.setDate(today.getDate() + i);
        return d;
    });

    const monthGroups = [];
    days.forEach((d) => {
        const key = `${d.getMonth()}-${d.getFullYear()}`;
        const last = monthGroups[monthGroups.length - 1];
        if (!last || last.key !== key) {
            monthGroups.push({ key, month: d.getMonth(), year: d.getFullYear(), days: [d] });
        } else {
            last.days.push(d);
        }
    });

    const todayStr = toYmd(today);

    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ flexDirection: 'row', alignItems: 'flex-start', paddingRight: 8 }}
        >
            {monthGroups.map((group, gi) => (
                <View key={group.key} style={{ flexDirection: 'column', marginRight: gi < monthGroups.length - 1 ? 4 : 0 }}>
                    <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        marginBottom: 10,
                        paddingLeft: 4,
                    }}>
                        <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: theme.colors.primary }} />
                        <Text style={{
                            fontSize: 10, fontWeight: '800', color: theme.colors.primary,
                            letterSpacing: 1, textTransform: 'uppercase',
                        }}>
                            {MONTH_LABELS[group.month]} {group.year}
                        </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: CARD_GAP }}>
                        {group.days.map((d) => {
                            const key = toYmd(d);
                            const isSelected = selectedDate === key;
                            const isToday = key === todayStr;
                            const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                            const unavailable = unavailableDates[key];
                            const checking = checkingDate === key;

                            return (
                                <TouchableOpacity
                                    key={key}
                                    onPress={() => onSelect(key)}
                                    disabled={checking}
                                    activeOpacity={0.8}
                                    style={{
                                        width: CARD_WIDTH,
                                        paddingVertical: 12,
                                        borderRadius: 16,
                                        borderWidth: isToday && !isSelected ? 2 : 1.5,
                                        borderColor: isSelected
                                            ? theme.colors.primary
                                            : isToday
                                                ? theme.colors.primary + '88'
                                                : isWeekend
                                                    ? theme.colors.warning + '55'
                                                    : theme.colors.border,
                                        backgroundColor: isSelected
                                            ? theme.colors.primary
                                            : isDark ? theme.colors.surfaceLow : '#FFF',
                                        opacity: unavailable ? 0.45 : 1,
                                        alignItems: 'center',
                                        gap: 4,
                                    }}
                                >
                                    {checking ? (
                                        <ActivityIndicator size="small" color={isSelected ? '#1a1a1a' : theme.colors.primary} />
                                    ) : isToday ? (
                                        <View style={{
                                            paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6,
                                            backgroundColor: isSelected ? '#1a1a1a18' : theme.colors.primary + '22',
                                        }}>
                                            <Text style={{
                                                fontSize: 8, fontWeight: '900', letterSpacing: 0.4,
                                                textTransform: 'uppercase',
                                                color: isSelected ? '#1a1a1a' : theme.colors.primary,
                                            }}>
                                                Today
                                            </Text>
                                        </View>
                                    ) : (
                                        <Text style={{
                                            fontSize: 9, fontWeight: '700', letterSpacing: 0.6,
                                            textTransform: 'uppercase',
                                            color: isSelected ? '#1a1a1a' : isWeekend ? theme.colors.warning : theme.colors.textMuted,
                                        }}>
                                            {DAY_LABELS[d.getDay()]}
                                        </Text>
                                    )}

                                    <Text style={{
                                        fontSize: 20, fontWeight: '900', lineHeight: 24,
                                        color: isSelected ? '#1a1a1a' : isToday ? theme.colors.primary : theme.colors.textPrimary,
                                    }}>
                                        {d.getDate()}
                                    </Text>

                                    <View style={{
                                        paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6,
                                        backgroundColor: isSelected
                                            ? '#1a1a1a18'
                                            : isWeekend
                                                ? theme.colors.warning + '20'
                                                : theme.colors.border + '80',
                                    }}>
                                        <Text style={{
                                            fontSize: 9, fontWeight: '700', letterSpacing: 0.3,
                                            color: isSelected ? '#1a1a1a99' : isWeekend ? theme.colors.warning : theme.colors.textMuted,
                                        }}>
                                            {MONTH_LABELS[d.getMonth()]}
                                        </Text>
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </View>
            ))}
        </ScrollView>
    );
}

// ─── Saved bike card ──────────────────────────────────────────────────────────
function SavedBikeCard({ bike, selected, onPress, theme, isDark }) {
    return (
        <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={{
            width: 140, padding: 14, borderRadius: 16, borderWidth: 1.5,
            borderColor: selected ? theme.colors.primary : theme.colors.border,
            backgroundColor: selected ? theme.colors.primary + '18' : isDark ? theme.colors.surfaceLow : '#FFF',
            marginRight: 10,
        }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: selected ? theme.colors.primary + '25' : theme.colors.border + '88', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                <MaterialCommunityIcons name="motorbike" size={20} color={selected ? theme.colors.primary : theme.colors.textMuted} />
            </View>
            <Text style={{ fontSize: 13, fontWeight: '800', color: selected ? theme.colors.primary : theme.colors.textPrimary }} numberOfLines={1}>{bike.brand}</Text>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary, marginTop: 2 }} numberOfLines={1}>{bike.model}</Text>
            {bike.cc && <Text style={{ fontSize: 11, color: theme.colors.textMuted, marginTop: 4 }}>{bike.cc} CC</Text>}
            {selected && <View style={{ position: 'absolute', top: 10, right: 10 }}><Ionicons name="checkmark-circle" size={16} color={theme.colors.primary} /></View>}
        </TouchableOpacity>
    );
}

// ─── Location step ────────────────────────────────────────────────────────────
// Uses the location resolved when the app was opened (kept in redux) instead of
// fetching GPS / address / serviceability again. A fresh fetch only happens when
// the user taps "Update location" (shown only if they moved) or if nothing is
// stored yet. Going back to this step never re-fetches either.
function LocationStep({
    theme, isDark, locationText, setLocationText, coords, setCoords,
    isServiceable, setIsServiceable, onCityChange, onDistanceChange, onNext,
}) {
    const [loading, setLoading] = useState(false);
    const [checking, setChecking] = useState(false);
    const [alert, setAlert] = useState(null);
    const [mapVisible, setMapVisible] = useState(false);
    const [locationUnavailable, setLocationUnavailable] = useState(false);
    const [showManualSearch, setShowManualSearch] = useState(false);
    const [manualQuery, setManualQuery] = useState('');
    const [manualResults, setManualResults] = useState([]);
    const [manualSearchLoading, setManualSearchLoading] = useState(false);
    const [mapRegion, setMapRegion] = useState({ latitude: 25.5941, longitude: 85.1376, latitudeDelta: 0.01, longitudeDelta: 0.01 });
    const [pinCoords, setPinCoords] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [searchLoading, setSearchLoading] = useState(false);

    const searchTimeout = useRef(null);
    const manualSearchTimeout = useRef(null);
    const checkTimeout = useRef(null);
    // Monotonic tokens: a slow response from an older request must never
    // overwrite the result of a newer one (map drags / fast typing).
    const checkSeq = useRef(0);
    const dragSeq = useRef(0);
    const searchSeq = useRef(0);
    const manualSeq = useRef(0);

    const dispatch = useDispatch();
    // Location resolved when the app was opened (see useLocationCheck).
    const gate = useSelector((s) => s.location);

    // The selection is "auto" while it is still exactly the GPS fix from app open
    // / last relocate. Manually picked places are never second-guessed.
    const isAuto =
        !!coords && gate?.source === 'device' && distanceMeters(coords, gate?.coords) < 5;
    const { moved, clear: clearMoved } = useMovedFromPoint(isAuto ? coords : null);

    useEffect(() => {
        // Coming back to this step: the parent still holds the selection.
        if (coords) {
            setPinCoords(coords);
            setMapRegion({ ...coords, latitudeDelta: 0.01, longitudeDelta: 0.01 });
            return;
        }
        // First open: reuse what the app already knows – no GPS, no spinner.
        if (gate?.coords && gate.lastServiceable === true) { hydrateFromGate(); return; }
        // Nothing stored (should be rare): fall back to a real detection.
        autoDetect();
    }, []);
    useEffect(() => {
        return () => {
            if (checkTimeout.current) clearTimeout(checkTimeout.current);
            if (searchTimeout.current) clearTimeout(searchTimeout.current);
            if (manualSearchTimeout.current) clearTimeout(manualSearchTimeout.current);
        };
    }, []);

    const extractCityFromGeocode = async (lat, lng) => {
        const g = await reverseGeocode(lat, lng);
        onCityChange(cityOf(g));
    };

    const checkArea = async (lat, lng) => {
        const seq = ++checkSeq.current;
        setChecking(true);
        try {
            const data = await checkServiceability(lat, lng);
            if (seq !== checkSeq.current) return; // a newer check superseded this one
            const ok = data?.serviceable ?? false;
            setIsServiceable(ok);
            if (data?.distance !== undefined) onDistanceChange(data.distance);
            if (!ok) setAlert({ type: 'error', message: data?.message || "Sorry, we don't service this area yet." });
            return data;
        } catch {
            if (seq !== checkSeq.current) return;
            setIsServiceable(false);
            setAlert({ type: 'error', message: 'Could not verify serviceability.' });
        } finally { if (seq === checkSeq.current) setChecking(false); }
    };

    // Fills the form from the location stored at app open. Zero GPS, zero spinner;
    // only the pieces that are genuinely missing are looked up (both are cached).
    const hydrateFromGate = () => {
        const { latitude, longitude } = gate.coords;
        setCoords({ latitude, longitude });
        setPinCoords({ latitude, longitude });
        setMapRegion({ latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 });
        setIsServiceable(true);
        if (gate.distance != null) onDistanceChange(gate.distance);
        else checkArea(latitude, longitude);          // old cache without distance
        if (gate.address) {
            setLocationText(gate.address);
            if (gate.city) onCityChange(gate.city);
        } else {
            reverseGeocode(latitude, longitude).then((g) => {
                if (!g) return;
                setLocationText(formatAddress(g));
                onCityChange(cityOf(g));
            });
        }
    };

    // Explicit "get my location again": always a fresh fix (never the cached one).
    const autoDetect = async () => {
        setLoading(true);
        setIsServiceable(null);
        setLocationUnavailable(false);
        clearMoved();
        try {
            const { latitude, longitude } = await getFastPosition({ allowCached: false });
            setCoords({ latitude, longitude });
            setPinCoords({ latitude, longitude });
            setMapRegion({ latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 });
            // Address lookup and serviceability check are independent: run together.
            const [g, data] = await Promise.all([
                reverseGeocode(latitude, longitude),
                checkArea(latitude, longitude),
            ]);
            if (g) {
                setLocationText(formatAddress(g));
                onCityChange(cityOf(g));
            }
            // Remember it, so the next booking starts from here (and the
            // "moved" check compares against this spot).
            if (data) {
                dispatch(updateLocationAnchor({
                    coords: { latitude, longitude },
                    city: g ? cityOf(g) || null : null,
                    address: g ? formatAddress(g) : null,
                    distance: data.distance ?? null,
                    serviceable: !!data.serviceable,
                }));
            }
        } catch (err) {
            setLocationUnavailable(true);
            if (err?.message !== 'permission_denied') {
                setAlert({ type: 'error', message: 'Could not detect location. Please enter it manually.' });
            }
        } finally { setLoading(false); }
    };

    const handleManualQueryChange = (text) => {
        setManualQuery(text);
        if (manualSearchTimeout.current) clearTimeout(manualSearchTimeout.current);
        if (!text.trim()) { manualSeq.current++; setManualResults([]); return; }
        manualSearchTimeout.current = setTimeout(async () => {
            const seq = ++manualSeq.current;
            setManualSearchLoading(true);
            try {
                const named = await searchPlaces(text);
                if (seq === manualSeq.current) setManualResults(named);
            } catch { if (seq === manualSeq.current) setManualResults([]); }
            finally { if (seq === manualSeq.current) setManualSearchLoading(false); }
        }, 450);
    };

    const handleManualSelect = async (result) => {
        setManualQuery(''); setManualResults([]); setShowManualSearch(false); setLocationUnavailable(false);
        setCoords({ latitude: result.latitude, longitude: result.longitude });
        setPinCoords({ latitude: result.latitude, longitude: result.longitude });
        setMapRegion({ latitude: result.latitude, longitude: result.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 });
        setLocationText(result.label);
        await Promise.all([
            extractCityFromGeocode(result.latitude, result.longitude),
            checkArea(result.latitude, result.longitude),
        ]);
    };

    const handleSearchChange = (text) => {
        setSearchQuery(text);
        if (searchTimeout.current) clearTimeout(searchTimeout.current);
        if (!text.trim()) { searchSeq.current++; setSearchResults([]); return; }
        searchTimeout.current = setTimeout(async () => {
            const seq = ++searchSeq.current;
            setSearchLoading(true);
            try {
                const named = await searchPlaces(text);
                if (seq === searchSeq.current) setSearchResults(named);
            } catch { if (seq === searchSeq.current) setSearchResults([]); }
            finally { if (seq === searchSeq.current) setSearchLoading(false); }
        }, 450);
    };

    const handleSearchSelect = (result) => {
        setSearchQuery(''); setSearchResults([]);
        setPinCoords({ latitude: result.latitude, longitude: result.longitude });
        setMapRegion({ latitude: result.latitude, longitude: result.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 });
        setLocationText(result.label);
        extractCityFromGeocode(result.latitude, result.longitude);
        checkArea(result.latitude, result.longitude);
    };

    const handleRegionChangeComplete = (region) => {
        const { latitude, longitude } = region;
        setPinCoords({ latitude, longitude });
        setIsServiceable(null);
        // One debounced step per drag: address + serviceability fetched together.
        if (checkTimeout.current) clearTimeout(checkTimeout.current);
        const seq = ++dragSeq.current;
        checkTimeout.current = setTimeout(async () => {
            const [g] = await Promise.all([
                reverseGeocode(latitude, longitude),
                checkArea(latitude, longitude),
            ]);
            if (seq !== dragSeq.current) return; // user dragged again meanwhile
            if (g) {
                setLocationText(formatAddress(g));
                onCityChange(cityOf(g));
            }
        }, 500);
    };

    const handleConfirmMapLocation = () => {
        if (!pinCoords || !isServiceable) return;
        setCoords(pinCoords);
        setMapVisible(false);
        setLocationUnavailable(false);
        setSearchResults([]);
        setSearchQuery('');
    };

    const handleCloseMap = () => { setMapVisible(false); setSearchResults([]); setSearchQuery(''); };

    const statusColor = isServiceable === true ? theme.colors.success : isServiceable === false ? theme.colors.error : theme.colors.primary;
    const statusIcon = isServiceable === true ? 'checkmark-circle' : isServiceable === false ? 'close-circle' : 'location';

    return (
        <View>
            {alert && <Alert type={alert.type} message={alert.message} visible onDismiss={() => setAlert(null)} autoDismiss={4000} style={{ marginBottom: 14 }} />}

            <View style={{ borderRadius: 20, overflow: 'hidden', borderWidth: 1.5, borderColor: locationUnavailable ? theme.colors.warning + '55' : isServiceable === true ? theme.colors.success + '55' : isServiceable === false ? theme.colors.error + '55' : theme.colors.border, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', marginBottom: 16 }}>
                <View style={{ height: 4, backgroundColor: locationUnavailable ? theme.colors.warning : statusColor + (isServiceable === null ? '60' : 'CC') }} />
                <View style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    {loading ? (
                        <><ActivityIndicator size="small" color={theme.colors.primary} /><View style={{ flex: 1 }}><Text style={{ fontSize: 14, color: theme.colors.textMuted, fontWeight: '500' }}>Detecting your location…</Text></View></>
                    ) : locationUnavailable ? (
                        <>
                            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.warning + '20', alignItems: 'center', justifyContent: 'center' }}>
                                <Ionicons name="location-outline" size={24} color={theme.colors.warning} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary, lineHeight: 20 }}>Location unavailable</Text>
                                <Text style={{ fontSize: 12, color: theme.colors.textMuted, fontWeight: '500', marginTop: 3 }}>Permission denied or GPS off</Text>
                            </View>
                            <TouchableOpacity onPress={autoDetect} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                                <Ionicons name="refresh" size={20} color={theme.colors.primary} />
                            </TouchableOpacity>
                        </>
                    ) : (
                        <>
                            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: statusColor + '20', alignItems: 'center', justifyContent: 'center' }}>
                                <Ionicons name={statusIcon} size={24} color={statusColor} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary, lineHeight: 20 }} numberOfLines={2}>{locationText || 'No location detected'}</Text>
                                {isServiceable === true && <Text style={{ fontSize: 12, color: theme.colors.success, fontWeight: '700', marginTop: 3 }}>✓ Area is serviceable</Text>}
                                {isServiceable === false && <Text style={{ fontSize: 12, color: theme.colors.error, fontWeight: '700', marginTop: 3 }}>✗ Not serviceable yet</Text>}
                            </View>
                        </>
                    )}
                </View>
            </View>

            {moved && !loading && !locationUnavailable && (
                <TouchableOpacity onPress={autoDetect} activeOpacity={0.85} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, borderWidth: 1.5, borderColor: theme.colors.primary + '55', backgroundColor: theme.colors.primary + (isDark ? '18' : '0D'), marginTop: -6, marginBottom: 16 }}>
                    <Ionicons name="navigate" size={20} color={theme.colors.primary} />
                    <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.textPrimary }}>You've moved since you opened the app</Text>
                        <Text style={{ fontSize: 12, color: theme.colors.textMuted, fontWeight: '500', marginTop: 2 }}>Tap to use your current location</Text>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: theme.colors.primary }}>Update</Text>
                </TouchableOpacity>
            )}

            {locationUnavailable && (
                <View style={{ gap: 10, marginBottom: 20 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                        <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
                        <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: theme.colors.textMuted, textTransform: 'uppercase' }}>Select location manually</Text>
                        <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
                    </View>
                    <TouchableOpacity onPress={() => setShowManualSearch(true)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: theme.colors.primary, borderRadius: 16, paddingVertical: 15, paddingHorizontal: 18, backgroundColor: theme.colors.primary + (isDark ? '18' : '0D') }}>
                        <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: theme.colors.primary + '25', alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="search-outline" size={18} color={theme.colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.primary }}>Search by name</Text>
                            <Text style={{ fontSize: 12, color: theme.colors.textMuted, fontWeight: '500', marginTop: 2 }}>Type area, street or landmark</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setMapVisible(true)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: theme.colors.border, borderRadius: 16, paddingVertical: 15, paddingHorizontal: 18, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF' }}>
                        <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: theme.colors.border + '88', alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="map-outline" size={18} color={theme.colors.textSecondary} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary }}>Choose on Map</Text>
                            <Text style={{ fontSize: 12, color: theme.colors.textMuted, fontWeight: '500', marginTop: 2 }}>Drag and pin your exact spot</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={theme.colors.textMuted} />
                    </TouchableOpacity>
                </View>
            )}

            {showManualSearch && (
                <View style={{ borderRadius: 20, borderWidth: 1.5, borderColor: theme.colors.primary + '44', backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', marginBottom: 16, overflow: 'hidden' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: theme.colors.textPrimary, letterSpacing: 0.2 }}>Search Location</Text>
                        <TouchableOpacity onPress={() => { setShowManualSearch(false); setManualQuery(''); setManualResults([]); }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                            <Ionicons name="close" size={18} color={theme.colors.textMuted} />
                        </TouchableOpacity>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: manualResults.length > 0 ? 1 : 0, borderBottomColor: theme.colors.border }}>
                        <Ionicons name="search" size={16} color={theme.colors.textMuted} />
                        <TextInput value={manualQuery} onChangeText={handleManualQueryChange} placeholder="Type area, street or landmark…" placeholderTextColor={theme.colors.textMuted} autoFocus style={{ flex: 1, fontSize: 14, color: theme.colors.textPrimary, fontWeight: '500', paddingVertical: Platform.OS === 'ios' ? 4 : 0 }} />
                        {manualSearchLoading && <ActivityIndicator size="small" color={theme.colors.primary} />}
                        {manualQuery.length > 0 && !manualSearchLoading && <TouchableOpacity onPress={() => { setManualQuery(''); setManualResults([]); }}><Ionicons name="close-circle" size={16} color={theme.colors.textMuted} /></TouchableOpacity>}
                    </View>
                    {manualResults.length > 0 && (
                        <View>
                            {manualResults.map((r, i) => (
                                <TouchableOpacity key={i} onPress={() => handleManualSelect(r)} activeOpacity={0.75} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 13, borderBottomWidth: i < manualResults.length - 1 ? 1 : 0, borderBottomColor: theme.colors.border }}>
                                    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.colors.primary + '18', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                        <Ionicons name="location-outline" size={15} color={theme.colors.primary} />
                                    </View>
                                    <Text style={{ flex: 1, fontSize: 13, color: theme.colors.textPrimary, fontWeight: '500', lineHeight: 18 }} numberOfLines={2}>{r.label}</Text>
                                    <Ionicons name="chevron-forward" size={14} color={theme.colors.textMuted} />
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}
                    {manualQuery.length > 2 && manualResults.length === 0 && !manualSearchLoading && (
                        <View style={{ alignItems: 'center', paddingVertical: 20, gap: 6 }}>
                            <Ionicons name="search-outline" size={28} color={theme.colors.textMuted} />
                            <Text style={{ fontSize: 13, color: theme.colors.textMuted, fontWeight: '500' }}>No results found</Text>
                            <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>Try a different area or landmark</Text>
                        </View>
                    )}
                </View>
            )}

            {!locationUnavailable && (
                <TouchableOpacity onPress={() => setMapVisible(true)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderColor: theme.colors.primary, borderRadius: 16, paddingVertical: 14, marginBottom: 24, backgroundColor: theme.colors.primary + (isDark ? '18' : '0D') }}>
                    <Ionicons name="map-outline" size={18} color={theme.colors.primary} />
                    <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.primary }}>{locationText ? 'Change on Map' : 'Select on Map'}</Text>
                </TouchableOpacity>
            )}

            {!locationUnavailable && (
                <TouchableOpacity onPress={onNext} disabled={!isServiceable} activeOpacity={0.85} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: theme.colors.primary, paddingVertical: 17, borderRadius: 18, opacity: isServiceable ? 1 : 0.35 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#1a1a1a' }}>Confirm Location</Text>
                    <Ionicons name="arrow-forward" size={18} color="#1a1a1a" />
                </TouchableOpacity>
            )}

            <Modal visible={mapVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleCloseMap} statusBarTranslucent>
                <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
                <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
                    <View style={{ paddingTop: Platform.OS === 'ios' ? 54 : (StatusBar.currentHeight || 0) + 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', borderBottomWidth: 1, borderBottomColor: theme.colors.border, zIndex: 10 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                            <TouchableOpacity onPress={handleCloseMap} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}><Ionicons name="arrow-back" size={22} color={theme.colors.textPrimary} /></TouchableOpacity>
                            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary }}>Select Location</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? theme.colors.surfaceHigh : theme.colors.background, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1.5, borderColor: theme.colors.border, gap: 8 }}>
                            <Ionicons name="search" size={16} color={theme.colors.textMuted} />
                            <TextInput value={searchQuery} onChangeText={handleSearchChange} placeholder="Search area, street, landmark…" placeholderTextColor={theme.colors.textMuted} style={{ flex: 1, fontSize: 14, color: theme.colors.textPrimary, fontWeight: '500' }} autoCorrect={false} returnKeyType="search" />
                            {searchLoading && <ActivityIndicator size="small" color={theme.colors.primary} />}
                            {searchQuery.length > 0 && !searchLoading && <TouchableOpacity onPress={() => { setSearchQuery(''); setSearchResults([]); }}><Ionicons name="close-circle" size={16} color={theme.colors.textMuted} /></TouchableOpacity>}
                        </View>
                        {searchResults.length > 0 && (
                            <View style={{ position: 'absolute', top: Platform.OS === 'ios' ? 130 : (StatusBar.currentHeight || 0) + 96, left: 16, right: 16, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', borderRadius: 14, borderWidth: 1.5, borderColor: theme.colors.border, zIndex: 20, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 8, elevation: 8 }}>
                                {searchResults.map((r, i) => (
                                    <TouchableOpacity key={i} onPress={() => handleSearchSelect(r)} activeOpacity={0.75} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: i < searchResults.length - 1 ? 1 : 0, borderBottomColor: theme.colors.border }}>
                                        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: theme.colors.primary + '18', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="location-outline" size={14} color={theme.colors.primary} /></View>
                                        <Text style={{ flex: 1, fontSize: 13, color: theme.colors.textPrimary, fontWeight: '500' }} numberOfLines={2}>{r.label}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        )}
                    </View>
                    <View style={{ flex: 1 }}>
                        <MapView style={{ flex: 1 }} provider={PROVIDER_GOOGLE} region={mapRegion} onRegionChangeComplete={handleRegionChangeComplete} showsUserLocation showsMyLocationButton={false} zoomControlEnabled zoomEnabled scrollEnabled rotateEnabled pitchEnabled />
                        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                            <View style={{ alignItems: 'center', marginBottom: 48 }}>
                                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 6, elevation: 8 }}><Ionicons name="location" size={22} color="#1a1a1a" /></View>
                                <View style={{ width: 2, height: 10, backgroundColor: theme.colors.primary }} />
                                <View style={{ width: 8, height: 4, borderRadius: 4, backgroundColor: '#00000030' }} />
                            </View>
                        </View>
                        <TouchableOpacity onPress={autoDetect} style={{ position: 'absolute', bottom: 160, right: 16, width: 46, height: 46, borderRadius: 23, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: theme.colors.border, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 4, elevation: 4 }}>
                            <Ionicons name="navigate" size={20} color={theme.colors.primary} />
                        </TouchableOpacity>
                    </View>
                    <View style={{ backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderTopColor: theme.colors.border, padding: 20, paddingBottom: Platform.OS === 'ios' ? 36 : 20, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 12, elevation: 8 }}>
                        {checking ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}><ActivityIndicator size="small" color={theme.colors.primary} /><Text style={{ fontSize: 13, color: theme.colors.textMuted, fontWeight: '500' }}>Checking serviceability…</Text></View>
                        ) : isServiceable === null ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}><ActivityIndicator size="small" color={theme.colors.textMuted} /><Text style={{ fontSize: 13, color: theme.colors.textMuted, fontWeight: '500' }}>Move the map to select location…</Text></View>
                        ) : (
                            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 16 }}>
                                <Ionicons name={isServiceable ? 'checkmark-circle' : 'close-circle'} size={18} color={isServiceable ? theme.colors.success : theme.colors.error} style={{ marginTop: 1 }} />
                                <View style={{ flex: 1 }}>
                                    <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginBottom: 3, textTransform: 'uppercase', color: isServiceable ? theme.colors.success : theme.colors.error }}>{isServiceable ? '✓ Area is serviceable' : '✗ Not serviceable yet'}</Text>
                                    <Text style={{ fontSize: 14, fontWeight: '600', color: theme.colors.textPrimary, lineHeight: 20 }} numberOfLines={2}>{locationText || 'Move the map to select a location'}</Text>
                                </View>
                            </View>
                        )}
                        <TouchableOpacity onPress={handleConfirmMapLocation} disabled={checking || !pinCoords || isServiceable === null || isServiceable === false} activeOpacity={0.85} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: theme.colors.primary, paddingVertical: 16, borderRadius: 16, opacity: (checking || !pinCoords || isServiceable === null || isServiceable === false) ? 0.4 : 1 }}>
                            <Text style={{ fontSize: 15, fontWeight: '800', color: '#1a1a1a' }}>Confirm This Location</Text>
                            <Ionicons name="checkmark-circle" size={18} color="#1a1a1a" />
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

// ─── Bike step (unchanged) ───────────────────────────────────────────────────
function BikeStep({ theme, isDark, bikes, selectedBikeId, onSavedBikeSelect, brand, setBrand, model, setModel, customModel, setCustomModel, cc, setCc, selectedBrand, setSelectedBrand, setSelectedBikeId, bsStandard, setBsStandard, ccError }) {
    const [brandList, setBrandList] = useState([]);
    const [modelList, setModelList] = useState([]);
    const [loadingBrands, setLoadingBrands] = useState(false);
    const [loadingModels, setLoadingModels] = useState(false);

    useEffect(() => {
        const fetchBrands = async () => {
            try {
                setLoadingBrands(true);
                const response = await axiosClient.get('/api/admin/brands/getbrands');
                setBrandList(response.data || []);
            } catch (error) { console.error('Failed to fetch brands:', error); }
            finally { setLoadingBrands(false); }
        };
        fetchBrands();
    }, []);

    useEffect(() => {
        if (!selectedBrand?._id) { setModelList([]); return; }
        const fetchModels = async () => {
            try {
                setLoadingModels(true);
                const response = await axiosClient.get('/api/admin/brands/getmodels', { params: { brandId: selectedBrand._id } });
                setModelList(response.data || []);
            } catch (error) { console.error('Failed to fetch models:', error); setModelList([]); }
            finally { setLoadingModels(false); }
        };
        fetchModels();
    }, [selectedBrand]);

    const handleBrandSelect = (b) => {
        if (selectedBrand?._id === b._id) return;
        setSelectedBrand(b); setBrand(b.brandName); setModel(''); setCustomModel(''); setSelectedBikeId(null);
    };

    const handleModelSelect = (m) => { setModel(m.name); setCustomModel(''); setSelectedBikeId(null); };
    const isOtherModel = model === 'Other';

    return (
        <View>
            {bikes.length > 0 && (
                <View style={{ marginBottom: 22 }}>
                    <Text style={[labelStyle(theme), { marginBottom: 12 }]}>Quick Select</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        {bikes.map((bike) => (
                            <SavedBikeCard key={bike._id} bike={bike} selected={selectedBikeId === bike._id} onPress={() => onSavedBikeSelect(bike, brandList)} theme={theme} isDark={isDark} />
                        ))}
                    </ScrollView>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 20, marginBottom: 4 }}>
                        <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
                        <Text style={{ fontSize: 12, color: theme.colors.textMuted, fontWeight: '600' }}>OR SELECT MANUALLY</Text>
                        <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
                    </View>
                </View>
            )}

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <Text style={labelStyle(theme)}>Brand</Text>
                {loadingBrands && <ActivityIndicator size="small" color={theme.colors.primary} />}
            </View>
            {loadingBrands ? (
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20 }}>
                    {[80, 60, 100, 70].map((w, i) => <View key={i} style={{ width: w, height: 38, borderRadius: 50, backgroundColor: isDark ? theme.colors.surfaceHigh : theme.colors.surfaceLow }} />)}
                </View>
            ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 20 }}>
                    {brandList.map((b) => <Pill key={b._id} label={b.brandName} selected={selectedBrand?._id === b._id} onPress={() => handleBrandSelect(b)} theme={theme} isDark={isDark} />)}
                    {brandList.length === 0 && !loadingBrands && <Text style={{ fontSize: 13, color: theme.colors.textMuted }}>No brands available.</Text>}
                </View>
            )}

            {selectedBrand && (
                <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                        <Text style={labelStyle(theme)}>Model</Text>
                        {loadingModels && <ActivityIndicator size="small" color={theme.colors.primary} />}
                    </View>
                    {loadingModels ? (
                        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20 }}>
                            {[90, 70, 110, 65].map((w, i) => <View key={i} style={{ width: w, height: 38, borderRadius: 50, backgroundColor: isDark ? theme.colors.surfaceHigh : theme.colors.surfaceLow }} />)}
                        </View>
                    ) : (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 20 }}>
                            {modelList.map((m) => <Pill key={m._id || m.name} label={m.name} selected={model === m.name} onPress={() => handleModelSelect(m)} theme={theme} isDark={isDark} />)}
                            <Pill label="Other" selected={model === 'Other'} onPress={() => { setModel('Other'); setCustomModel(''); setSelectedBikeId(null); }} theme={theme} isDark={isDark} />
                            {modelList.length === 0 && !loadingModels && <Text style={{ fontSize: 13, color: theme.colors.textMuted, marginBottom: 8 }}>No models found for this brand.</Text>}
                        </View>
                    )}
                </>
            )}

            {isOtherModel && (
                <View style={{ marginBottom: 16 }}>
                    <Text style={[labelStyle(theme), { marginBottom: 8 }]}>Specify Model <Text style={{ color: theme.colors.error }}>*</Text></Text>
                    <StyledInput value={customModel} onChangeText={setCustomModel} placeholder="Enter model name" theme={theme} isDark={isDark} />
                </View>
            )}

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Text style={labelStyle(theme)}>Engine CC</Text>
                <Text style={{ fontSize: 12, color: theme.colors.error, fontWeight: '700' }}>*</Text>
                <Text style={{ fontSize: 11, color: theme.colors.textMuted, fontWeight: '500' }}>(required)</Text>
            </View>
            <StyledInput
                value={cc}
                onChangeText={setCc}
                placeholder="e.g. 150, 200, 350"
                keyboardType="numeric"
                theme={theme}
                isDark={isDark}
                icon="speedometer-outline"
                hasError={ccError}
            />
            {ccError && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                    <Ionicons name="alert-circle-outline" size={14} color={theme.colors.error} />
                    <Text style={{ fontSize: 12, color: theme.colors.error, fontWeight: '600' }}>
                        Engine CC is required to proceed
                    </Text>
                </View>
            )}

            <Text style={[labelStyle(theme), { marginBottom: 8, marginTop: 16 }]}>
                BS Standard{' '}
                <Text style={{ color: theme.colors.textMuted, fontWeight: '500', textTransform: 'none' }}>(optional)</Text>
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {BS_STANDARDS.map((item) => (
                    <Pill key={item.value} label={item.label} selected={bsStandard === item.value} onPress={() => setBsStandard(item.value)} theme={theme} isDark={isDark} />
                ))}
            </View>
        </View>
    );
}

// ─── Summary row ──────────────────────────────────────────────────────────────
function SummaryRow({ icon, label, value, theme, isMCI }) {
    if (!value) return null;
    return (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <View style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: theme.colors.primary + '18', alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
                {isMCI ? <MaterialCommunityIcons name={icon} size={14} color={theme.colors.primary} /> : <Ionicons name={icon} size={14} color={theme.colors.primary} />}
            </View>
            <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Text>
                <Text style={{ fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary, marginTop: 2 }} numberOfLines={2}>{value}</Text>
            </View>
        </View>
    );
}

// ─── Main Form (updated schedule step) ───────────────────────────────────────
export default function NewOrderForm({ onSubmit, onCancel, initialServiceType = 'Schedule Repair', initialSelectedServiceId = null, availabilityRefreshKey = 0, }) {
    const mode = useSelector((s) => s.theme.mode);
    const theme = mode === 'dark' ? DarkTheme : LightTheme;
    const isDark = mode === 'dark';
    const user = useSelector((s) => s.auth.user);
    const { bikes } = useBike();

    const [step, setStep] = useState(0);
    const [alert, setAlert] = useState(null);

    // Emergency Repair is only offered inside the admin's service hours (and never while
    // closed). Unknown status (still loading / offline) is treated as available.
    const { status: shopStatus } = useShopStatus();
    const emergencyAvailable = shopStatus?.emergencyAvailable !== false;
    const hoursLabel = shopStatus?.serviceHours?.enabled
        ? `${shopStatus.serviceHours.openLabel} – ${shopStatus.serviceHours.closeLabel}`
        : null;
    const emergencyBlockedMsg = hoursLabel
        ? `Emergency repairs are available between ${hoursLabel}. You can still book a Schedule Repair.`
        : 'Emergency repairs are not available right now. You can still book a Schedule Repair.';
    const [ccError, setCcError] = useState(false);
    const slideAnim = useRef(new Animated.Value(0)).current;
    const fadeAnim = useRef(new Animated.Value(1)).current;
    const [selectedBrand, setSelectedBrand] = useState(null);

    // Location
    const [locationText, setLocationText] = useState('');
    const [coords, setCoords] = useState(null);
    const [isServiceable, setIsServiceable] = useState(null);
    const [city, setCity] = useState('');
    const [distanceFromCenter, setDistanceFromCenter] = useState(null);

    // Contact
    const [name, setName] = useState(user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '');
    const [contact, setContact] = useState(user?.phone || '');

    // Bike
    const [selectedBikeId, setSelectedBikeId] = useState(null);
    const [brand, setBrand] = useState('');
    const [model, setModel] = useState('');
    const [customModel, setCustomModel] = useState('');
    const [cc, setCc] = useState('');
    const [bsStandard, setBsStandard] = useState('');

    // Service
    const [selectedServices, setSelectedServices] = useState(
        initialSelectedServiceId ? [initialSelectedServiceId] : []
    );
    const [otherServiceText, setOtherServiceText] = useState('');
    const [preferredDate, setPreferredDate] = useState('');
    const [preferredTime, setPreferredTime] = useState('');
    const [availabilityError, setAvailabilityError] = useState(null);
    const [unavailableDates, setUnavailableDates] = useState({});
    const [checkingDate, setCheckingDate] = useState(null);
    const [issue, setIssue] = useState('');
    const [serviceType, setServiceType] = useState(initialServiceType);

    const isEmergency = serviceType === 'Emergency Repair';      // as soon as possible: no date or time slot

    // Coupon (optional, review step) — the code is only ever included in the
    // booking payload once verified, since the backend rejects the entire
    // booking if an unverified/invalid code is sent.
    const { verifying: couponVerifying, verifyCoupon } = useCoupon();
    const [couponCode, setCouponCode] = useState('');
    const [appliedCoupon, setAppliedCoupon] = useState(null); // verified coupon summary
    const [couponError, setCouponError] = useState(null);

    // Service prices for the chosen bike (admin-managed, per brand + model), fetched live.
    const pricing = useServicePricing({ brand, model });
    const bikeLabel = `${brand} ${model}`.trim();

    // selectedServices holds Service _ids while a priced list is shown, and the generic ids
    // ('general_service', 'other', …) otherwise. Re-map it whenever the list for the bike changes
    // (bike changed, or the dashboard pre-selected a generic service such as 'oil_change').
    useEffect(() => {
        if (!pricing.ready) return;
        setSelectedServices((prev) => {
            const next = [];
            const push = (id) => { if (!next.includes(id)) next.push(id); };
            if (pricing.services.length > 0) {
                const ids = new Set(pricing.services.map((svc) => svc._id));
                prev.forEach((id) => {
                    if (id === 'other' || ids.has(id)) { push(id); return; }
                    if (STATIC_SERVICE_IDS.includes(id)) {
                        const label = getServiceLabel(id).trim().toLowerCase();
                        const match = pricing.services.find((svc) => svc.name.trim().toLowerCase() === label);
                        if (match) push(match._id);
                    }
                });
            } else {
                prev.forEach((id) => { if (id === 'other' || STATIC_SERVICE_IDS.includes(id)) push(id); });
            }
            const unchanged = next.length === prev.length && next.every((id, i) => id === prev[i]);
            return unchanged ? prev : next;
        });
    }, [pricing.ready, pricing.services]);

    const pickedPriced = selectedServices
        .map((id) => pricing.services.find((svc) => svc._id === id))
        .filter(Boolean);
    const estimatedTotal = pickedPriced.reduce((sum, svc) => sum + (Number(svc.price) || 0), 0);
    const serviceName = (id) => {
        if (id === 'other') return otherServiceText.trim();
        return pricing.services.find((svc) => svc._id === id)?.name || getServiceLabel(id);
    };

    const checkDate = useCallback(async (date) => {
        setCheckingDate(date);
        setAvailabilityError(null);
        try {
            const result = await checkBookingAvailability(date);
            if (!result.available) {
                setUnavailableDates((prev) => ({ ...prev, [date]: result }));
                setAvailabilityError(result);
                return false;
            }
            setUnavailableDates((prev) => {
                const next = { ...prev };
                delete next[date];
                return next;
            });
            return true;
        } catch (err) {
            if (isBookingPolicyError(err)) {
                setUnavailableDates((prev) => ({ ...prev, [date]: err.response.data }));
                setAvailabilityError(err.response.data);
                return false;
            }
            return true;
        } finally {
            setCheckingDate(null);
        }
    }, []);

    const handleDateSelect = useCallback(async (date) => {
        setPreferredDate(date);
        setPreferredTime('');
        await checkDate(date);
    }, [checkDate]);

    useEffect(() => {
        if (availabilityRefreshKey && preferredDate) checkDate(preferredDate);
    }, [availabilityRefreshKey, preferredDate, checkDate]);

    // Clear CC error when user types
    useEffect(() => { if (cc.trim()) setCcError(false); }, [cc]);

    // ─── Time slots: the admin-managed list for the chosen date (with live availability) ──
    const {
        slots: timeSlots,
        loading: slotsLoading,
        error: slotsError,
        reload: reloadSlots,
    } = useBookingSlots(preferredDate, { refreshKey: availabilityRefreshKey });

    // ─── NEW: Auto‑set emergency if selected time is within next hour on today ──
    const handleTimeSelect = useCallback((timeValue) => {
        setPreferredTime(timeValue);
        if (!preferredDate) return;
        const isToday = new Date().toDateString() === new Date(preferredDate).toDateString();
        if (isToday && isWithinNextHour(preferredDate, timeValue) && emergencyAvailable) {
            if (serviceType !== 'Emergency Repair') {
                setServiceType('Emergency Repair');
                // Optional: Show a subtle alert to inform the user
                setAlert({
                    type: 'info',
                    message: 'Selected time is within the next hour. Service type changed to Emergency Repair.'
                });
                setTimeout(() => setAlert(null), 3000);
            }
        }
    }, [preferredDate, serviceType, emergencyAvailable]);

    // If Emergency becomes unavailable (outside hours / shop closed while the form is open),
    // fall back to Schedule Repair and tell the user why.
    useEffect(() => {
        if (!emergencyAvailable && serviceType === 'Emergency Repair') {
            setServiceType('Schedule Repair');
            setAlert({ type: 'info', message: emergencyBlockedMsg });
            setTimeout(() => setAlert(null), 4500);
        }
    }, [emergencyAvailable, serviceType, emergencyBlockedMsg]);

    // If the chosen slot stops being bookable (it filled up, or the admin changed the slots
    // while the form was open), clear it so the customer picks a valid one.
    useEffect(() => {
        if (isEmergency || !preferredDate || !preferredTime || slotsLoading || slotsError) return;
        const stillBookable = timeSlots.some((slot) => slot.value === preferredTime && slot.available);
        if (!stillBookable) {
            setPreferredTime('');
            setAlert({ type: 'warning', message: 'Selected time is no longer available. Please choose a new time slot.' });
            setTimeout(() => setAlert(null), 3000);
        }
    }, [isEmergency, preferredDate, preferredTime, timeSlots, slotsLoading, slotsError]);

    const animateToNext = useCallback(() => {
        Animated.timing(fadeAnim, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
            slideAnim.setValue(40);
            Animated.parallel([
                Animated.spring(slideAnim, { toValue: 0, speed: 20, bounciness: 5, useNativeDriver: true }),
                Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
            ]).start();
        });
    }, []);

    const animateToPrev = useCallback(() => {
        Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }).start(() => {
            slideAnim.setValue(-40);
            Animated.parallel([
                Animated.spring(slideAnim, { toValue: 0, speed: 20, bounciness: 5, useNativeDriver: true }),
                Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
            ]).start();
        });
    }, []);

    const goNext = useCallback(() => { animateToNext(); setStep((s) => Math.min(s + 1, STEPS.length - 1)); }, [animateToNext]);
    const goPrev = useCallback(() => { animateToPrev(); setStep((s) => Math.max(s - 1, 0)); }, [animateToPrev]);

    const handleSavedBikeSelect = (bike, brandList) => {
        if (selectedBikeId === bike._id) {
            setSelectedBikeId(null); setBrand(''); setModel(''); setCc(''); setBsStandard(''); setSelectedBrand(null);
        } else {
            setSelectedBikeId(bike._id); setBrand(bike.brand || ''); setModel(bike.model || '');
            setCc(bike.cc ? String(bike.cc) : '');
            const bsValue = bike.bs ? bike.bs.toUpperCase() : '';
            setBsStandard(bsValue);
            const matched = brandList.find((b) => b.brandName.toLowerCase() === (bike.brand || '').toLowerCase());
            setSelectedBrand(matched || null);
        }
    };

    const validateStep = () => {
        if (step === 1) {
            if (!name.trim()) return 'Please enter your name.';
            if (!contact.trim() || contact.replace(/\D/g, '').length < 10) return 'Please enter a valid 10-digit number.';
        }
        if (step === 2) {
            if (!brand) return 'Please select a bike brand.';
            if (!model) return 'Please select a bike model.';
            if (model === 'Other' && !customModel.trim()) return 'Please specify the model name.';
            if (!cc.trim() || isNaN(Number(cc)) || Number(cc) <= 0) {
                setCcError(true);
                return 'Engine CC is required. Please enter a valid value.';
            }
        }
        if (step === 3) {
            if (selectedServices.length === 0) return 'Please select at least one service.';
            if (selectedServices.includes('other') && !otherServiceText.trim()) return 'Please describe the service you need.';
        }
        if (step === 4) {
            if (!isEmergency && !preferredDate) return 'Please select a date.';
            if (!isEmergency && !preferredTime) return 'Please select a time slot.';
        }
        if (step === 0 && !city) {
            if (!coords) return 'Please select your location.';
        }
        return null;
    };

    const handleNext = () => {
        const err = validateStep();
        if (err) { setAlert({ type: 'error', message: err }); return; }
        if (step === STEPS.length - 1) { handleSubmit(); return; }
        goNext();
    };

    // ─── Coupon verify (review step) ────────────────────────────────────────
    const handleVerifyCoupon = async () => {
        const trimmed = couponCode.trim();
        if (!trimmed) return;
        setCouponError(null);
        setAppliedCoupon(null);
        try {
            const res = await verifyCoupon({ code: trimmed, serviceType });
            setAppliedCoupon(res.coupon);
        } catch (err) {
            setCouponError(err.message);
        }
    };

    const handleRemoveCoupon = () => {
        setAppliedCoupon(null);
        setCouponCode('');
        setCouponError(null);
    };

    const handleSubmit = async () => {
        if (!coords) { setAlert({ type: 'error', message: 'Location is required.' }); return; }
        if (!city) { setAlert({ type: 'error', message: 'Could not determine city from location. Please try again.' }); return; }
        if (checkingDate) return;

        const bookingDate = isEmergency ? todayYmd() : preferredDate;
        const available = await checkDate(bookingDate);
        if (!available) {
            setStep(4);
            return;
        }

        const finalModel = model === 'Other' ? customModel.trim() : model;
        const finalServices = selectedServices.map(serviceName).filter(Boolean);
        const payload = {
            name: name.trim(),
            email: user?.email || '',
            contactNo: contact.trim(),
            city: city.toUpperCase(),
            address: locationText,
            userLocation: { type: "Point", coordinates: [coords.longitude, coords.latitude] },
            location: { latitude: coords.latitude, longitude: coords.longitude },
            isWithinServiceArea: isServiceable || false,
            distanceFromCenter: distanceFromCenter,
            selectedBrand: brand,
            selectedModel: finalModel,
            modelName: finalModel,
            cc: cc,
            bs: bsStandard,
            services: finalServices,
            // Only the ids go up — the server looks the prices up itself and stores the estimate.
            serviceIds: pickedPriced.map((svc) => svc._id),
            serviceType: serviceType,
            otherService: selectedServices.includes('other') ? otherServiceText.trim() : '',
            preferredDate: bookingDate,
            preferredTime: isEmergency ? '' : preferredTime,
            issues: issue.trim(),
            userId: user?._id,
            // Only ever included once verified — an invalid/unverified code
            // would cause the backend to reject the whole booking.
            ...(appliedCoupon ? { coupon: appliedCoupon.code } : {}),
        };
        try {
            await onSubmit(payload);
        } catch (err) {
            if (isSlotError(err)) {
                // Someone else took the last place, or the admin changed the slots meanwhile.
                setPreferredTime('');
                reloadSlots();
                setAlert({ type: 'error', message: getSlotErrorMessage(err) });
                setStep(4);
                return;
            }
            if (isBookingPolicyError(err)) {
                setAvailabilityError(err.response.data);
                setUnavailableDates((prev) => ({ ...prev, [bookingDate]: err.response.data }));
                setStep(4);
                return;
            }
            throw err;
        }
    };

    const currentStep = STEPS[step];
    const isLastStep = step === STEPS.length - 1;
    const dateUnavailable = step === 4 && !isEmergency && !!preferredDate && (
        !!unavailableDates[preferredDate] || checkingDate === preferredDate
    );

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView
                style={{ flex: 1, backgroundColor: theme.colors.background }}
                contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 100 }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
            >
                <ProgressBar step={step} total={STEPS.length} theme={theme} />

                {/* Service Type Toggle */}
                <View style={{
                    flexDirection: 'row',
                    backgroundColor: isDark ? theme.colors.surfaceLow : '#F5F0E8',
                    borderRadius: 16, padding: 4, marginBottom: 24,
                    borderWidth: 1.5,
                    borderColor: serviceType === 'Emergency Repair' ? '#FF6B6B44' : theme.colors.border,
                }}>
                    {['Schedule Repair', 'Emergency Repair'].map((type) => {
                        const isActive = serviceType === type;
                        const isEmergency = type === 'Emergency Repair';
                        const activeColor = isEmergency ? '#FF6B6B' : theme.colors.primary;
                        return (
                            <TouchableOpacity
                                key={type}
                                onPress={() => {
                                    if (isEmergency && !emergencyAvailable) {
                                        setAlert({ type: 'warning', message: emergencyBlockedMsg });
                                        setTimeout(() => setAlert(null), 4500);
                                        return;
                                    }
                                    setServiceType(type);
                                }}
                                activeOpacity={0.8}
                                style={{
                                    opacity: isEmergency && !emergencyAvailable ? 0.45 : 1,
                                    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
                                    gap: 6, paddingVertical: 11, borderRadius: 12,
                                    backgroundColor: isActive ? (isDark ? activeColor + '22' : activeColor + '18') : 'transparent',
                                    borderWidth: isActive ? 1.5 : 0,
                                    borderColor: isActive ? activeColor : 'transparent',
                                }}
                            >
                                <MaterialCommunityIcons name={isEmergency ? 'alert-octagon' : 'calendar-clock'} size={15} color={isActive ? activeColor : theme.colors.textMuted} />
                                <Text style={{ fontSize: 12, fontWeight: isActive ? '800' : '600', color: isActive ? activeColor : theme.colors.textMuted, letterSpacing: 0.3 }}>
                                    {isEmergency ? 'Emergency' : 'Schedule'}
                                </Text>
                                {isEmergency && !emergencyAvailable && (
                                    <Ionicons name="lock-closed" size={11} color={theme.colors.textMuted} />
                                )}
                            </TouchableOpacity>
                        );
                    })}
                </View>

                <View style={{ marginBottom: 24 }}>
                    <Text style={{ fontSize: 26, fontWeight: '900', color: theme.colors.textPrimary, letterSpacing: -0.3, lineHeight: 32 }}>{currentStep.title}</Text>
                    <Text style={{ fontSize: 14, color: theme.colors.textMuted, marginTop: 6, fontWeight: '500' }}>{currentStep.subtitle}</Text>
                </View>

                {alert && <Alert type={alert.type} message={alert.message} visible onDismiss={() => setAlert(null)} autoDismiss={3500} style={{ marginBottom: 16 }} />}

                <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
                    {step === 0 && (
                        <LocationStep
                            theme={theme} isDark={isDark}
                            locationText={locationText} setLocationText={setLocationText}
                            coords={coords} setCoords={setCoords}
                            isServiceable={isServiceable} setIsServiceable={setIsServiceable}
                            onCityChange={setCity}
                            onDistanceChange={setDistanceFromCenter}
                            onNext={goNext}
                        />
                    )}

                    {step === 1 && (
                        <View style={{ gap: 16 }}>
                            <View>
                                <Text style={[labelStyle(theme), { marginBottom: 8 }]}>Your Name</Text>
                                <StyledInput value={name} onChangeText={setName} placeholder="Full name" theme={theme} isDark={isDark} icon="person-outline" />
                            </View>
                            <View>
                                <Text style={[labelStyle(theme), { marginBottom: 8 }]}>Mobile Number</Text>
                                <StyledInput value={contact} onChangeText={setContact} placeholder="10-digit number" keyboardType="phone-pad" theme={theme} isDark={isDark} icon="call-outline" prefix="+91" />
                            </View>
                        </View>
                    )}

                    {step === 2 && (
                        <BikeStep
                            theme={theme} isDark={isDark}
                            bikes={bikes}
                            selectedBikeId={selectedBikeId}
                            onSavedBikeSelect={handleSavedBikeSelect}
                            brand={brand} setBrand={setBrand}
                            model={model} setModel={setModel}
                            customModel={customModel} setCustomModel={setCustomModel}
                            cc={cc} setCc={setCc}
                            selectedBrand={selectedBrand}
                            setSelectedBrand={setSelectedBrand}
                            setSelectedBikeId={setSelectedBikeId}
                            bsStandard={bsStandard}
                            setBsStandard={setBsStandard}
                            ccError={ccError}
                        />
                    )}

                    {step === 3 && (
                        <ServiceStep
                            theme={theme} isDark={isDark}
                            bikeLabel={bikeLabel}
                            pricing={pricing}
                            selectedServices={selectedServices}
                            setSelectedServices={setSelectedServices}
                            otherServiceText={otherServiceText}
                            setOtherServiceText={setOtherServiceText}
                        />
                    )}

                    {step === 4 && isEmergency && (
                        <View style={{ padding: 18, borderRadius: 16, backgroundColor: '#FF6B6B14', borderWidth: 1, borderColor: '#FF6B6B55', flexDirection: 'row', gap: 12 }}>
                            <MaterialCommunityIcons name="alert-octagon" size={22} color="#FF6B6B" />
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>As soon as possible</Text>
                                <Text style={{ fontSize: 13, lineHeight: 19, color: theme.colors.textSecondary, marginTop: 4 }}>
                                    A mechanic comes today, as soon as one is free. No time slot is needed. To choose a day and time, switch to Schedule above.
                                </Text>
                                {availabilityError && (
                                    <Text style={{ color: theme.colors.error || '#D64545', fontSize: 12, fontWeight: '600', marginTop: 10 }}>{availabilityError.message}</Text>
                                )}
                            </View>
                        </View>
                    )}

                    {step === 4 && !isEmergency && (
                        <View>
                            <Text style={[labelStyle(theme), { marginBottom: 14 }]}>Choose a Date</Text>
                            <DateRow selectedDate={preferredDate} onSelect={handleDateSelect} unavailableDates={unavailableDates} checkingDate={checkingDate} theme={theme} isDark={isDark} />
                            {availabilityError && preferredDate && (
                                <Text style={{ color: theme.colors.error || '#D64545', fontSize: 12, fontWeight: '600', marginTop: 10 }}>
                                    {availabilityError.message}
                                </Text>
                            )}
                            <Text style={[labelStyle(theme), { marginTop: 24, marginBottom: 14 }]}>Choose a Time Slot</Text>
                            <TimeSlotPicker
                                theme={theme}
                                isDark={isDark}
                                hasDate={!!preferredDate}
                                slots={timeSlots}
                                loading={slotsLoading}
                                error={slotsError}
                                onRetry={reloadSlots}
                                selected={preferredTime}
                                onSelect={handleTimeSelect}
                                disabled={dateUnavailable}
                            />
                            {preferredDate && preferredTime && (
                                <View style={{ marginTop: 20, padding: 16, borderRadius: 16, backgroundColor: theme.colors.primary + '18', borderWidth: 1, borderColor: theme.colors.primary + '44', flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                    <Ionicons name="calendar-outline" size={20} color={theme.colors.primary} />
                                    <View>
                                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.primary }}>Scheduled for</Text>
                                        <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2, fontWeight: '500' }}>{preferredDate} at {preferredTime}</Text>
                                    </View>
                                </View>
                            )}
                        </View>
                    )}

                    {step === 5 && (
                        <View>
                            <View style={{ borderRadius: 20, overflow: 'hidden', borderWidth: 1.5, borderColor: theme.colors.border, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', marginBottom: 24 }}>
                                <View style={{ height: 4, backgroundColor: theme.colors.primary }} />
                                <View style={{ padding: 18, gap: 10 }}>
                                    <Text style={{ fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: theme.colors.textMuted, textTransform: 'uppercase', marginBottom: 4 }}>Summary</Text>
                                    <SummaryRow icon="location-outline" label="Location" value={locationText} theme={theme} />
                                    <SummaryRow icon="person-outline" label="Name" value={name} theme={theme} />
                                    <SummaryRow icon="motorbike" label="Bike" value={`${brand} ${model === 'Other' ? customModel : model}${cc ? ` · ${cc}cc` : ''}`} theme={theme} isMCI />
                                    <SummaryRow icon="car-sport-outline" label="BS Standard" value={bsStandard || 'Not specified'} theme={theme} />
                                    <SummaryRow
                                        icon="construct-outline"
                                        label="Service"
                                        value={selectedServices.map(id => serviceName(id) || 'Other').join(', ')}
                                        theme={theme}
                                    />
                                    {estimatedTotal > 0 && (
                                        <SummaryRow icon="cash-outline" label="Estimated Cost" value={`${formatINR(estimatedTotal)} (approx.)`} theme={theme} />
                                    )}
                                    <SummaryRow icon="calendar-outline" label="Schedule" value={isEmergency ? 'As soon as possible' : `${preferredDate} · ${preferredTime}`} theme={theme} />
                                    {estimatedTotal > 0 && (
                                        <Text style={{ fontSize: 11, lineHeight: 16, color: theme.colors.textMuted, marginTop: 2 }}>
                                            The estimated cost is not the final bill — it may increase or decrease depending on the repair.
                                        </Text>
                                    )}
                                </View>
                            </View>

                            {/* ── Coupon (optional) ─────────────────────────────────────── */}
                            <Text style={[labelStyle(theme), { marginBottom: 10 }]}>
                                Have a coupon?{' '}
                                <Text style={{ color: theme.colors.textMuted, fontWeight: '500', textTransform: 'none' }}>(optional)</Text>
                            </Text>
                            {appliedCoupon ? (
                                <View style={{
                                    flexDirection: 'row', alignItems: 'center', gap: 10,
                                    borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 24,
                                    borderColor: 'rgba(46,204,154,0.3)',
                                    backgroundColor: isDark ? '#1A2A1A' : '#E6F7EC',
                                }}>
                                    <MaterialCommunityIcons name="ticket-percent" size={20} color="#2ECC9A" />
                                    <View style={{ flex: 1 }}>
                                        <Text style={{ fontSize: 14, fontWeight: '800', color: theme.colors.textPrimary, letterSpacing: 0.5 }}>
                                            {appliedCoupon.code}
                                        </Text>
                                        <Text style={{ fontSize: 11, color: theme.colors.textMuted, marginTop: 2 }}>
                                            {appliedCoupon.discountType === 'percentage'
                                                ? `${appliedCoupon.discountValue}% off`
                                                : `₹${appliedCoupon.discountValue} off`}
                                            {' · will apply once your invoice is generated'}
                                        </Text>
                                    </View>
                                    <TouchableOpacity onPress={handleRemoveCoupon} style={{ padding: 4 }}>
                                        <MaterialCommunityIcons name="close-circle-outline" size={20} color={theme.colors.textMuted} />
                                    </TouchableOpacity>
                                </View>
                            ) : (
                                <View style={{ marginBottom: 8 }}>
                                    <View style={{
                                        flexDirection: 'row', alignItems: 'center', gap: 8,
                                        borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14,
                                        borderColor: theme.colors.border,
                                        backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF',
                                    }}>
                                        <MaterialCommunityIcons name="ticket-outline" size={18} color={theme.colors.textMuted} />
                                        <TextInput
                                            value={couponCode}
                                            onChangeText={(t) => { setCouponCode(t.toUpperCase()); setCouponError(null); }}
                                            placeholder="Enter coupon code"
                                            placeholderTextColor={theme.colors.textMuted}
                                            autoCapitalize="characters"
                                            autoCorrect={false}
                                            style={{ flex: 1, fontSize: 14, fontWeight: '600', paddingVertical: 14, letterSpacing: 0.5, color: theme.colors.textPrimary }}
                                        />
                                        <TouchableOpacity
                                            onPress={handleVerifyCoupon}
                                            disabled={couponVerifying || !couponCode.trim()}
                                            style={{ paddingHorizontal: 6, paddingVertical: 8, opacity: couponVerifying || !couponCode.trim() ? 0.5 : 1 }}
                                        >
                                            {couponVerifying ? (
                                                <ActivityIndicator size="small" color={theme.colors.primary} />
                                            ) : (
                                                <Text style={{ fontSize: 12, fontWeight: '800', color: theme.colors.primary, letterSpacing: 0.5 }}>Apply</Text>
                                            )}
                                        </TouchableOpacity>
                                    </View>
                                    {couponError && (
                                        <Text style={{ fontSize: 12, fontWeight: '600', color: '#FF6B6B', marginTop: 6 }}>
                                            {couponError}
                                        </Text>
                                    )}
                                </View>
                            )}
                            <View style={{ height: 14 }} />

                            <Text style={[labelStyle(theme), { marginBottom: 10 }]}>
                                Any specific issue?{' '}
                                <Text style={{ color: theme.colors.textMuted, fontWeight: '500', textTransform: 'none' }}>(optional)</Text>
                            </Text>
                            <StyledInput value={issue} onChangeText={setIssue} placeholder="e.g. Engine makes a weird noise, brakes are loose…" multiline numberOfLines={4} theme={theme} isDark={isDark} />
                        </View>
                    )}
                </Animated.View>

                {step > 0 && (
                    <View style={{ flexDirection: 'row', gap: 12, marginTop: 32 }}>
                        <TouchableOpacity onPress={goPrev} activeOpacity={0.8} style={{ width: 54, height: 54, borderRadius: 16, borderWidth: 1.5, borderColor: theme.colors.border, backgroundColor: isDark ? theme.colors.surfaceLow : '#FFF', alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="arrow-back" size={20} color={theme.colors.primary} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={handleNext} disabled={dateUnavailable} activeOpacity={0.85} style={{ flex: 1, height: 54, borderRadius: 16, backgroundColor: theme.colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: dateUnavailable ? 0.4 : 1 }}>
                            <Text style={{ fontSize: 15, fontWeight: '900', color: '#1a1a1a', letterSpacing: 0.2 }}>{isLastStep ? 'Book Service' : 'Continue'}</Text>
                            <Ionicons name={isLastStep ? 'checkmark-circle' : 'arrow-forward'} size={18} color="#1a1a1a" />
                        </TouchableOpacity>
                    </View>
                )}
            </ScrollView>
        </KeyboardAvoidingView>
    );
}