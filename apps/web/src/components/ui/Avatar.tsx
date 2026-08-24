'use client';

const avatarTones = [
  'bg-primary-100 text-primary-800',
  'bg-slate-200 text-slate-700',
  'bg-amber-100 text-amber-800',
  'bg-indigo-100 text-indigo-800',
  'bg-rose-100 text-rose-800',
];

const sizeClasses = {
  sm: 'size-7 text-xs',
  md: 'size-9 text-sm',
  lg: 'size-12 text-base',
} as const;

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('');
}

function toneFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) % 997;
  return avatarTones[hash % avatarTones.length];
}

export interface AvatarProps {
  /** Nom d'affichage — tolère undefined/null (sessions incomplètes). */
  name?: string | null;
  size?: keyof typeof sizeClasses;
  src?: string;
  alt?: string;
  className?: string;
}

/** Avatar par initiales — couleur déterministe par nom. */
export function Avatar({ name, size = 'md', src, alt, className = '' }: AvatarProps) {
  const label = name?.trim() ? name : '?';
  if (src) {
    return (
      // Composant générique du kit : doit rester exécutable hors Next.js (Storybook).
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt ?? label}
        className={`shrink-0 rounded-full object-cover ${sizeClasses[size]} ${className}`}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={alt ?? label}
      className={`grid shrink-0 place-items-center rounded-full font-semibold select-none ${toneFor(label)} ${sizeClasses[size]} ${className}`}
    >
      {initials(label) || '?'}
    </span>
  );
}
