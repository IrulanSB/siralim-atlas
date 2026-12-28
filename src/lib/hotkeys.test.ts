import { describe, expect, it } from 'vitest';
import { isTypingDescriptor, matchGlobalHotkey, type HotkeyContext, type HotkeyEventLike } from './hotkeys';

const ev = (patch: Partial<HotkeyEventLike>): HotkeyEventLike => ({
  key: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...patch,
});
const ctx = (patch: Partial<HotkeyContext> = {}): HotkeyContext => ({
  typing: false, modalOpen: false, pickerOpen: false, ...patch,
});

describe('matchGlobalHotkey', () => {
  it('maps Ctrl/⌘+K palette, Ctrl/⌘+, settings, Alt+R riddle and ? shortcuts', () => {
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx())).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: 'K', metaKey: true }), ctx())).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: ',', ctrlKey: true }), ctx())).toBe('settings');
    expect(matchGlobalHotkey(ev({ key: ',', metaKey: true }), ctx())).toBe('settings');
    expect(matchGlobalHotkey(ev({ key: 'r', altKey: true }), ctx())).toBe('riddle');
    expect(matchGlobalHotkey(ev({ key: 'R', altKey: true }), ctx())).toBe('riddle');
    expect(matchGlobalHotkey(ev({ key: '?', shiftKey: true }), ctx())).toBe('shortcuts');
  });

  it('ignores Alt+R and single-key hotkeys while typing, in modals and while the picker is open', () => {
    for (const c of [ctx({ typing: true }), ctx({ modalOpen: true }), ctx({ pickerOpen: true })]) {
      expect(matchGlobalHotkey(ev({ key: 'r', altKey: true }), c)).toBeNull();
      expect(matchGlobalHotkey(ev({ key: '?', shiftKey: true }), c)).toBeNull();
    }
  });

  it('keeps Ctrl/⌘ combos global across typing and open pickers, but not over an open modal', () => {
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ typing: true }))).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ pickerOpen: true }))).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: ',', ctrlKey: true }), ctx({ typing: true, pickerOpen: true }))).toBe('settings');
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ modalOpen: true }))).toBeNull();
  });

  it('ignores unrelated, composing, repeated, prevented and modified keys', () => {
    expect(matchGlobalHotkey(ev({ key: 'x', ctrlKey: true }), ctx())).toBeNull();
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true, altKey: true }), ctx())).toBeNull();
    expect(matchGlobalHotkey(ev({ key: 'r', altKey: true, shiftKey: true }), ctx())).toBeNull();
    expect(matchGlobalHotkey(ev({ key: 'r' }), ctx())).toBeNull();
    expect(matchGlobalHotkey(ev({ key: '?', ctrlKey: true }), ctx())).toBeNull();
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true, isComposing: true }), ctx())).toBeNull();
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true, repeat: true }), ctx())).toBeNull();
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true, defaultPrevented: true }), ctx())).toBeNull();
  });
});

describe('isTypingDescriptor', () => {
  it('treats text inputs, textareas, selects and contenteditable as typing targets', () => {
    expect(isTypingDescriptor({ tagName: 'INPUT' })).toBe(true);
    expect(isTypingDescriptor({ tagName: 'input', type: 'search' })).toBe(true);
    expect(isTypingDescriptor({ tagName: 'INPUT', type: 'number' })).toBe(true);
    expect(isTypingDescriptor({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingDescriptor({ tagName: 'SELECT' })).toBe(true);
    expect(isTypingDescriptor({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isTypingDescriptor({ tagName: 'DIV', contentEditable: 'true' })).toBe(true);
    expect(isTypingDescriptor({ tagName: 'DIV', contentEditable: '' })).toBe(true);
  });
  it('does not treat buttons, checkboxes or plain elements as typing targets', () => {
    expect(isTypingDescriptor({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingDescriptor({ tagName: 'DIV', contentEditable: 'false' })).toBe(false);
    expect(isTypingDescriptor({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTypingDescriptor({ tagName: 'INPUT', type: 'button' })).toBe(false);
    expect(isTypingDescriptor(null)).toBe(false);
  });
});
