import React from 'react';
import { AlertTriangle, Clock, Tag as TagIcon } from 'lucide-react';

export const STATUS_LABELS = {
  open: { label: 'Otwarte', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  in_progress: { label: 'W trakcie', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  waiting: { label: 'Oczekuje', cls: 'bg-purple-100 text-purple-800 border-purple-200' },
  resolved: { label: 'Rozwiązane', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  closed: { label: 'Zamknięte', cls: 'bg-slate-200 text-slate-700 border-slate-300' },
};

export const PRIORITY_LABELS = {
  low: { label: 'Niski', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  medium: { label: 'Średni', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  high: { label: 'Wysoki', cls: 'bg-orange-100 text-orange-800 border-orange-200' },
  critical: { label: 'Krytyczny', cls: 'bg-red-100 text-red-800 border-red-200 font-semibold' },
};

export const ROLE_LABELS = {
  user: { label: 'Użytkownik', cls: 'bg-slate-100 text-slate-700' },
  agent: { label: 'Agent', cls: 'bg-indigo-100 text-indigo-800' },
  admin: { label: 'Administrator', cls: 'bg-rose-100 text-rose-800' },
};

export const TAG_COLOR_CLASSES = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
  red: 'bg-red-100 text-red-700 border-red-200',
  rose: 'bg-rose-100 text-rose-700 border-rose-200',
  orange: 'bg-orange-100 text-orange-700 border-orange-200',
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  blue: 'bg-blue-100 text-blue-700 border-blue-200',
  indigo: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  purple: 'bg-purple-100 text-purple-700 border-purple-200',
};

export function StatusBadge({ status }) {
  const cfg = STATUS_LABELS[status] || { label: status, cls: 'bg-slate-100 text-slate-700' };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function PriorityBadge({ priority }) {
  const cfg = PRIORITY_LABELS[priority] || { label: priority, cls: 'bg-slate-100 text-slate-700' };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function RoleBadge({ role }) {
  const cfg = ROLE_LABELS[role] || { label: role, cls: 'bg-slate-100 text-slate-700' };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function TagBadge({ tag, onRemove }) {
  const cls = TAG_COLOR_CLASSES[tag.color] || TAG_COLOR_CLASSES.indigo;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${cls}`}>
      <TagIcon className="w-2.5 h-2.5" />
      {tag.name}
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(tag.id);
          }}
          className="ml-0.5 hover:opacity-70 font-bold"
          aria-label={`Usuń tag ${tag.name}`}
        >
          ×
        </button>
      )}
    </span>
  );
}

export function SlaBadge({ slaDueAt, status }) {
  if (!slaDueAt || status === 'resolved' || status === 'closed') {
    return <span className="text-xs text-slate-400">-</span>;
  }
  const diffMs = new Date(slaDueAt).getTime() - Date.now();
  const isBreached = diffMs < 0;
  const hours = Math.abs(Math.round(diffMs / 3600000));

  if (isBreached) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700 border border-red-200">
        <AlertTriangle className="w-3 h-3" />
        SLA -{hours}h
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
      <Clock className="w-3 h-3" />
      {hours < 1 ? '<1h' : `${hours}h`}
    </span>
  );
}

export function formatMinutes(totalMinutes) {
  const m = Number(totalMinutes) || 0;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

export function formatDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pl-PL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
