'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function ClientHome() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/client/portefeuille');
  }, [router]);
  return null;
}
