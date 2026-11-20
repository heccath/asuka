'use client';

// Page de connexion (refonte « CloudBoard ») — split-screen :
//   - panneau gauche : marque + valeurs (fond bleu nuit, dégradé émeraude) ;
//   - panneau droit : formulaire identifiant/mot de passe → vérification OTP
//     (MFA) → jeton stocké, redirection /bo ; bouton « Explorer la démo »
//     pour parcourir l'app sans backend (données fictives).
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Rosette } from '../../components/brand/Rosette';
import { ThemeToggle } from '../../components/layout/ThemeToggle';
import { Button, Input, Modal } from '../../components/ui';
import { forgotPassword, login, resetPassword, verifyOtp, type OtpChallenge } from '../../lib/auth';
import { getToken, isDemoSession, enterDemo } from '../../lib/session';

const BRAND_POINTS = [
  ['Crédits, épargne et tontines', 'Du prospect au remboursement, tout est suivi.'],
  ['Caisse et clôtures de journée', 'Encaissements, écarts, double validation.'],
  ['Comptabilité et reporting', 'Écritures automatiques, balance, provisions.'],
] as const;

// Connexion rapide (mode dev uniquement) : comptes seedés localement.
// Jamais rendus en production : la section est conditionnée par NODE_ENV.
interface DevProfile {
  role: string;
  email: string;
  password: string;
  desc: string;
}

// Connexion rapide (dev uniquement) : le compte administrateur de l'opérateur,
// seedé par packages/database/seeds/0007_rbac_operateur.sql.
// Opérateur unique (ADR-007) : il n'y a plus de niveau « Plateforme » ni de
// console de provisioning — les utilisateurs se créent depuis /bo/utilisateurs.
// `structure_id IS NULL` ⇒ périmètre global (l'admin voit tout l'opérateur).
const DEV_PROFILES: DevProfile[] = [
  {
    role: 'Administrateur',
    email: 'admin@asuka.test',
    password: 'Asuka2026!',
    desc: 'Opérateur · accès complet',
  },
];

function UserIcon() {
  return (
    <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
      <path
        fillRule="evenodd"
        d="M10 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-7 12.25A4.25 4.25 0 0 1 7.25 10h5.5A4.25 4.25 0 0 1 17 14.25v.75a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-.75Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
      <path
        fillRule="evenodd"
        d="M10 1a4.5 4.5 0 0 0-4.5 4.5V9H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-.5V5.5A4.5 4.5 0 0 0 10 1Zm3 8V5.5a3 3 0 1 0-6 0V9h6Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function BrandMark({ onDark = false }: { onDark?: boolean }) {
  return (
    <span
      className={`font-display grid size-10 place-items-center rounded-lg text-lg font-bold ${
        onDark ? 'text-primary-800 bg-white' : 'bg-accent-solid text-on-accent shadow-glow'
      }`}
    >
      A
    </span>
  );
}

export default function LoginPage() {
  const router = useRouter();

  const isDev = process.env.NODE_ENV !== 'production';

  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);

  // Réinitialisation de mot de passe (E7).
  const [resetStep, setResetStep] = useState<'demande' | 'code'>('demande');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const handleForgot = async () => {
    if (!resetIdentifier.trim()) {
      setResetError('Saisissez votre identifiant (email ou téléphone).');
      return;
    }
    setResetBusy(true);
    setResetError(null);
    try {
      await forgotPassword(resetIdentifier.trim());
      setResetStep('code');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Demande impossible — réessayez.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleReset = async () => {
    if (resetCode.length < 6 || !resetPasswordValue) {
      setResetError('Code à 6 chiffres et nouveau mot de passe requis.');
      return;
    }
    setResetBusy(true);
    setResetError(null);
    try {
      await resetPassword(resetIdentifier.trim(), resetCode, resetPasswordValue);
      setResetSent(true);
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Réinitialisation impossible — réessayez.'
      );
    } finally {
      setResetBusy(false);
    }
  };

  // Déjà connecté (jeton ou démo) → directement au back-office.
  useEffect(() => {
    if (getToken() || isDemoSession()) router.replace('/bo');
  }, [router]);

  // Compte à rebours du code OTP.
  useEffect(() => {
    if (remaining === null || remaining <= 0) return;
    const timer = setInterval(() => setRemaining(r => (r === null ? null : r - 1)), 1000);
    return () => clearInterval(timer);
  }, [remaining]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Identifiant et mot de passe sont requis.');
      return;
    }
    await performLogin(identifier.trim(), password);
  };

  const performLogin = async (ident: string, pwd: string) => {
    setError(null);
    setBusy(true);
    try {
      const result = await login(ident, pwd);
      if ('requiresOtp' in result && result.requiresOtp) {
        setIdentifier(ident);
        setChallenge(result);
        setRemaining(result.expiresIn);
        setCode('');
        setStep('otp');
        return;
      }
      router.replace('/bo');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible — réessayez plus tard.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickLogin = (profile: DevProfile) => {
    setIdentifier(profile.email);
    setPassword(profile.password);
    void performLogin(profile.email, profile.password);
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length < 6) {
      setError('Saisissez le code à 6 chiffres reçu par SMS.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await verifyOtp(identifier.trim(), code);
      router.replace('/bo');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code invalide — réessayez.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = () => {
    enterDemo();
    router.replace('/bo');
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Bascule de thème — accessible avant connexion (écran public, hors AppShell) */}
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      {/* Panneau marque — malachite saturé, rosette de guillochis recadrée.
          Fixe : il ne suit pas le thème (il vit sur son propre fond). */}
      <aside className="bg-primary-700 relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-14">
        <Rosette
          id="login-rosette"
          className="animate-rosette-in text-primary-200/40 pointer-events-none absolute -right-[34%] -bottom-[40%] w-[118%] max-w-none"
        />

        <div className="relative flex items-center gap-3">
          <BrandMark onDark />
          <p className="font-display text-xl font-semibold">Asuka</p>
        </div>

        <div className="relative max-w-lg">
          <h1 className="font-display text-5xl leading-[1.05] font-semibold tracking-tight text-balance">
            Le guichet, la caisse et le grand livre dans un seul registre.
          </h1>
          <p className="text-primary-100 mt-5 max-w-md text-base leading-relaxed">
            Clients, crédits, épargne, tontines, caisse et comptabilité SYSCOHADA, pour les agences
            comme pour la direction.
          </p>

          <ul className="mt-10 max-w-md">
            {BRAND_POINTS.map(([title, detail]) => (
              <li key={title} className="border-t border-white/20 py-3.5">
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-primary-100 text-sm">{detail}</p>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-primary-100 relative text-sm">
          Vous êtes client ?{' '}
          <Link
            href="/client/login"
            className="font-semibold text-white underline underline-offset-4"
          >
            Accéder à l&apos;espace client
          </Link>
        </p>
      </aside>

      {/* Panneau formulaire — posé directement sur le papier, sans carte */}
      <main className="bg-canvas relative flex items-center justify-center px-6 py-12">
        <div className="relative w-full max-w-sm">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <BrandMark />
            <p className="font-display text-ink text-xl font-semibold">Asuka</p>
          </div>

          <div>
            {step === 'credentials' ? (
              <form
                onSubmit={e => {
                  void handleLogin(e);
                }}
                className="space-y-5"
                noValidate
              >
                <header>
                  <h1 className="font-display text-ink text-3xl font-semibold tracking-tight">
                    Connexion
                  </h1>
                  <p className="text-muted mt-1 text-sm">Accédez à votre espace de travail.</p>
                </header>

                {error ? (
                  <p
                    role="alert"
                    className="border-danger/20 bg-danger-bg text-danger rounded-lg border px-3 py-2.5 text-sm font-medium"
                  >
                    {error}
                  </p>
                ) : null}

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="identifier"
                      className="text-ink mb-1.5 block text-sm font-medium"
                    >
                      Identifiant
                    </label>
                    <div className="relative">
                      <span className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                        <UserIcon />
                      </span>
                      <input
                        id="identifier"
                        name="identifier"
                        type="text"
                        autoComplete="username"
                        required
                        value={identifier}
                        onChange={e => setIdentifier(e.target.value)}
                        placeholder="Email ou téléphone"
                        className="focus:border-accent focus:ring-accent/20 border-border bg-surface text-ink placeholder:text-faint hover:border-faint h-11 w-full rounded-lg border pr-3 pl-10 text-sm transition-colors focus:ring-2 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label htmlFor="password" className="text-ink block text-sm font-medium">
                        Mot de passe
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetStep('demande');
                          setResetError(null);
                          setResetSent(false);
                        }}
                        className="text-accent-hover text-sm font-medium hover:underline"
                      >
                        Mot de passe oublié ?
                      </button>
                    </div>
                    <div className="relative">
                      <span className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                        <LockIcon />
                      </span>
                      <input
                        id="password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="Votre mot de passe"
                        className="focus:border-accent focus:ring-accent/20 border-border bg-surface text-ink placeholder:text-faint hover:border-faint h-11 w-full rounded-lg border pr-11 pl-10 text-sm transition-colors focus:ring-2 focus:outline-none"
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={
                          showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                        }
                        onClick={() => setShowPassword(v => !v)}
                        className="text-muted hover:bg-elevated hover:text-muted absolute top-1/2 right-2 grid !h-7 !w-7 -translate-y-1/2 place-items-center !p-0"
                      >
                        {showPassword ? (
                          <svg
                            aria-hidden
                            className="size-4.5"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                          >
                            <path
                              fillRule="evenodd"
                              d="M3.28 2.22a.75.75 0 0 0-1.06 1.06l14.5 14.5a.75.75 0 1 0 1.06-1.06l-1.745-1.745a10.03 10.03 0 0 0 3.043-3.9c.28-.697.28-1.45 0-2.147C17.313 6.55 13.926 4 10 4c-1.207 0-2.348.31-3.328.862L3.28 2.22Zm4.782 4.782 1.283 1.283a2.25 2.25 0 0 1 3.108 3.108l1.283 1.283A3.75 3.75 0 0 0 8.062 7.002ZM4.741 7.588c-.875.845-1.6 1.854-2.115 2.966-.28.696-.28 1.449 0 2.146C2.687 15.45 6.074 18 10 18c1.16 0 2.278-.243 3.275-.69l-1.96-1.96a3.75 3.75 0 0 1-5.097-5.097L4.74 7.588Z"
                              clipRule="evenodd"
                            />
                            <path d="M14.348 12.226a2.25 2.25 0 0 0-3.126-3.126l3.126 3.126Z" />
                          </svg>
                        ) : (
                          <svg
                            aria-hidden
                            className="size-4.5"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                          >
                            <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
                            <path
                              fillRule="evenodd"
                              d="M.664 10.59a1.65 1.65 0 0 1 0-1.18C2.425 5.08 5.96 3 10 3c4.04 0 7.575 2.08 9.336 6.41.144.363.144.777 0 1.18C17.575 14.92 14.04 17 10 17c-4.04 0-7.575-2.08-9.336-6.41Zm8.885 4.16a5.75 5.75 0 0 1-5.4-4.75 4.5 4.5 0 0 1 5.4-6.36 4.5 4.5 0 0 1 0 9.36 5.74 5.74 0 0 0 0 1.75Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        )}
                      </Button>
                    </div>
                  </div>
                </div>

                <Button type="submit" size="lg" isLoading={busy} className="w-full">
                  Se connecter
                </Button>

                <div className="flex items-center gap-3" aria-hidden>
                  <span className="bg-hairline h-px flex-1" />
                  <span className="text-muted text-xs">ou</span>
                  <span className="bg-hairline h-px flex-1" />
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  onClick={handleDemo}
                  className="w-full"
                >
                  Explorer la démo
                </Button>
                <p className="text-muted text-center text-xs">
                  Le mode démo ouvre l&apos;application avec des données fictives, sans backend.
                </p>

                {isDev ? (
                  <div className="border-hairline border-t pt-4">
                    <p className="text-ink mb-2 text-sm font-semibold">Compte de développement</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {DEV_PROFILES.map(profile => (
                        <Button
                          key={profile.email}
                          variant="secondary"
                          disabled={busy}
                          onClick={() => handleQuickLogin(profile)}
                          className="group hover:!border-accent hover:!bg-accent-soft !border-border !bg-surface flex !h-auto !w-full items-center justify-between gap-2 !px-3 !py-2 text-left disabled:cursor-not-allowed"
                        >
                          <span className="min-w-0">
                            <span className="text-ink block truncate text-sm font-medium">
                              {profile.role}
                            </span>
                            <span className="text-muted block truncate text-xs">
                              {profile.email} · {profile.desc}
                            </span>
                          </span>
                          <svg
                            aria-hidden
                            className="group-hover:text-accent-hover text-ink size-4 shrink-0 transition-colors"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                          >
                            <path
                              fillRule="evenodd"
                              d="M3 10a.75.75 0 0 1 .75-.75h10.94L10.94 5.5a.75.75 0 1 1 1.06-1.06l5 5a.75.75 0 0 1 0 1.06l-5 5a.75.75 0 1 1-1.06-1.06l3.75-3.75H3.75A.75.75 0 0 1 3 10Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </Button>
                      ))}
                    </div>
                    <p className="text-muted mt-2 text-xs">
                      Connexion en un clic. L&apos;API doit tourner sur le port 4004.
                    </p>
                  </div>
                ) : null}
              </form>
            ) : (
              <form
                onSubmit={e => {
                  void handleVerify(e);
                }}
                className="space-y-5"
                noValidate
              >
                <header>
                  <h1 className="font-display text-ink text-3xl font-semibold tracking-tight">
                    Code de confirmation
                  </h1>
                  <p className="text-muted mt-1 text-sm">
                    Un code à 6 chiffres a été envoyé par{' '}
                    {challenge?.delivery === 'sms' ? 'SMS' : 'SMS / email'}.
                  </p>
                </header>

                {error ? (
                  <p
                    role="alert"
                    className="border-danger/20 bg-danger-bg text-danger rounded-lg border px-3 py-2.5 text-sm font-medium"
                  >
                    {error}
                  </p>
                ) : null}

                <div>
                  <label htmlFor="otp" className="text-ink mb-1.5 block text-sm font-medium">
                    Code à 6 chiffres
                  </label>
                  <div className="relative">
                    <span className="text-primary-500 pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
                      <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
                        <path
                          fillRule="evenodd"
                          d="M9.661 2.237a.53.53 0 0 1 .678 0 6.96 6.96 0 0 0 3.16 1.465c.164.019.327.03.49.033a.53.53 0 0 1 .504.54c.028 3.06-.786 5.712-2.515 7.77a8.76 8.76 0 0 1-2.646 2.058.53.53 0 0 1-.5 0 8.76 8.76 0 0 1-2.646-2.057c-1.729-2.059-2.543-4.711-2.515-7.77a.53.53 0 0 1 .504-.541c.163-.003.326-.014.49-.033a6.96 6.96 0 0 0 3.16-1.465l.34-.243.339.243Zm-.339 6.657a1.573 1.573 0 1 0 1.356-2.838 1.573 1.573 0 0 0-1.356 2.838Z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </span>
                    <input
                      id="otp"
                      name="otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      value={code}
                      onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••••"
                      className="tabular focus:border-accent focus:ring-accent/20 border-border bg-surface text-ink placeholder:text-faint hover:border-faint h-11 w-full rounded-lg border pr-3 pl-10 text-center text-lg tracking-[0.5em] transition-colors focus:ring-2 focus:outline-none"
                    />
                  </div>
                  <p className="text-muted mt-1.5 text-xs" aria-live="polite">
                    {remaining !== null && remaining > 0
                      ? `Code valide pendant ${remaining} s.`
                      : 'Code expiré — revenez en arrière pour en demander un nouveau.'}
                  </p>
                </div>

                <Button type="submit" size="lg" isLoading={busy} className="w-full">
                  Vérifier et continuer
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="w-full"
                  disabled={busy}
                  onClick={() => {
                    setStep('credentials');
                    setCode('');
                    setError(null);
                    setRemaining(null);
                  }}
                >
                  ← Retour à la connexion
                </Button>
              </form>
            )}
          </div>

          <p className="text-muted mt-10 text-sm">© 2026 Asuka</p>
        </div>

        {/* Réinitialisation de mot de passe (E7) */}
        <Modal
          open={resetStep !== 'demande' || resetSent}
          onClose={() => {
            setResetStep('demande');
            setResetSent(false);
            setResetError(null);
          }}
          title="Mot de passe oublié"
          description={
            resetStep === 'demande'
              ? 'Un code de réinitialisation sera envoyé par SMS ou email.'
              : `Code envoyé à ${resetIdentifier} — il expire dans 5 minutes.`
          }
          footer={
            resetStep === 'demande' ? (
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setResetStep('demande');
                    setResetSent(false);
                    setResetError(null);
                  }}
                >
                  Annuler
                </Button>
                <Button
                  disabled={!resetIdentifier.trim() || resetBusy}
                  isLoading={resetBusy}
                  onClick={() => void handleForgot()}
                >
                  Envoyer le code
                </Button>
              </>
            ) : resetSent ? (
              <Button
                onClick={() => {
                  setResetStep('demande');
                  setResetSent(false);
                  setResetError(null);
                  setResetIdentifier('');
                  setResetCode('');
                  setResetPasswordValue('');
                }}
              >
                Retour à la connexion
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={() => setResetStep('demande')}>
                  Retour
                </Button>
                <Button
                  disabled={resetCode.length < 6 || !resetPasswordValue || resetBusy}
                  isLoading={resetBusy}
                  onClick={() => void handleReset()}
                >
                  Réinitialiser
                </Button>
              </>
            )
          }
        >
          <div className="space-y-4">
            {resetError ? (
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-lg border px-3 py-2 text-sm font-medium"
              >
                {resetError}
              </p>
            ) : null}
            {resetSent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium"
              >
                Mot de passe réinitialisé — connectez-vous avec le nouveau mot de passe.
              </p>
            ) : resetStep === 'demande' ? (
              <Input
                label="Identifiant"
                placeholder="Email ou téléphone"
                value={resetIdentifier}
                onChange={e => setResetIdentifier(e.target.value)}
                autoComplete="off"
              />
            ) : (
              <>
                <Input
                  label="Code à 6 chiffres"
                  inputMode="numeric"
                  maxLength={6}
                  value={resetCode}
                  onChange={e => setResetCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••••"
                />
                <Input
                  label="Nouveau mot de passe"
                  type="password"
                  value={resetPasswordValue}
                  onChange={e => setResetPasswordValue(e.target.value)}
                  autoComplete="new-password"
                  hint="8 caractères minimum, une majuscule, une minuscule et un chiffre."
                />
              </>
            )}
          </div>
        </Modal>
      </main>
    </div>
  );
}
