import { describe, expect, it } from 'vitest';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';

const src = fs.readFileSync(new URL('./OwnerPage.tsx', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('./owner.css', import.meta.url), 'utf8');

describe('Owner console Pending edits review contract', () => {
  it('wires revision queue, detail, diff and decision APIs', () => {
    expect(src).toContain('fetchOwnerRevisionQueue');
    expect(src).toContain('fetchOwnerRevision');
    expect(src).toContain('patchOwnerRevision');
    expect(src).toContain('buildOwnerRevisionPatch');
    expect(src).toContain('diffSubmissionRevision');
    expect(src).toContain('nextOwnerRevisionSelection');
    expect(src).toContain('loadRevisionQueue');
    expect(src).toContain('Pending edits');
    expect(src).toContain('Revision counts');
    expect(src).toContain('ownerRevisionOwnerLabel');
    expect(src).toContain('Changes: live → proposed');
    expect(src).toContain('renderParty(live, false)');
    expect(src).toContain('renderParty(rev as unknown as OwnerSubmissionSummary, false)');
    expect(src).toContain('No changes between the live build and this revision.');
  });

  it('exposes Approve / Needs changes (note required) / Decline actions with confirm + 409 handling', () => {
    expect(src).toContain('Approve revision');
    expect(src).toContain('Request changes');
    expect(src).toContain('Decline revision');
    expect(src).toContain('Approve note (optional)');
    expect(src).toContain('Reviewer note (required)');
    expect(src).toContain('live build updated in place');
    expect(src).toContain('live build unchanged');
    expect(src).toContain("res.error === 'revision_not_open'");
    expect(src).toContain("res.error === 'duplicate_build_hash'");
    expect(src).toContain("res.status === 401");
    expect(src).toContain('const built = buildOwnerRevisionPatch(decision, input);');
    // Existing submission queue/detail/stats flow stays in place.
    expect(src).toContain('fetchOwnerQueue');
    expect(src).toContain('fetchOwnerStats');
    expect(src).toContain('patchOwnerSubmission');
    expect(src).toContain('deleteOwnerSubmission');
    expect(src).toContain('mergeOwnerSubmission');
    expect(src).toContain('Rebuild cache');
  });

  it('keeps revision CSS above the 11px floor and mobile-safe', () => {
    const revCss = css.slice(css.indexOf('/* ---- Workstream D Phase 2: Pending edits review'));
    expect(revCss.length).toBeGreaterThan(200);
    const sizes = [...revCss.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1]));
    expect(sizes.filter((n) => n < 11)).toEqual([]);
    expect(revCss).toMatch(/@media \(max-width: 640px\)/);
    expect(revCss).toContain('.owner-rev-change-grid');
    expect(revCss).toContain('.owner-section-tab');
  });
});
