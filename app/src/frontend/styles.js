import { xcss } from '@forge/react';

export const cardStyle = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
});

export const stepStyle = xcss({
  paddingInlineStart: 'space.150',
  borderInlineStartColor: 'color.border.bold',
  borderInlineStartStyle: 'solid',
  borderInlineStartWidth: 'border.width.outline',
});

export const panelStyle = xcss({ paddingBlockStart: 'space.200' });

// Audit screen. Design tokens only.
export const tileStyle = xcss({
  padding: 'space.150',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  minWidth: '140px',
});
export const listStyle = xcss({ width: '32%', minWidth: '240px' });
export const detailStyle = xcss({
  flexGrow: 1,
  minWidth: '320px',
  width: '60%',
  padding: 'space.200',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
});
export const itemStyle = xcss({
  padding: 'space.100',
  borderRadius: 'border.radius',
  width: '100%',
  textAlign: 'start',
  backgroundColor: 'color.background.neutral.subtle',
  ':hover': { backgroundColor: 'color.background.neutral.subtle.hovered' },
});
export const itemSelectedStyle = xcss({
  padding: 'space.100',
  borderRadius: 'border.radius',
  width: '100%',
  textAlign: 'start',
  backgroundColor: 'color.background.selected',
});
// Provenance node: solid border = explicit Jira link or written reference, dashed = inferred from wording.
const node = (borderStyle) =>
  xcss({ padding: 'space.100', borderColor: 'color.border.bold', borderStyle, borderWidth: 'border.width', borderRadius: 'border.radius' });
export const nodeExplicitStyle = node('solid');
export const nodeInferredStyle = node('dashed');
export const calloutStyle = xcss({ padding: 'space.150', borderRadius: 'border.radius', backgroundColor: 'color.background.warning' });
export const neutralBoxStyle = xcss({ padding: 'space.150', borderRadius: 'border.radius', backgroundColor: 'color.background.neutral' });
// Meter segments and quantity bars.
const seg = (backgroundColor) => xcss({ width: '28px', height: '8px', borderRadius: 'border.radius', backgroundColor });
export const segOff = seg('color.background.neutral');
export const segOn = {
  confidence: seg('color.background.discovery.bold'),
  supported: seg('color.background.success.bold'),
  partial: seg('color.background.warning.bold'),
  low: seg('color.background.warning.bold'),
  contradicts: seg('color.background.danger.bold'),
};
export const barTrack = xcss({ width: '100%', height: '10px', borderRadius: 'border.radius', backgroundColor: 'color.background.neutral' });
// Styles are built once, in 5% steps, rather than per render.
const STEPS = Array.from({ length: 20 }, (_, i) => (i + 1) * 5);
const bars = (backgroundColor) => Object.fromEntries(STEPS.map((p) => [p, xcss({ width: `${p}%`, height: '10px', borderRadius: 'border.radius', backgroundColor })]));
const pick = (set) => (fraction) => set[Math.min(100, Math.max(5, Math.round((fraction * 100) / 5) * 5))];
export const barClaimed = pick(bars('color.background.neutral.bold'));
export const barMeasured = {
  supported: pick(bars('color.background.success.bold')),
  insufficient: pick(bars('color.background.warning.bold')),
  contradicted: pick(bars('color.background.danger.bold')),
};
