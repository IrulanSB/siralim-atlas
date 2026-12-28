import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ShortcutsOverlay } from './ShortcutsOverlay';
import { ContextMenu } from './ContextMenu';

describe('ShortcutsOverlay markup', () => {
  it('renders Global, Workbench, Pickers and Lists groups when open', () => {
    const html = renderToStaticMarkup(createElement(ShortcutsOverlay, { open: true, onClose: () => {} }));
    expect(html).toContain('Keyboard shortcuts');
    for (const id of ['global', 'builder', 'picker', 'list']) {
      expect(html).toContain(`data-shortcut-group="${id}"`);
    }
    expect(html).not.toContain('data-shortcut-group="codex"');
    expect(html).not.toContain('data-shortcut-group="replay"');
    expect(html).toContain('Alt+Enter');
    expect(html).toContain('F2');
    expect(html).toContain('Shift+F10');
    expect(html).not.toMatch(/\stitle="/);
  });
  it('renders nothing when closed', () => {
    expect(renderToStaticMarkup(createElement(ShortcutsOverlay, { open: false, onClose: () => {} }))).toBe('');
  });
});

describe('ContextMenu closed markup', () => {
  it('renders nothing without an open menu state', () => {
    expect(renderToStaticMarkup(createElement(ContextMenu, { state: null, onClose: () => {} }))).toBe('');
  });
});
