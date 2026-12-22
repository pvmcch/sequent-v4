import { useState } from 'react';

interface AvatarProps {
  src: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
};

export function Avatar({ src, name, size = 'sm', className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .replace(/^(Dr\.|Prof\.)\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase();

  if (failed || !src) {
    return (
      <div
        aria-label={name}
        className={`${SIZE_CLASS[size]} rounded-full bg-slate-200 text-slate-700 font-semibold flex items-center justify-center shrink-0 select-none ${className}`}
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASS[size]} rounded-full object-cover object-top bg-slate-200 shrink-0 ${className}`}
    />
  );
}

export function statusMeta(status: 'verified' | 'conjectured' | 'blocked' | 'literature') {
  switch (status) {
    case 'verified':
      return { glyph: '✓', label: 'Verified', textClass: 'text-emerald-700', stroke: '#15803D', fill: '#ECFDF5' };
    case 'conjectured':
      return { glyph: '◇', label: 'Conjectured', textClass: 'text-amber-700', stroke: '#B45309', fill: '#FFFBEB' };
    case 'blocked':
      return { glyph: '✕', label: 'Blocked', textClass: 'text-rose-700', stroke: '#BE123C', fill: '#FFF1F2' };
    case 'literature':
      return { glyph: '§', label: 'Prior Art', textClass: 'text-indigo-700', stroke: '#4338CA', fill: '#EEF2FF' };
  }
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
