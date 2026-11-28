'use client';

import { useEffect } from 'react';

export function SwRegistrar() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg.active) {
          reg.active.postMessage({ type: 'PRECACHE_CORE_MODELS', includeYolo: false });
        }
      })
      .catch(() => {
        // Non-fatal in non-HTTPS custom contexts
      });
  }, []);

  return null;
}
