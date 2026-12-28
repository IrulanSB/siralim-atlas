import { describe, expect, it } from 'vitest';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';

const panel = fs.readFileSync(new URL('./MySubmissionsPanel.tsx', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('./AccountPage.tsx', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('./account.css', import.meta.url), 'utf8');

describe('My submissions section contract', () => {
  it('lists owned submissions with status, reviewer notes, open/latest revisions and timestamps', () => {
    expect(panel).toContain('listOwnSubmissions');
    expect(panel).toContain('getOwnSubmission');
    expect(panel).toContain('pickStatusLabel(sub.status)');
    expect(panel).toContain('revisionStatusLabel(open.status)');
    expect(panel).toContain('openRevision');
    expect(panel).toContain('latestRevision');
    expect(panel).toContain('reviewerNote');
    expect(panel).toContain('Revision v{open.revisionNumber}');
    expect(panel).toContain('Awaiting review — the live build is unchanged');
    expect(panel).toContain('Submitted');
    expect(panel).toContain('Updated');
    expect(panel).toContain('Approved');
    expect(panel).toContain('Loading your submissions…');
    expect(panel).toContain('No submissions yet.');
    expect(panel).toContain('Load more');
    expect(panel).toContain('Refresh');
  });

  it('offers View live, Edit build (clone + submit revision route) and New submission actions', () => {
    expect(panel).toContain('View live');
    expect(panel).toContain('Edit build');
    expect(panel).toContain('New submission');
    expect(panel).toContain('/shared/');
    expect(panel).toContain('pickRevisionBase');
    expect(panel).toContain('metaStateFromSubmissionSource');
    expect(panel).toContain('importBuild');
    expect(panel).toContain('saveDraftMetaForBuild');
    expect(panel).toContain('saveSubmissionEditLink');
    expect(panel).toContain('getSubmissionEditLink');
    expect(panel).toContain('/submit?revision=');
    expect(panel).not.toMatch(/\btitle=/);
    // Never touches local submission receipts.
    expect(panel).not.toContain('addReceipt');
    expect(panel).not.toContain('saveReceipts');
    expect(panel).not.toContain('RECEIPTS_STORAGE_KEY');
  });

  it('renders inside the signed-in Account page only and updates account copy', () => {
    expect(page).toContain("import { MySubmissionsPanel } from './MySubmissionsPanel'");
    expect(page).toContain('<MySubmissionsPanel apiBase={effectiveApiBase} />');
    const signedInStart = page.indexOf('function SignedInView');
    const panelIndex = page.indexOf('<MySubmissionsPanel apiBase={effectiveApiBase} />');
    expect(panelIndex).toBeGreaterThan(signedInStart);
    expect(page).toContain('owning submissions you can edit');
    expect(page).toContain('Owned submissions:');
  });

  it('keeps the 11px text floor and mobile-safe rules for My submissions', () => {
    const sizes = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((n) => n < 11)).toEqual([]);
    const subSection = css.slice(css.indexOf('/* --- My submissions'));
    expect(subSection.length).toBeGreaterThan(100);
    expect(subSection).not.toMatch(/infinite/);
    expect(css).toContain('.account-sub-list');
    expect(css).toContain('.account-sub-chip.is-approved');
    expect(css).toMatch(/@media \(max-width: 640px\)[\s\S]*\.account-sub-actions/);
  });
});
