'use client';

// Racine de l'application : redirige vers la page de connexion (/login), ou
// directement vers le back-office (/bo) si une session (jeton ou mode démo)
// est déjà présente. L'app est un dashboard protégé : on ne montre jamais de
// contenu public à la racine.
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { getToken, isDemoSession } from '../lib/session';

export default function RootRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace(getToken() || isDemoSession() ? '/bo' : '/login');
  }, [router]);

  return null;
}
