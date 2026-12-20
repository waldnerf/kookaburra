import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ServiceWorker } from './sw-register';

export const metadata: Metadata = {
  title: 'Kookaburra — AI news, tuned to you',
  description: 'A swipeable, personalized AI & tech news deck.',
  manifest: '/manifest.json',
  appleWebApp: { capable: true, title: 'Kookaburra', statusBarStyle: 'black-translucent' },
  icons: { icon: [{ url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/icons/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, maximumScale: 1, viewportFit: 'cover', themeColor: '#0B0B0A',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased"><ServiceWorker />{children}</body>
    </html>
  );
}
