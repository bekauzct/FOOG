import { setRequestLocale } from 'next-intl/server';
import { LoginView } from './login-view';

export default async function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LoginView />;
}
