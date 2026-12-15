import React, { useEffect, useState, useCallback } from 'react';
import { Users, ShieldAlert, FolderPlus, Unlock, UserPlus, Download } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { RoleBadge, formatDateTime } from '../components/Badges.jsx';
import { Modal } from '../components/Modal.jsx';

export function AdminPage() {
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [categories, setCategories] = useState([]);
  const [newUserOpen, setNewUserOpen] = useState(false);
  const [userForm, setUserForm] = useState({ email: '', fullName: '', password: '', role: 'agent' });
  const [catForm, setCatForm] = useState({ name: '', description: '' });
  const [msg, setMsg] = useState('');

  const loadAll = useCallback(async () => {
    const [uRes, lRes, cRes] = await Promise.all([
      apiRequest('/api/admin/users'),
      apiRequest('/api/admin/audit-logs?limit=100'),
      apiRequest('/api/categories'),
    ]);
    setUsers(uRes.users || []);
    setLogs(lRes.logs || []);
    setCategories(cRes.categories || []);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const updateUser = async (id, payload) => {
    setMsg('');
    try {
      await apiRequest(`/api/admin/users/${id}`, { method: 'PATCH', body: payload });
      await loadAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const createUser = async (e) => {
    e.preventDefault();
    setMsg('');
    try {
      await apiRequest('/api/admin/users', { method: 'POST', body: userForm });
      setNewUserOpen(false);
      setUserForm({ email: '', fullName: '', password: '', role: 'agent' });
      await loadAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const createCategory = async (e) => {
    e.preventDefault();
    setMsg('');
    try {
      await apiRequest('/api/admin/categories', { method: 'POST', body: catForm });
      setCatForm({ name: '', description: '' });
      await loadAll();
    } catch (err) {
      setMsg(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Panel Administracyjny</h1>
          <p className="text-sm text-slate-500 mt-0.5">Zarządzanie użytkownikami, kategoriami i dziennikiem audytu bezpieczeństwa.</p>
        </div>
        <button
          type="button"
          onClick={() => setNewUserOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
        >
          <UserPlus className="w-4 h-4" /> Dodaj użytkownika
        </button>
      </div>

      {msg && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{msg}</div>}

      <div className="flex gap-2 border-b border-slate-200">
        {[
          { id: 'users', label: 'Użytkownicy', icon: Users },
          { id: 'audit', label: 'Dziennik audytu (Security Log)', icon: ShieldAlert },
          { id: 'categories', label: 'Kategorie', icon: FolderPlus },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition ${
                tab === t.id
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'users' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-3 px-4">Użytkownik</th>
                <th className="py-3 px-4">Rola</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Ostatnie logowanie</th>
                <th className="py-3 px-4">Akcje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isLocked = u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now();
                return (
                  <tr key={u.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{u.fullName}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => updateUser(u.id, { role: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white"
                      >
                        <option value="user">Użytkownik</option>
                        <option value="agent">Agent</option>
                        <option value="admin">Administrator</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            u.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {u.isActive ? 'Aktywny' : 'Nieaktywny'}
                        </span>
                        {isLocked && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                            Zablokowany
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500">{formatDateTime(u.lastLoginAt)}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateUser(u.id, { isActive: !u.isActive })}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs hover:bg-slate-50"
                        >
                          {u.isActive ? 'Dezaktywuj' : 'Aktywuj'}
                        </button>
                        {isLocked && (
                          <button
                            type="button"
                            onClick={() => updateUser(u.id, { unlock: true })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-xs font-medium"
                          >
                            <Unlock className="w-3 h-3" /> Odblokuj
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <a
              href="/api/admin/audit-logs/export"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-medium text-slate-700"
            >
              <Download className="w-3.5 h-3.5" /> Eksportuj dziennik audytu (CSV)
            </a>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="py-3 px-4">Czas</th>
                <th className="py-3 px-4">Akcja</th>
                <th className="py-3 px-4">Użytkownik</th>
                <th className="py-3 px-4">Cel</th>
                <th className="py-3 px-4">IP</th>
                <th className="py-3 px-4">Szczegóły</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 whitespace-nowrap text-slate-500">{formatDateTime(l.createdAt)}</td>
                  <td className="py-2.5 px-4 font-mono font-semibold text-indigo-700">{l.action}</td>
                  <td className="py-2.5 px-4">{l.userEmail || '—'}</td>
                  <td className="py-2.5 px-4">
                    {l.targetType ? `${l.targetType}#${l.targetId}` : '—'}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">{l.ipAddress}</td>
                  <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">{l.details || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">Istniejące kategorie</h2>
            <div className="space-y-2">
              {categories.map((c) => (
                <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="font-medium text-sm text-slate-900">{c.name}</div>
                  <div className="text-xs text-slate-500">{c.description}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 h-fit">
            <h2 className="font-semibold text-slate-900 mb-3">Dodaj nową kategorię</h2>
            <form onSubmit={createCategory} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nazwa</label>
                <input
                  type="text"
                  required
                  value={catForm.name}
                  onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Opis</label>
                <input
                  type="text"
                  value={catForm.description}
                  onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium">
                Dodaj kategorię
              </button>
            </form>
          </div>
        </div>
      )}

      <Modal open={newUserOpen} title="Dodaj nowego użytkownika" onClose={() => setNewUserOpen(false)}>
        <form onSubmit={createUser} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Imię i nazwisko</label>
            <input
              type="text"
              required
              value={userForm.fullName}
              onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Adres e-mail</label>
            <input
              type="email"
              required
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Hasło początkowe</label>
            <input
              type="password"
              required
              minLength={10}
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <p className="text-xs text-slate-400 mt-1">Min. 10 znaków, duża i mała litera, cyfra i znak specjalny.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Rola</label>
            <select
              value={userForm.role}
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="user">Użytkownik</option>
              <option value="agent">Agent</option>
              <option value="admin">Administrator</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setNewUserOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-sm">
              Anuluj
            </button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium">
              Utwórz konto
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
