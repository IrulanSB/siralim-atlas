import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.join(process.cwd(), 'src', 'features', 'owner');
const pageSource = fs.readFileSync(path.join(DIR, 'OwnerPage.tsx'), 'utf8');
const apiSource = fs.readFileSync(path.join(DIR, 'ownerApi.ts'), 'utf8');

describe('Owner page copy guard', () => {
  it('keeps unlock copy minimal and never exposes local token paths or environment details', () => {
    expect(pageSource).toContain('Review and publish community builds.');
    expect(pageSource).toContain('Remember on this browser');
    expect(pageSource).toContain('session only otherwise');
    for (const source of [pageSource, apiSource]) {
      expect(source).not.toMatch(/admin-token\.txt/i);
      expect(source).not.toMatch(/C:\\\\Windows|C:\\Windows/);
      expect(source).not.toMatch(/owner PC/i);
      expect(source).not.toMatch(/site bundle/i);
      expect(source).not.toMatch(/OWNER_TOKEN_HINT_PATH/);
      expect(source).not.toMatch(/Where is the token/i);
    }
    // Visible page copy keeps storage-mechanics/commentary out of the UI.
    const visible = pageSource.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(visible).not.toMatch(/localStorage|sessionStorage/i);
    expect(visible).not.toMatch(/no local files|commit or deploy|public site/i);
  });
});
