import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('owner console context menus', () => {
  it('adds card, detail and revision menus that reuse existing confirm handlers', () => {
    const owner = read('src/features/owner/OwnerPage.tsx');
    expect(owner).toContain("from '../../components/ContextMenu'");
    expect(owner).toContain('useContextMenuDelegation(ownerMenu');
    expect(owner).toContain('data-owner-submission-id={sub.id}');
    for (const label of [
      "'Open for review'", "'Open pending edit'", "'Copy submission ID'", "'Copy title'",
      "'Copy slug'", "'Copy raw JSON'", "'Copy revision ID'", "'Copy live submission ID'",
      "'Approve & publish'", "'Save changes & republish'", "'Request changes'", "'Decline'",
      "'Approve revision'", "'Decline revision'", "'Merge duplicate'", "'Delete submission'",
    ]) {
      expect(owner, label).toContain(label);
    }
    // Menu actions call the existing handlers (which open the confirmation modal); they never bypass it.
    expect(owner).toContain("'detail-approve'");
    expect(owner).toContain('onApprove,');
    expect(owner).toContain("'Request changes', () => onReviewDecision('needs_changes')");
    expect(owner).toContain("'Decline', () => onReviewDecision('declined')");
    expect(owner).toContain("'Merge duplicate', onMerge");
    expect(owner).toContain("'Delete submission', onDelete");
    expect(owner).toContain("'Approve revision', onApproveRevision");
    expect(owner).toContain("'Decline revision', () => onRevisionDecision('declined')");
    expect(owner).toContain("if (target.closest('input,textarea,select,label')) return null;");
    expect(owner).not.toContain('Copy token');
    expect(owner).toContain('{ownerMenu.menu}');
  });
});
