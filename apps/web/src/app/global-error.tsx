'use client';

/**
 * Erreur globale de l'application.
 *
 * Next.js rend `/_global-error` HORS du layout racine : ni contexte App
 * Router, ni `<html>` de l'application. La page d'erreur interne de Next y
 * appelle des hooks de navigation, ce qui fait échouer le prerender avec
 * « Cannot read properties of null (reading 'useContext') ».
 *
 * Cette implémentation autonome — aucun hook de navigation, aucun import du
 * design system — supprime ce blocage. Elle doit déclarer ses propres `<html>`
 * et `<body>` (elle remplace le layout racine) et reçoit `retry` pour
 * rejouer le rendu.
 */
export default function GlobalError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="fr">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#0d1117',
          color: '#e2e8f0',
          fontFamily:
            "'Manrope Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        }}
      >
        <main style={{ maxWidth: '32rem', padding: '2rem', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', margin: '0 0 0.75rem' }}>Une erreur est survenue</h1>
          <p style={{ margin: '0 0 1.5rem', color: '#94a3b8', lineHeight: 1.6 }}>
            L&apos;application n&apos;a pas pu afficher cette page. Réessayez, ou revenez à
            l&apos;accueil si le problème persiste.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              background: '#7c3aed',
              color: '#fff',
              border: 0,
              borderRadius: 12,
              padding: '0.625rem 1rem',
              fontSize: '0.875rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Réessayer
          </button>
        </main>
      </body>
    </html>
  );
}
