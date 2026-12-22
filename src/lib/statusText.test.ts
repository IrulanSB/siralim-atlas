import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { containsStatusName, renderStatusText } from './statusText';
import { STATUS_LIST } from './sim/statusRegistry';

function html(node: React.ReactNode): string {
  return renderToStaticMarkup(React.createElement('div', null, node));
}

describe('statusText', () => {
  it('returns unknown/plain text unchanged', () => {
    const text = 'The quick brown fox jumps over the lazy dog.';
    expect(containsStatusName(text)).toBe(false);
    expect(renderStatusText(text)).toBe(text);
    expect(html(renderStatusText(text))).toBe(`<div>${text}</div>`);
    expect(renderStatusText('')).toBe('');
    expect(containsStatusName('')).toBe(false);
  });

  it('wraps detected status names and aliases with inline icons and colored term classes', () => {
    const result = html(renderStatusText('The BURNING creature is Protected from poison.'));
    expect(result).toContain('class="status-term"');
    expect(result).toContain('data-kind="debuff"');
    expect(result).toContain('data-kind="buff"');
    expect(result).toContain('data-status="burning"');
    expect(result).toContain('data-status="protected"');
    expect(result).toContain('data-status="poisoned"');
    expect(result).toMatch(/sprites\/icons\/statuses\/burning\.png/);
    expect(result).toMatch(/sprites\/icons\/statuses\/protected\.png/);
    expect(result).toMatch(/sprites\/icons\/statuses\/poisoned\.png/);
    // Original casing and surrounding text are preserved verbatim.
    expect(result).toContain('>BURNING</span>');
    expect(result).toContain('>Protected</span>');
    expect(result).toContain('>poison</span>');
    expect(result).toContain('The ');
    expect(result).toContain(' creature is ');
    expect(result).toContain(' from ');
    expect(result).toContain('.');
    expect(result.match(/class="status-term"/g)).toHaveLength(3);
  });

  it('detects aliases such as burn, bleed and ward', () => {
    const result = html(renderStatusText('A burn, a bleed and a ward.'));
    expect(result).toContain('data-status="burning"');
    expect(result).toContain('data-status="bleeding"');
    expect(result).toContain('data-status="warded"');
    expect(containsStatusName('A ward protects.')).toBe(true);
  });

  it('preserves punctuation, whitespace and newlines around matches', () => {
    const text = 'Line one: Burning.\nLine two — Protected, then Weak!';
    const result = html(renderStatusText(text));
    expect(result).toContain('\n');
    expect(result).toContain('Line one: ');
    expect(result).toContain('.\nLine two — ');
    expect(result).toContain(', then ');
    expect(result).toContain('!</div>');
    expect(result).toContain('>Burning</span>');
    expect(result).toContain('>Protected</span>');
    expect(result).toContain('>Weak</span>');
  });

  it('does not match inside words or partial words', () => {
    const text = 'agiled unburning blightedness poisoning scorner';
    expect(containsStatusName(text)).toBe(false);
    expect(renderStatusText(text)).toBe(text);
    expect(html(renderStatusText('Burning.'))).toContain('>Burning</span>');
    expect(containsStatusName('Is it burning?')).toBe(true);
  });

  it('matches every one of the 38 canonical status names', () => {
    expect(STATUS_LIST).toHaveLength(38);
    for (const def of STATUS_LIST) {
      expect(containsStatusName(`Inflicts ${def.name} on the target.`), def.name).toBe(true);
      const result = html(renderStatusText(def.name));
      expect(result, def.name).toMatch(new RegExp(`sprites/icons/statuses/${def.id}\\.png`));
      expect(result, def.name).toContain(`data-kind="${def.kind}"`);
      expect(result, def.name).toContain(`data-status="${def.id}"`);
      expect(result, def.name).toContain(`>${def.name}</span>`);
    }
  });

  it('prefers longer terms first (Burning is not split into burn + ing)', () => {
    const result = html(renderStatusText('Burning'));
    expect(result.match(/class="status-term"/g)).toHaveLength(1);
    expect(result).toContain('>Burning</span>');
    expect(result).not.toContain('>ing<');
  });

  it('supports iconSize and className options', () => {
    const result = html(renderStatusText('Burning', { iconSize: 14, className: 'desc' }));
    expect(result).toContain('<span class="desc">');
    expect(result).toContain('--gi-size:14px');
    expect(result).toContain('is-hover-anim');
    const plain = html(renderStatusText('plain text', { className: 'desc' }));
    expect(plain).toBe('<div><span class="desc">plain text</span></div>');
  });
});
