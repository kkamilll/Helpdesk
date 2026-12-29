import React, { useEffect, useState } from 'react';
import { Ticket, Clock, CheckCircle2, AlertTriangle, Plus, Star, Timer, Users } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { StatusBadge, PriorityBadge, SlaBadge, TagBadge, formatMinutes } from '../components/Badges.jsx';

export function DashboardPage({ onOpenTicket, onGoToTickets }) {
  const { user } = useAuth();
  const isStaff = user.role === 'agent' || user.role === 'admin';
  const [stats, setStats] = useState(null);
  const [recentTickets, setRecentTickets] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([apiRequest('/api/stats'), apiRequest('/api/tickets?limit=6')])
      .then(([statsData, ticketsData]) => {
        if (!active) return;
        setStats(statsData);
        setRecentTickets(ticketsData.tickets || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <div className="text-sm text-slate-500 py-12 text-center">Ładowanie pulpitu...</div>;
  }

  const s = stats?.summary || {
    total: 0,
    active: 0,
    open: 0,
    resolved: 0,
    slaBreached: 0,
    slaCompliancePct: 100,
    avgCsat: null,
    csatCount: 0,
    totalWorklogMinutes: 0,
  };

  const cards = [
    { label: 'Aktywne zgłoszenia', value: s.active, sub: `Nowych: ${s.open}`, icon: Ticket, color: 'bg-indigo-50 text-indigo-600' },
    {
      label: 'Zgodność z SLA',
      value: `${s.slaCompliancePct}%`,
      sub: s.slaBreached > 0 ? `Przekroczone: ${s.slaBreached}` : 'Wszystkie w terminie',
      icon: s.slaBreached > 0 ? AlertTriangle : Clock,
      color: s.slaBreached > 0 ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Satysfakcja (CSAT)',
      value: s.avgCsat ? `${s.avgCsat} / 5` : '-',
      sub: `Liczba ocen: ${s.csatCount}`,
      icon: Star,
      color: 'bg-amber-50 text-amber-600',
    },
    isStaff
      ? {
          label: 'Zarejestrowany czas',
          value: formatMinutes(s.totalWorklogMinutes),
          sub: `Rozwiązanych: ${s.resolved}`,
          icon: Timer,
          color: 'bg-sky-50 text-sky-600',
        }
      : {
          label: 'Rozwiązane / Zamknięte',
          value: s.resolved,
          sub: `Łącznie zgłoszeń: ${s.total}`,
          icon: CheckCircle2,
          color: 'bg-emerald-50 text-emerald-600',
        },
  ];

  const priorityOrder = [
    { key: 'critical', label: 'Krytyczny', bar: 'bg-red-500' },
    { key: 'high', label: 'Wysoki', bar: 'bg-orange-500' },
    { key: 'medium', label: 'Średni', bar: 'bg-sky-500' },
    { key: 'low', label: 'Niski', bar: 'bg-slate-400' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Witaj, {user.fullName}</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {isStaff
              ? 'Centrum operacyjne: kolejka zgłoszeń, SLA, obciążenie agentów i satysfakcja CSAT.'
              : 'Podsumowanie Twoich zgłoszeń wsparcia technicznego.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onGoToTickets(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium shadow-xs transition"
        >
          <Plus className="w-4 h-4" />
          Nowe zgłoszenie
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{c.label}</span>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${c.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-3">{c.value}</div>
              <div className="text-xs text-slate-400 mt-1">{c.sub}</div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent tickets */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Najważniejsze zgłoszenia</h2>
            <button
              type="button"
              onClick={() => onGoToTickets(false)}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Zobacz wszystkie →
            </button>
          </div>
          {recentTickets.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Brak zgłoszeń do wyświetlenia.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentTickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onOpenTicket(t.id)}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-50 transition flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-indigo-600">{t.ticketNumber}</span>
                      <span className="text-sm font-medium text-slate-900 truncate">{t.title}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
                      <span>{t.categoryName}</span>
                      <span>•</span>
                      <span>{t.creatorName}</span>
                      {(t.tags || []).map((tg) => (
                        <TagBadge key={tg.id} tag={tg} />
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <SlaBadge slaDueAt={t.slaDueAt} status={t.status} />
                    <PriorityBadge priority={t.priority} />
                    <StatusBadge status={t.status} />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Analytics column */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5">
            <h2 className="font-semibold text-slate-900 mb-4">Rozkład priorytetów</h2>
            <div className="space-y-3">
              {priorityOrder.map((p) => {
                const count = stats?.byPriority?.[p.key] || 0;
                const pct = s.total > 0 ? Math.round((count / s.total) * 100) : 0;
                return (
                  <div key={p.key}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700">{p.label}</span>
                      <span className="text-slate-500">{count} ({pct}%)</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${p.bar}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5">
            <h2 className="font-semibold text-slate-900 mb-4">Zgłoszenia wg kategorii</h2>
            <div className="space-y-3">
              {(stats?.byCategory || []).map((cat) => {
                const pct = s.total > 0 ? Math.round((cat.count / s.total) * 100) : 0;
                return (
                  <div key={cat.name}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700">{cat.name}</span>
                      <span className="text-slate-500">{cat.count}</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Agent Workload (staff only) */}
      {isStaff && stats?.byAgent?.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
            <Users className="w-4 h-4 text-indigo-600" /> Obciążenie zespołu wsparcia
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {stats.byAgent.map((a) => (
              <div key={a.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="font-medium text-sm text-slate-900">{a.fullName}</div>
                <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                  <div className="bg-white rounded-lg p-2 border border-slate-200">
                    <div className="text-base font-bold text-indigo-600">{a.activeTickets}</div>
                    <div className="text-[10px] text-slate-500">Aktywne</div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-slate-200">
                    <div className="text-base font-bold text-emerald-600">{a.resolvedTickets}</div>
                    <div className="text-[10px] text-slate-500">Rozwiązane</div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-slate-200">
                    <div className="text-sm font-bold text-slate-700">{formatMinutes(a.loggedMinutes)}</div>
                    <div className="text-[10px] text-slate-500">Czas pracy</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
