import React, { useEffect, useState } from 'react';
import { KeyRound, MonitorSmartphone, Trash2, CheckCircle2, AlertCircle, Camera } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatDateTime } from '../components/Badges.jsx';

export function ProfilePage() {
  const { user, refreshSession } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [status, setStatus] = useState({ type: '', text: '' });
  const [sessions, setSessions] = useState([]);
  const [avatarVersion, setAvatarVersion] = useState(Date.now());
  const [avatarMsg, setAvatarMsg] = useState('');

  const loadSessions = async () => {
    const res = await apiRequest('/api/auth/sessions');
    setSessions(res.sessions || []);
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setStatus({ type: '', text: '' });
    try {
      const res = await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setStatus({ type: 'success', text: res.message });
      loadSessions();
    } catch (err) {
      setStatus({ type: 'error', text: err.message });
    }
  };

  const revokeSession = async (id) => {
    await apiRequest(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    loadSessions();
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarMsg('');
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      await apiRequest('/api/auth/avatar', { method: 'POST', body: fd });
      setAvatarVersion(Date.now());
      await refreshSession();
      setAvatarMsg('Zdjęcie profilowe zostało zaktualizowane.');
    } catch (err) {
      setAvatarMsg(`Błąd: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarMsg('');
    await apiRequest('/api/auth/avatar', { method: 'DELETE' });
    setAvatarVersion(Date.now());
    await refreshSession();
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Bezpieczeństwo konta</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Zdjęcie profilowe, zmiana hasła oraz zarządzanie aktywnymi sesjami logowania.
        </p>
      </div>

      {/* Avatar / Profile Photo */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {user?.hasAvatar ? (
            <img
              src={`/api/auth/avatar/${user.id}?v=${avatarVersion}`}
              alt={user.fullName}
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-indigo-100 text-indigo-700 font-bold text-xl flex items-center justify-center">
              {(user?.fullName || '?').slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <h2 className="font-semibold text-slate-900">Zdjęcie profilowe</h2>
            <p className="text-xs text-slate-500 mt-0.5">PNG, JPG, WEBP lub GIF (maks. 2 MB).</p>
            {avatarMsg && (
              <p className={`text-xs mt-1 ${avatarMsg.startsWith('Błąd') ? 'text-red-600' : 'text-emerald-600'}`}>
                {avatarMsg}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer">
            <Camera className="w-3.5 h-3.5" /> Zmień zdjęcie
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleAvatarUpload}
              className="hidden"
            />
          </label>
          {user?.hasAvatar && (
            <button
              type="button"
              onClick={handleAvatarRemove}
              className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              Usuń
            </button>
          )}
        </div>
      </div>

      {/* Password change */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
          <KeyRound className="w-4 h-4 text-indigo-600" /> Zmiana hasła
        </h2>

        {status.text && (
          <div
            className={`mb-4 p-3 rounded-xl text-sm flex items-center gap-2 ${
              status.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                : 'bg-red-50 border border-red-200 text-red-700'
            }`}
          >
            {status.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {status.text}
          </div>
        )}

        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Obecne hasło</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Nowe hasło</label>
            <input
              type="password"
              required
              minLength={10}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <p className="text-xs text-slate-500 mt-1">
              Min. 10 znaków, wielka i mała litera, cyfra oraz znak specjalny. Zmiana hasła wyloguje wszystkie pozostałe sesje.
            </p>
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
          >
            Zmień hasło
          </button>
        </form>
      </div>

      {/* Active Sessions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
          <MonitorSmartphone className="w-4 h-4 text-indigo-600" /> Aktywne sesje ({sessions.length})
        </h2>
        <div className="space-y-3">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-800 flex items-center gap-2">
                  <span>IP: {s.ip_address || 'nieznane'}</span>
                  {s.isCurrent && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">
                      Bieżąca sesja
                    </span>
                  )}
                </div>
                <div className="text-slate-500 truncate mt-0.5">{s.user_agent || 'Brak danych przeglądarki'}</div>
                <div className="text-slate-400 mt-0.5">
                  Utworzono: {formatDateTime(s.created_at)} • Wygasa: {formatDateTime(s.expires_at)}
                </div>
              </div>
              {!s.isCurrent && (
                <button
                  type="button"
                  onClick={() => revokeSession(s.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-medium shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Unieważnij
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
