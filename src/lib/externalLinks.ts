export interface ExternalLink {
  label: string;
  href: string;
}

export const EXTERNAL_LINKS: { github: ExternalLink; changelog: ExternalLink } = {
  github: { label: 'GitHub', href: 'https://github.com/IrulanSB/siralim-atlas' },
  changelog: { label: 'Changelog', href: 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md' },
};
