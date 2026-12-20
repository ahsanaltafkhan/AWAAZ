'use client';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, KeyRound, Phone } from 'lucide-react';
import Link from 'next/link';
import { api, setSession, ApiError } from '@/lib/api';
import { Button, Card, ErrorNote } from '@/components/ui';

// Phone + 6-digit OTP for both roles. Only digits are typed; no English is needed.
// Labels are bilingual (Urdu + English) because the owner's language is not known yet.
export default function Login() {
  const role = useParams<{ role: string }>().role === 'customer' ? 'customer' : 'owner';
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : 'Something went wrong');
  async function requestCode(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try { await api('/auth/otp/request', { method: 'POST', json: { phone, role } }); setStep('code'); } catch (err) { fail(err); } finally { setBusy(false); }
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const r = await api('/auth/otp/verify', { method: 'POST', json: { phone, role, code } });
      setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, role: r.role });
      router.replace(role === 'customer' ? '/portal' : r.onboarded ? '/owner' : '/onboarding');
    } catch (err) { fail(err); } finally { setBusy(false); }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <Link href="/" className="inline-flex items-center gap-2 text-ink-3"><ArrowLeft className="size-4" aria-hidden /> Awaaz Business</Link>
      <div>
        <p dir="rtl" className="heading-script text-3xl">{role === 'owner' ? 'دکاندار' : 'گاہک'}</p>
        <h1 className="text-4xl font-light tracking-tight">{role === 'owner' ? 'Shop owner' : 'Customer'}</h1>
      </div>
      <Card className="flex flex-col gap-5 p-6">
        {step === 'phone' ? (
          <form onSubmit={requestCode} className="flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="flex items-center gap-2 text-ink-2"><Phone className="size-4" aria-hidden /> موبائل نمبر · Mobile number</span>
              <input
                inputMode="tel" autoComplete="tel" required dir="ltr" placeholder="03XX XXXXXXX" value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
                className="num h-14 rounded-2xl bg-muted px-4 text-2xl tracking-wider outline-none ring-1 ring-line focus:ring-ink"
              />
            </label>
            <Button type="submit" loading={busy} disabled={phone.replace(/\D/g, '').length < 10}>کوڈ بھیجیں · Send code</Button>
          </form>
        ) : (
          <form onSubmit={verify} className="flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="flex items-center gap-2 text-ink-2"><KeyRound className="size-4" aria-hidden /> کوڈ · 6-digit code</span>
              <input
                inputMode="numeric" autoComplete="one-time-code" required maxLength={6} dir="ltr" value={code} autoFocus
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="num h-14 rounded-2xl bg-muted px-4 text-center text-3xl tracking-[0.5em] outline-none ring-1 ring-line focus:ring-ink"
              />
            </label>
            <p className="text-sm text-ink-3">Development: the code is printed in the API console (SMS is simulated).</p>
            <Button type="submit" loading={busy} disabled={code.length !== 6}>آگے · Continue</Button>
            <button type="button" className="text-sm text-ink-3 underline" onClick={() => { setStep('phone'); setCode(''); }}>نمبر بدلیں · Change number</button>
          </form>
        )}
        {error && <ErrorNote text={error} />}
      </Card>
    </main>
  );
}
