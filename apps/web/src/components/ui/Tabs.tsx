'use client';

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem {
  id: string;
  label: ReactNode;
  content: ReactNode;
  badge?: ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  activeId?: string;
  onChange?: (id: string) => void;
  ariaLabel: string;
}

/** Onglets accessibles (WAI-ARIA tabs) — navigation par flèches, badge de compteur. */
export function Tabs({ tabs, activeId, onChange, ariaLabel }: TabsProps) {
  const [internalActive, setInternalActive] = useState(tabs[0]?.id ?? '');
  const active = activeId ?? internalActive;
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function select(id: string): void {
    setInternalActive(id);
    onChange?.(id);
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
    const idx = tabs.findIndex(t => t.id === active);
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else return;
    e.preventDefault();
    const target = tabs[next];
    select(target.id);
    tabRefs.current[target.id]?.focus();
  }

  const current = tabs.find(t => t.id === active);

  return (
    <div>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="inline-flex max-w-full scrollbar-none gap-1 overflow-x-auto rounded-lg bg-slate-900 p-1"
      >
        {tabs.map(tab => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              ref={el => {
                tabRefs.current[tab.id] = el;
              }}
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(tab.id)}
              onKeyDown={onKeyDown}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm transition-all duration-150 ease-out ${
                selected
                  ? 'bg-slate-700 font-semibold text-slate-100 shadow-sm'
                  : 'font-medium text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
              {tab.badge != null ? (
                <span
                  className={`rounded-full px-1.5 text-xs font-semibold ${
                    selected
                      ? 'bg-primary-500/20 text-primary-400'
                      : 'bg-slate-800/70 text-slate-400'
                  }`}
                >
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`panel-${active}`}
        aria-labelledby={`tab-${active}`}
        tabIndex={0}
        className="pt-4 focus:outline-none"
      >
        {current?.content}
      </div>
    </div>
  );
}
