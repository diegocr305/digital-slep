import { useEffect, useState } from 'react';
import { Button, Card } from './ui';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

/** ¿La plataforma ya se abrió como app instalada (sin barra del navegador)? */
export const isStandalone = () => (typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)) || false;
const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

/**
 * Invita a instalar SLEP Digital como app en el celular. En Android y Chrome ofrece un botón; en iPhone, que no lo permite,
 * indica los pasos. Una vez instalada no se muestra.
 */
export function InstallApp() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone());
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setEvent(e as InstallEvent); };
    const onInstalled = () => { setInstalled(true); setEvent(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  if (installed) return null;
  const install = async () => {
    if (!event) return;
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setEvent(null);
  };
  return (
    <Card title="Tenga la app en su celular">
      <p className="mb-2">Instale SLEP Digital en la pantalla de inicio para abrirla con un toque, sin escribir la dirección, y marcar más rápido. No ocupa espacio ni guarda sus datos en el equipo.</p>
      {event && <Button type="button" onClick={install}>Instalar la app</Button>}
      {!event && isIos() && <p className="text-sm">En el iPhone, abra esta página en <strong>Safari</strong>, toque el botón <strong>Compartir</strong> y elija <strong>«Agregar a la pantalla de inicio»</strong>.</p>}
      {!event && !isIos() && <p className="text-sm">En el menú del navegador (los tres puntos) elija <strong>«Instalar aplicación»</strong> o <strong>«Agregar a la pantalla de inicio»</strong>.</p>}
    </Card>
  );
}
