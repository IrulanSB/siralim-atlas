export interface ExternalLink {
  label: string;
  href: string;
}

export const EXTERNAL_LINKS: { live: ExternalLink; github: ExternalLink; changelog: ExternalLink; wiki: ExternalLink } = {
  live: { label: 'Live app', href: 'https://irulansb.github.io/siralim-atlas/' },
  github: { label: 'GitHub', href: 'https://github.com/IrulanSB/siralim-atlas' },
  changelog: { label: 'Changelog', href: 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md' },
  wiki: { label: 'Siralim Wiki', href: 'https://siralimultimate.wiki.gg/' },
};
