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
