import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GlossaryTerm, GlossaryText } from './GlossaryText';
import { InfoTipActions, InfoTipRow, InfoTip } from './InfoTip';

const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(node);
const countOccurrences = (haystack: string, needle: string) => haystack.split(needle).length - 1;

describe('GlossaryText static markup', () => {
  it('renders detected keywords as plain InfoTip triggers, preserves text and emits no native titles', () => {
    const text = 'Enemies are afflicted with Burning and Confused.';
    const out = render(createElement(GlossaryText, { text }));
    expect(out).toContain('class="gloss-text"');
    expect(out).toContain('gloss-term is-status is-debuff');
    expect(out).toContain('>Burning</button>');
    expect(out).toContain('>Confused</button>');
    expect(out).toContain('>afflicted</button>');
    expect(out).toContain('Enemies are <span');
    expect(out).toContain(' with <span');
    // Text visible to assistive tech is the trigger's own label; popup semantics are wired.
    expect(out).toContain('type="button"');
    expect(out).toContain('aria-haspopup="dialog"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toMatch(/\btitle=/);
    expect(out).not.toContain('role="tooltip"');
  });

  it('caps wrapped keywords with limit and leaves the rest plain', () => {
    const out = render(createElement(GlossaryText, {
      text: 'Burning and Confused and Frozen',
      limit: 2,
      className: 'tight-row',
    }));
    expect(out).toContain('gloss-text tight-row');
    expect(countOccurrences(out, 'gloss-term-root')).toBe(2);
    expect(out).toContain(' and Frozen</span>');
  });

  it('renders plain text without keyword detection when requested and escapes arbitrary input', () => {
    const plain = render(createElement(GlossaryText, { text: 'Burning', plain: true }));
    expect(plain).toBe('<span class="gloss-text">Burning</span>');
    const unsafe = '<img src=x onerror=alert(1)> Burning';
    const out = render(createElement(GlossaryText, { text: unsafe }));
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(out).toContain('>Burning</button>');
  });
});

describe('GlossaryTerm static markup', () => {
  it('wraps explicit cost/label text with a compact chip trigger and no native title', () => {
    const out = render(createElement(GlossaryTerm, { term: 'brimstone', variant: 'chip' }, '1,000 Brimstone'));
    expect(out).toContain('gloss-term-root');
    expect(out).toContain('gloss-term is-currency is-chip');
    expect(out).toContain('1,000 Brimstone');
    expect(out).toContain('aria-haspopup="dialog"');
    expect(out).not.toMatch(/\btitle=/);
  });

  it('resolves aliases and renders a concise definition with Codex links when open', () => {
    const out = render(createElement(GlossaryTerm, { term: 'Confused', defaultOpen: true }, 'Confused'));
    expect(out).toContain('gloss-tip');
    expect(out).toContain('role="dialog"');
    expect(out).toContain('aria-labelledby=');
    expect(out).toContain('>Confused</div>');
    // Verbatim game text, not a tautology.
    expect(out).toContain('Confused creatures have a 50% chance to attack or cast harmful spells on their allies.');
    expect(out).toContain('Debuff');
    expect(out).toContain('3 Turns');
    // Deep links: exact entry plus the statuses listing.
    expect(out).toContain('href="#/codex?entry=term%3Aconfused"');
    expect(out).toContain('Open in Codex');
    expect(out).toContain('href="#/codex?tab=terms&amp;termCat=status"');
    expect(out).toContain('All status effects');
    expect(out).not.toMatch(/\btitle=/);
  });

  it('links currency tips to the entry and the currency listing', () => {
    const out = render(createElement(GlossaryTerm, { term: 'brimstone', defaultOpen: true }, 'Brimstone'));
    expect(out).toContain('Chaos Guild resource earned from battles');
    expect(out).toContain('Game + Wiki');
    expect(out).toContain('href="#/codex?entry=term%3Abrimstone"');
    expect(out).toContain('href="#/codex?tab=terms&amp;termCat=currency"');
    expect(out).not.toMatch(/\btitle=/);
  });

  it('nests a glossary tip inside a dialog and keeps its deep links clickable in markup', () => {
    const out = render(createElement(InfoTip, {
      variant: 'dialog',
      hoverOpen: true,
      defaultOpen: true,
      title: 'Parent tip',
      content: createElement(GlossaryTerm, { term: 'brimstone', defaultOpen: true }, 'Brimstone'),
    }));
    expect(out).toContain('Parent tip');
    expect(out).toContain('gloss-term is-currency');
    expect(out).toContain('href="#/codex?entry=term%3Abrimstone"');
    expect(out).toContain('Open in Codex');
    expect(out.match(/class="info-tip-pop/g)?.length).toBe(2);
    expect(out).not.toMatch(/\btitle=/);
  });

  it('falls back to plain text for unknown terms', () => {
    const out = render(createElement(GlossaryTerm, { term: 'not-a-real-term' }, 'Mystery'));
    expect(out).toBe('<span>Mystery</span>');
  });
});

describe('InfoTip rich rows and width option', () => {
  it('renders compact rows with tones and action links without native titles', () => {
    const out = render(createElement(InfoTipRow, { label: 'Currency', tone: 'currency', children: 'Brimstone' }));
    expect(out).toContain('class="info-tip-row"');
    expect(out).toContain('data-tone="currency"');
    expect(out).toContain('info-tip-row-label">Currency</span>');
    expect(out).toContain('info-tip-row-value">Brimstone</span>');
    expect(out).not.toMatch(/\btitle=/);
    const actions = render(createElement(InfoTipActions, null, createElement('a', { href: '#/codex' }, 'Codex')));
    expect(actions).toContain('class="info-tip-actions"');
  });
});
