import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ServiceWorker } from './sw-register';

export const metadata: Metadata = {
  title: 'Kookaburra — AI news, tuned to you',
  description: 'A swipeable, personalized AI & tech news deck.',
  manifest: '/manifest.json',
  appleWebApp: { capable: true, title: 'Kookaburra', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/icon-192.png' },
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
