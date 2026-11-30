// components/common/RichText.js
// Renders a small subset of HTML (what the admin panel's description editor produces) as styled
// native text: paragraphs, headings, bold / italic / underline, bullet + numbered lists, quotes,
// links and line breaks. No WebView and no extra dependency.
//
//   <RichText html={svc.description} theme={theme} />
//   <RichText html={...} theme={theme} size={14} />
//
// Props:
//   html    string  — e.g. "<p>this is service description</p>"
//   theme   object  — LightTheme / DarkTheme (uses theme.colors.*)
//   size    number  — base font size (default 14)
//   color   string  — override body text colour
//   accent  string  — bullets, quote bar and link colour (default theme.colors.primary)

import React, { useMemo } from 'react';
import { View, Text, Linking } from 'react-native';
import { parseHtmlToBlocks } from '../../utils/htmlToBlocks';

const BULLETS = ['•', '◦', '▪'];
const HEADING_BUMP = { 1: 6, 2: 4, 3: 3, 4: 2, 5: 1, 6: 1 };

function Runs({ runs, base, accent, bold }) {
    return runs.map((r, i) => {
        const style = {};
        if (r.bold || bold) style.fontWeight = '800';
        if (r.italic) style.fontStyle = 'italic';
        const deco = [r.underline && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ');
        if (deco) style.textDecorationLine = deco;
        if (r.code) {
            style.fontFamily = 'monospace';
            style.backgroundColor = accent + '1F';
        }
        if (r.href) style.color = accent;
        return (
            <Text
                key={i}
                style={style}
                onPress={r.href ? () => Linking.openURL(r.href).catch(() => { }) : undefined}
            >
                {r.text}
            </Text>
        );
    });
}

export default function RichText({ html, theme, size = 14, color, accent, style }) {
    const blocks = useMemo(() => parseHtmlToBlocks(html), [html]);
    if (!blocks.length) return null;

    const c = theme.colors;
    const tint = accent || c.primary;
    const body = color || c.textSecondary;
    const lineHeight = Math.round(size * 1.55);

    return (
        <View style={[{ gap: Math.round(size * 0.6) }, style]}>
            {blocks.map((b, i) => {
                if (b.kind === 'hr') {
                    return <View key={i} style={{ height: 1, backgroundColor: c.border, marginVertical: 4 }} />;
                }

                const isHeading = b.kind === 'h';
                const fontSize = isHeading ? size + (HEADING_BUMP[b.level] || 1) : size;
                const textStyle = {
                    fontSize,
                    lineHeight: Math.round(fontSize * 1.5) || lineHeight,
                    color: isHeading ? c.textPrimary : body,
                    fontWeight: isHeading ? '800' : '400',
                };
                const content = (
                    <Text style={textStyle}>
                        <Runs runs={b.runs} accent={tint} bold={isHeading} />
                    </Text>
                );

                let node = content;
                if (b.kind === 'li') {
                    const marker = b.marker || BULLETS[b.depth % BULLETS.length];
                    node = (
                        <View style={{ flexDirection: 'row', paddingLeft: b.depth * 16 }}>
                            <Text
                                style={{
                                    width: b.marker ? 24 : 16,
                                    fontSize,
                                    lineHeight: textStyle.lineHeight,
                                    color: tint,
                                    fontWeight: '800',
                                }}
                            >
                                {marker}
                            </Text>
                            <View style={{ flex: 1 }}>{content}</View>
                        </View>
                    );
                }

                if (b.quote) {
                    node = (
                        <View
                            style={{
                                borderLeftWidth: 3,
                                borderLeftColor: tint,
                                backgroundColor: tint + '14',
                                paddingVertical: 8,
                                paddingHorizontal: 12,
                                borderRadius: 8,
                            }}
                        >
                            {node}
                        </View>
                    );
                }
                return <View key={i}>{node}</View>;
            })}
        </View>
    );
}
