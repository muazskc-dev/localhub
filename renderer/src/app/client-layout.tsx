'use client';

import dynamic from 'next/dynamic';
import { Providers } from '@/components/Providers';

const Layout = dynamic(() => import('@/components/Layout').then(m => ({ default: m.Layout })), {
  ssr: false,
  loading: () => (
    <div className="flex h-screen bg-neutral-900 items-center justify-center">
      <div className="text-neutral-400">Loading LocalHub...</div>
    </div>
  )
});

export default function ClientLayout() {
  return (
    <Providers>
      <Layout />
    </Providers>
  );
}
