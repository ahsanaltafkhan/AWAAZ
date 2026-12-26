'use client';
// Phone number and 6-digit code, for both roles. Only digits are typed. The words are in Urdu
// because the owner has not chosen a language yet.
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { api, setSession, ApiError } from '@/lib/api';
import { say, t } from '@/lib/i18n';
import { Button, Logo } from '@/components/ui';

const box = 'num w-full rounded-2xl border border-ink-2 bg-white text-center font-medium';

export default function Login() {
  const role = useParams<{ role: string }>().role === 'customer' ? 'customer' : 'owner';
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (!sent) { await api('/auth/otp/request', { method: 'POST', json: { phone, role } }); setSent(true); return; }
      const r = await api('/auth/otp/verify', { method: 'POST', json: { phone, role, code } });
      setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, role: r.role });
      router.replace(role === 'customer' ? '/portal' : r.onboarded ? '/owner' : '/onboarding');
    } catch (err) {
      setError(say('ur', { code: err instanceof ApiError && err.code === 'NETWORK' ? 'NETWORK' : sent ? 'WRONG_CODE' : 'FAILED' }));
    } finally { setBusy(false); }
  }

  return (
    <main dir="rtl" lang="ur" className="mx-auto flex min-h-dvh max-w-100 flex-col justify-center gap-6 p-6">
      <div className="flex flex-col items-center gap-2"><Logo className="size-19 rounded-[20px]" /><h1 className="text-3xl font-bold">{t('ur', 'appName')}</h1><p className="text-ink-2">{t('ur', role)}</p></div>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
        <label>{t('ur', 'phone')}
          <input type="tel" required readOnly={sent} dir="ltr" autoComplete="tel" placeholder="03XX XXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))} className={`${box} h-15 text-2xl`} />
        </label>
        {sent && (
          <label>{t('ur', 'code')}
            <input inputMode="numeric" autoComplete="one-time-code" required autoFocus maxLength={6} dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${box} h-16 text-3xl tracking-[0.5em]`} />
          </label>
        )}
        {error && <p role="alert" className="text-center font-semibold">{error}</p>}
        <Button type="submit" disabled={busy || (sent ? code.length !== 6 : phone.replace(/\D/g, '').length < 10)}>{t('ur', sent ? 'next' : 'sendCode')}</Button>
        {sent && <button type="button" className="text-ink-2" onClick={() => { setSent(false); setCode(''); setError(null); }}>{t('ur', 'changeNumber')}</button>}
      </form>
    </main>
  );
}
