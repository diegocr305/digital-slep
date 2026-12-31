import type { Kind } from './types';

/** Íconos de puerta (Material Symbols): entrar y salir. Heredan el color del texto y no se leen en voz alta: el nombre lo da el texto del botón. */
const LOGIN = 'M11 7 9.6 8.4l2.6 2.6H2v2h10.2l-2.6 2.6L11 17l5-5-5-5zm9 12h-8v2h8c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-8v2h8v14z';
const LOGOUT = 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z';

const STYLE: Record<Kind, { label: string; path: string; color: string }> = {
  // Verdes y rojos con contraste suficiente sobre texto blanco (WCAG AA); además llevan ícono y texto, así no dependen solo del color.
  ENTRADA: { label: 'Marcar entrada', path: LOGIN, color: 'bg-[#15803d] hover:bg-[#166534] focus-visible:outline-[#15803d]' },
  SALIDA: { label: 'Marcar salida', path: LOGOUT, color: 'bg-[#b91c1c] hover:bg-[#991b1b] focus-visible:outline-[#b91c1c]' },
};

/**
 * Los dos botones con que la persona elige qué marca registra: verde para la entrada y rojo para la salida.
 * El sistema no adivina cuál corresponde: la responsabilidad de elegir bien es de la persona.
 */
export function MarkButtons({ onMark, disabled, pending, className = '' }: { onMark: (kind: Kind) => void; disabled?: boolean; pending?: Kind | null; className?: string }) {
  return (
    <div className={`grid grid-cols-2 gap-3 ${className}`}>
      {(['ENTRADA', 'SALIDA'] as const).map((k) => (
        <button
          key={k}
          type="button"
          disabled={disabled}
          onClick={() => onMark(k)}
          className={`flex items-center justify-center gap-2 rounded-lg px-3 py-[1.6dvh] text-[clamp(0.95rem,2.4dvh,1.2rem)] font-bold text-white shadow-sm outline-offset-2 transition-colors focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50 ${STYLE[k].color}`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="h-[1.4em] w-[1.4em] shrink-0"><path d={STYLE[k].path} /></svg>
          <span>{pending === k ? 'Registrando…' : STYLE[k].label}</span>
        </button>
      ))}
    </div>
  );
}
