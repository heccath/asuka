'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import type { MenuGroup } from '../../lib/menu';

export interface SidebarProps {
  groups: MenuGroup[];
  tenantLabel?: string;
  onNavigate?: () => void;
}

/** Barre latérale du back-office — menus par groupe, entrée active surlignée. */
export function Sidebar({ groups, tenantLabel, onNavigate }: SidebarProps) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navigation principale"
      className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-5"
    >
      <div className="flex items-center gap-2.5 px-2">
        <span className="bg-primary-700 grid size-8 shrink-0 place-items-center rounded-lg text-sm font-bold text-white">
          A
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm leading-tight font-semibold text-slate-900">Asuka</p>
          <p className="truncate text-xs leading-tight text-slate-500">
            {tenantLabel ?? 'Back-office'}
          </p>
        </div>
      </div>

      {groups.map(group => (
        <div key={group.name} className="min-w-0">
          <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            {group.name}
          </p>
          <ul className="space-y-0.5">
            {group.entries.map(entry => {
              const active = pathname === entry.route;
              return (
                <li key={entry.module}>
                  <Link
                    href={entry.route}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors ${
                      active
                        ? 'bg-primary-50 text-primary-700 font-medium'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`size-1.5 rounded-full ${active ? 'bg-primary-600' : 'bg-slate-300'}`}
                    />
                    <span className="truncate">{entry.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
