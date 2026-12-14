export const pwa = $state<{ update: (() => void) | null; offlineReady: boolean }>({ update: null, offlineReady: false });

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
