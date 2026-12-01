import './globals.css';
import { AuthProvider } from '@/lib/auth';
import { ToastProvider } from '@/components/ui';

export const metadata = {
  title: 'QuizPro — Interaktiv quiz platformasi',
  description: 'AI yordamida quiz yarating, real vaqtda oʻyin oʻtkazing va natijalarni tahlil qiling.',
  icons: { icon: `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/favicon.svg` },
};

export const viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, themeColor: '#2563eb' };

export default function RootLayout({ children }) {
  return (
    <html lang="uz">
      <body>
        <AuthProvider>
          <ToastProvider>{children}</ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
