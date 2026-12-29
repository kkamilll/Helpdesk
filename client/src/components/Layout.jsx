import React, { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck,
  LayoutDashboard,
  Ticket,
  BookOpen,
  Settings,
  UserCircle,
  LogOut,
  Bell,
  Zap,
  CheckCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../api/client.js';
import { RoleBadge, formatDateTime } from './Badges.jsx';

export function Layout({ activeTab, onNavigate, onOpenTicket, children }) {
  const { user, logout } = useAuth();
  const isStaff = user?.role === 'agent' || user?.role === 'admin';

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bellOpen, setBellOpen] = useState(false);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await apiRequest('/api/notifications');
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 20000);
    return () => clearInterval(timer);
  }, [loadNotifications]);

  const handleOpenNotification = async (n) => {
    if (!n.isRead) {
      await apiRequest(`/api/notifications/${n.id}/read`, { method: 'PATCH' });
      loadNotifications();
    }
    setBellOpen(false);
    if (n.ticketId && onOpenTicket) {
      onOpenTicket(n.ticketId);
    }
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    loadNotifications();
  };

  const navItems = [
    { id: 'dashboard', label: 'Pulpit', icon: LayoutDashboard },
    { id: 'tickets', label: 'Zgłoszenia', icon: Ticket },
    { id: 'kb', label: 'Baza wiedzy', icon: BookOpen },
    ...(isStaff ? [{ id: 'macros', label: 'Szablony i Tagi', icon: Zap }] : []),
    ...(user?.role === 'admin' ? [{ id: 'admin', label: 'Administracja', icon: Settings }] : []),
    { id: 'profile', label: 'Bezpieczeństwo konta', icon: UserCircle },
  ];

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="px-5 py-5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500 flex items-center justify-center shadow-sm">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="font-bold text-base tracking-tight">SecureDesk</div>
              <div className="text-xs text-slate-400">Enterprise Helpdesk</div>
            </div>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setBellOpen((o) => !o)}
              className="relative p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
              aria-label="Powiadomienia"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute left-0 mt-2 w-80 bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">Powiadomienia ({unreadCount})</span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700"
                    >
                      <CheckCheck className="w-3.5 h-3.5" /> Oznacz wszystkie
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">Brak powiadomień.</div>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => handleOpenNotification(n)}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition ${
                          n.isRead ? 'opacity-70' : 'bg-indigo-50/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">{n.title}</span>
                          {!n.isRead && <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />}
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                        <div className="text-[10px] text-slate-400 mt-1">{formatDateTime(n.createdAt)}</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="flex items-center gap-3 mb-3">
            {user?.hasAvatar ? (
              <img
                src={`/api/auth/avatar/${user.id}?v=${user.avatarVersion}`}
                alt={user.fullName}
                className="w-10 h-10 rounded-xl object-cover border border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-slate-800 text-indigo-300 font-bold text-xs flex items-center justify-center shrink-0">
                {(user?.fullName || '?').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-medium text-white truncate">{user?.fullName}</div>
              <div className="text-xs text-slate-400 truncate">{user?.email}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 mb-3">
            <RoleBadge role={user?.role} />
          </div>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Wyloguj się
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-y-auto">
        <div className="max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
