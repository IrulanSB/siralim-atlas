// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function walkFiles(dir: string, exts: readonly string[], out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext)) && !entry.name.includes('.test.') && !entry.name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

const UI_SOURCES: Array<{ file: string; text: string }> = [
  { file: 'index.html', text: read('index.html') },
  { file: 'src/App.tsx', text: read('src/App.tsx') },
  ...walkFiles(path.join(ROOT, 'src', 'features'), ['.ts', '.tsx']).map((full) => ({
    file: path.relative(ROOT, full).replace(/\\/g, '/'),
    text: fs.readFileSync(full, 'utf8'),
  })),
];

const STALE_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: '2.0 Build Planner & Sourcebook', re: /2\.0 Build Planner &(?:amp;)? Sourcebook/i },
  { label: 'old Sourcebook brand', re: /\bsourcebook\b/i },
  { label: 'Vote on GitHub', re: /Vote on GitHub/i },
  { label: 'Submit on GitHub', re: /Submit on GitHub/i },
  { label: 'Never invented', re: /Never invented/i },
  { label: 'verified claim', re: /\bverified\b/i },
  { label: 'Legacy preset', re: /Legacy preset/i },
  { label: 'onboarding tour/checklist', re: /\bonboarding\b/i },
  { label: 'no accounts claim', re: /\bno accounts\b/i },
  { label: 'no tracking claim', re: /\bno tracking\b/i },
  { label: 'builds stay on device claim', re: /(?:saved\s+)?builds stay on this device/i },
  { label: 'saved on this device claim', re: /Saved on this device/i },
];

function findViolations(sources: Array<{ file: string; text: string }>, re: RegExp): string[] {
  const hits: string[] = [];
  for (const source of sources) {
    const lines = source.text.split(/\r?\n/);
    lines.forEach((line, index) => {
      // Ignore internal condition keys / selectors; guard visible copy only.
      const copy = line
        .replace(/case\s+['"]verified['"]/gi, '')
        .replace(/\bverified\s*:/gi, '');
      if (re.test(copy)) hits.push(`${source.file}:${index + 1}: ${line.trim().slice(0, 160)}`);
    });
  }
  return hits;
}

describe('UI copy + brand guards (chrome/templates/feature copy only)', () => {
  it('forbids stale brand and retired wording across UI chrome and feature copy', () => {
    for (const { label, re } of STALE_PATTERNS) {
      expect(findViolations(UI_SOURCES, re), label).toEqual([]);
    }
  });

  it('keeps the canonical brand in the shell and title template', () => {
    const html = read('index.html');
    const app = read('src/App.tsx');
    expect(html).toContain('<title>Siralim Atlas — Siralim Ultimate Build Planner</title>');
    expect(html).toContain('content="Siralim Atlas — Siralim Ultimate Build Planner"');
    expect(app).toContain('<span className="brand-name">Siralim Atlas</span>');
    expect(app).toContain('<span className="footer-tag">Siralim Ultimate Build Planner</span>');
    expect(app).not.toMatch(/\bSourcebook\b/i);
  });

  it('keeps footer links lean (no Data/Settings duplicates) while preserving legal + attribution copy', () => {
    const app = read('src/App.tsx');
    const footerStart = app.indexOf('function ShellFooter()');
    const footerEnd = app.indexOf('function RoutedApp()');
    expect(footerStart).toBeGreaterThan(0);
    expect(footerEnd).toBeGreaterThan(footerStart);
    const footer = app.slice(footerStart, footerEnd);
    expect(footer).toContain('GitHub');
    expect(footer).toContain('Changelog');
    expect(footer).toContain('Owner');
    expect(footer).toContain('Siralim Wiki');
    expect(footer).not.toContain('to="/codex?tab=data">Data</Link>');
    expect(footer).not.toContain('to="/settings">Settings</Link>');
    expect(footer).not.toContain('No accounts');
    expect(footer).not.toContain('No tracking');
    expect(footer).not.toContain('stay on this device');
    expect(footer).toContain('An unofficial fan-made planner. Not affiliated with or endorsed by Thylacine Studios.');
    expect(footer).toContain('Snapshot');
    expect(footer).not.toContain('to="/tutorial"');
  });

  it('keeps the Submit UI free of the dead GitHub-issue handoff', () => {
    const submitSources = walkFiles(path.join(ROOT, 'src', 'features', 'submit'), ['.ts', '.tsx'])
      .map((full) => ({ file: path.relative(ROOT, full).replace(/\\/g, '/'), text: fs.readFileSync(full, 'utf8') }));
    const deadHandoff = /GitHub issue|githubIssueUrl|ISSUE_TEMPLATE|issues\/new|Copy packet|Open issue|Review issues|\.github\//i;
    expect(findViolations(submitSources, deadHandoff), 'submit handoff').toEqual([]);
    for (const source of submitSources) {
      expect(source.text, `${source.file} mentions GitHub`).not.toMatch(/\bGitHub\b/i);
    }
  });

  it('keeps the home shell free of onboarding checklists and old GitHub vote/submit actions', () => {
    const home = read('src/features/home/HomePage.tsx');
    const community = read('src/features/home/SharedCommunity.tsx');
    const panel = read('src/features/home/SubmissionsPanel.tsx');
    for (const [name, text] of [['HomePage', home], ['SharedCommunity', community], ['SubmissionsPanel', panel]] as const) {
      expect(text, `${name} onboarding`).not.toMatch(/\bonboarding\b/i);
      expect(text, `${name} GitHub vote/submit`).not.toMatch(/Vote on GitHub|Submit on GitHub|Open GitHub Issue/i);
    }
  });

  it('keeps the full-page Settings copy free of retired drawer labels', () => {
    const sections = read('src/features/settings/settingsSections.ts');
    expect(sections).not.toMatch(/Local workspace|Data backup|Data tools|App & updates/);
    expect(sections).toContain("label: 'Storage & backup'");
  });
});
