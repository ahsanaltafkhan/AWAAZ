import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import '@fontsource/noto-naskh-arabic/400.css';
import '@fontsource/noto-naskh-arabic/600.css';
import '@fontsource/noto-nastaliq-urdu/400.css';
import '@fontsource/noto-nastaliq-urdu/600.css';
import './globals.css';
import { Providers } from '@/components/Providers';

export const metadata: Metadata = {
  title: 'Awaaz Business',
  description: 'Voice-first bookkeeping for small businesses',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#e7e8eb' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ur">
      <body className="min-h-dvh"><Providers>{children}</Providers></body>
    </html>
  );
}
