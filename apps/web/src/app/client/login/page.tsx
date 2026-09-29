'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ThemeToggle } from '../../../components/layout/ThemeToggle';
import { Button, Card, Input, PhoneInput, isValidPhone } from '../../../components/ui';
import { clientRequestOtp, clientVerifyOtp } from '../../../lib/client-portal';

// Connexion à l'espace client (E6) : téléphone + code OTP (pas de mot de
// passe pour les clients finaux). Mode démo : entrée directe sans API.
export default function ClientLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequest = async () => {
    if (!isValidPhone(phone.trim())) {
      setError('Numéro de téléphone invalide — vérifiez le format indiqué sous le champ.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await clientRequestOtp(phone.trim());
      setStep('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demande impossible — réessayez.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    setBusy(true);
    setError(null);
    try {
      await clientVerifyOtp(phone.trim(), code);
      router.replace('/client/portefeuille');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code invalide — réessayez.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-canvas flex min-h-screen items-center justify-center px-4">
      {/* Bascule de thème — écran public hors AppShell */}
      <div className="fixed top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2">
          <span className="bg-accent-solid flex h-8 w-8 items-center justify-center rounded-xl text-base font-bold text-white">
            A
          </span>
          <span className="text-ink text-lg font-semibold">Espace client</span>
        </div>
        <Card>
          <div className="space-y-4 p-6">
            <div>
              <h1 className="text-ink text-base font-semibold">Bienvenue</h1>
              <p className="text-muted mt-1 text-sm">
                {step === 'phone'
                  ? 'Connectez-vous avec votre numéro de téléphone.'
                  : `Un code à 6 chiffres a été envoyé à ${phone} (valide 5 minutes).`}
              </p>
            </div>
            {error ? (
              <p
                role="alert"
                className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
              >
                {error}
              </p>
            ) : null}
            {step === 'phone' ? (
              <>
                <PhoneInput
                  label="Téléphone"
                  value={phone}
                  onChange={setPhone}
                  error={
                    phone.trim() && !isValidPhone(phone.trim())
                      ? 'Numéro incomplet pour le pays choisi.'
                      : undefined
                  }
                />
                <Button
                  className="w-full"
                  isLoading={busy}
                  disabled={busy}
                  onClick={() => void handleRequest()}
                >
                  Recevoir un code
                </Button>
              </>
            ) : (
              <>
                <Input
                  label="Code à 6 chiffres"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••••"
                />
                <Button
                  className="w-full"
                  isLoading={busy}
                  disabled={busy || code.length < 6}
                  onClick={() => void handleVerify()}
                >
                  Se connecter
                </Button>
                <button
                  type="button"
                  onClick={() => setStep('phone')}
                  className="text-muted w-full text-center text-xs font-medium hover:underline"
                >
                  Modifier le numéro
                </button>
              </>
            )}
          </div>
        </Card>
        <button
          type="button"
          onClick={() => {
            window.localStorage.setItem('asuka_client_demo', '1');
            router.replace('/client/portefeuille');
          }}
          className="text-accent-hover mx-auto mt-4 block text-sm font-medium hover:underline"
        >
          Explorer en démo
        </button>
        <p className="text-muted mt-6 text-center text-xs">
          © 2026 Asuka · Espace client — vos contrats, échéances et épargne
        </p>
      </div>
    </div>
  );
}
