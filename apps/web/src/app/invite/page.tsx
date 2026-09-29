'use client';

// Page d'invitation : le user clique sur le lien reçu par email et définit
// son mot de passe. Route : /invite?token=xxx
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import { Button, Input, LoadingPanel } from '../../components/ui';
import { acceptInvite, verifyInvite, type InviteInfo } from '../../lib/auth';

const BRAND_POINTS = [
  ['Bienvenue', 'Définissez votre mot de passe pour accéder à la plateforme.'],
  ['Sécurité', '8 caractères minimum, une majuscule, une minuscule et un chiffre.'],
] as const;

function InviteForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    void verifyInvite(token)
      .then(r => {
        setInfo(r);
        if (!r.valid) setError("Lien d'invitation invalide ou expiré.");
      })
      .catch(() => setError('Erreur lors de la vérification du lien.'))
      .finally(() => setLoading(false));
  }, [token]);

  if (!token) {
    return (
      <div className="to-primary-900 flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800">
        <div className="w-full max-w-md rounded-3xl bg-slate-950 p-10 text-center shadow-2xl">
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-4 py-3 text-sm font-medium"
          >
            Lien d&apos;invitation invalide — aucun token.
          </p>
        </div>
      </div>
    );
  }

  const handleSubmit = async () => {
    if (password !== confirm) {
      setSubmitError('Les mots de passe ne correspondent pas.');
      return;
    }
    setBusy(true);
    setSubmitError(null);
    try {
      await acceptInvite(token, password);
      setDone(true);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Erreur lors de la définition du mot de passe.'
      );
    } finally {
      setBusy(false);
    }
  };

  const isValid =
    password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password);

  if (done) {
    return (
      <div className="to-primary-900 flex min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 text-white">
        <div className="hidden w-1/2 flex-col justify-between p-12 lg:flex">
          <div className="text-xl font-semibold tracking-tight">Asuka</div>
          <div className="space-y-6">
            <h1 className="text-4xl leading-tight font-bold tracking-tight">
              Mot de passe défini !
            </h1>
          </div>
        </div>
        <div className="flex w-full items-center justify-center p-8 lg:w-1/2">
          <div className="w-full max-w-md space-y-8 rounded-3xl bg-slate-950 p-10 text-center shadow-2xl">
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold text-slate-100">Compte activé</h1>
              <p className="text-sm text-slate-400">Votre mot de passe a été défini avec succès.</p>
            </div>
            <Button onClick={() => router.push('/login')}>Se connecter</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="to-primary-900 flex min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 text-white">
      <div className="hidden w-1/2 flex-col justify-between p-12 lg:flex">
        <div className="text-xl font-semibold tracking-tight">Asuka</div>
        <div className="space-y-6">
          <h1 className="text-4xl leading-tight font-bold tracking-tight">Bienvenue !</h1>
          <div className="space-y-4">
            {BRAND_POINTS.map(([title, desc]) => (
              <div key={title} className="flex items-start gap-3">
                <span className="bg-primary-400 mt-1 inline-block size-2 rounded-full" />
                <div>
                  <p className="font-medium">{title}</p>
                  <p className="text-sm text-slate-400">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex w-full items-center justify-center p-8 lg:w-1/2">
        <div className="w-full max-w-md space-y-8 rounded-3xl bg-slate-950 p-10 shadow-2xl">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold text-slate-100">Définir votre mot de passe</h1>
            {info?.email ? (
              <p className="text-sm text-slate-400">
                Invitation pour <span className="font-medium text-slate-300">{info.email}</span>
              </p>
            ) : null}
          </div>

          {loading ? (
            <p className="text-sm text-slate-400">Vérification du lien…</p>
          ) : error ? (
            <div className="space-y-4">
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-4 py-3 text-sm font-medium"
              >
                {error}
              </p>
              <Button variant="secondary" className="w-full" onClick={() => router.push('/login')}>
                Retour à la connexion
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {submitError ? (
                <p
                  role="alert"
                  className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-4 py-3 text-sm font-medium"
                >
                  {submitError}
                </p>
              ) : null}
              <Input
                label="Mot de passe"
                type="password"
                placeholder="8 caractères, majuscule, minuscule, chiffre"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <Input
                label="Confirmer le mot de passe"
                type="password"
                placeholder="Retapez votre mot de passe"
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
              />
              {!isValid && password.length > 0 ? (
                <p className="text-danger text-xs">
                  8 caractères minimum, une majuscule, une minuscule et un chiffre.
                </p>
              ) : null}
              <Button
                className="w-full"
                disabled={!isValid || password !== confirm || busy}
                isLoading={busy}
                onClick={() => void handleSubmit()}
              >
                Définir le mot de passe
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-screen place-items-center bg-slate-900 px-6">
          <LoadingPanel
            tall={false}
            className="w-full max-w-sm"
            label="Chargement de l'invitation…"
          />
        </div>
      }
    >
      <InviteForm />
    </Suspense>
  );
}
