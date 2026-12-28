export const adminSections = [
  { href: '/admin', label: 'Overview', description: 'Find your tools and recent admin activity.' },
  {
    href: '/admin/kiosks',
    label: 'Kiosks',
    description: 'Pair cabinets, rename them, and manage device access.',
  },
  {
    href: '/admin/games',
    label: 'Games',
    description: 'Browse the game library and manage cabinet feed visibility.',
  },
  {
    href: '/admin/links',
    label: 'Friend links',
    description: 'Give friends and family a link that makes games, up to a limit you set.',
  },
  {
    href: '/admin/creation',
    label: 'Creation',
    description: 'Review generated games and control provider spending.',
  },
] as const;
