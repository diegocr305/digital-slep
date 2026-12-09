import { useQuery } from '@tanstack/react-query';
import { MODULES, ROLE_LABEL, canOpenModule } from '@slep/shared';
import type { NavItem } from '../components/ui';
import { Me, api } from '../lib/api';

/** Módulo tal como lo informa el servidor para la persona conectada (`/me/modules`). */
export interface ModuleItem { code: string; name: string; description: string; section: string; icon: string; to: string; quick: boolean; selfManaged: boolean }
export type NavEntry = NavItem & { quick: boolean };
const toEntry = (m: ModuleItem): NavEntry => ({ to: m.to, label: m.name, icon: m.icon as NavItem['icon'], section: m.section, quick: m.quick });

/** Menú y accesos rápidos desde los módulos que informa el servidor. Los que gestionan su propio acceso (Planificación) dependen de `planning`. */
export const itemsFrom = (mods: ModuleItem[], planning: boolean): NavEntry[] => mods.filter((m) => !m.selfManaged || planning).map(toEntry);

/** Menú por defecto según el catálogo y los perfiles, sin ampliaciones de la administración. Sirve de respaldo mientras carga. */
export const navFor = (me: Me | null, planning = false): NavEntry[] =>
  itemsFrom(
    MODULES.filter((m) => canOpenModule(m, { roles: me?.roles ?? [], disabled: new Set(), granted: new Set() }))
      .map((m) => ({ code: m.code, name: m.name, description: m.description, section: m.section, icon: m.icon, to: m.to, quick: !!m.quick, selfManaged: !!m.selfManaged })),
    planning,
  );
export const quickFor = (me: Me | null, planning = false) => navFor(me, planning).filter((n) => n.quick);

/** Lo que ve la persona: lo que informa el servidor, con el catálogo por defecto mientras responde. */
export function useNavItems(me: Me | null, planning: boolean) {
  const q = useQuery({ queryKey: ['me', 'modules'], queryFn: () => api<ModuleItem[]>('/me/modules'), retry: false, staleTime: 60_000, enabled: !!me });
  const items = q.data ? itemsFrom(q.data, planning) : navFor(me, planning);
  return { items, quick: items.filter((n) => n.quick) };
}
/** Perfil que se muestra bajo el nombre: el rol de mayor responsabilidad que tenga la persona. */
const ORDER = ['ADMIN_PLATAFORMA', 'DIRECTOR_EJECUTIVO', 'SUBDIRECTOR', 'GESTION_PERSONAS', 'PLANIFICACION_CONTROL', 'PRESUPUESTO', 'JURIDICA_ADMIN', 'JURIDICA', 'ADMIN_TI', 'OPERADOR_TI', 'JEFATURA', 'AUDITOR', 'FUNCIONARIO', 'ESTABLECIMIENTO'] as const;
export const profileOf = (me: Me | null) => {
  const r = ORDER.find((x) => me?.roles.includes(x));
  return r ? ROLE_LABEL[r] : undefined;
};
