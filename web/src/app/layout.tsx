import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans, IBM_Plex_Mono, Cairo } from 'next/font/google';
import './globals.css';
import { LanguageProvider } from '@/components/LanguageProvider';
import { ThemeProvider } from '@/components/ThemeProvider';
import { SwRegistrar } from '@/components/SwRegistrar';

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-plex-sans',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
});

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['400', '600', '700'],
  variable: '--font-cairo',
});

export const metadata: Metadata = {
  title: 'BUC Smart Campus · AI Gate & Attendance Platform',
  description:
    'Badr University in Cairo offline-capable in-browser Edge AI gate scanner, smart 60-seat scheduler, and live lecture attendance tracker.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  themeColor: '#B5570B',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${ibmPlexSans.variable} ${ibmPlexMono.variable} ${cairo.variable}`}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased bg-[#F7F5EF] text-[#14213D]">
        <LanguageProvider>
          <ThemeProvider>
            <SwRegistrar />
            {children}
          </ThemeProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
