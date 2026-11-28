import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'BUC Smart Campus & AI Attendance',
    short_name: 'BUC Attend',
    description: 'Badr University in Cairo offline-capable gate & lecture attendance platform',
    start_url: '/login',
    display: 'standalone',
    background_color: '#F7F5EF',
    theme_color: '#B5570B',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  };
}
