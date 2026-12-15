import React, { useEffect, useState, useCallback } from 'react';
import { Zap, Plus, Trash2, Tag } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { TagBadge } from '../components/Badges.jsx';

const COLOR_OPTIONS = ['indigo', 'blue', 'red', 'rose', 'orange', 'amber', 'emerald', 'purple', 'slate'];

export function MacrosPage() {
  const [macros, setMacros] = useState([]);
  const [tags, setTags] = useState([]);
  const [categories, setCategories] = useState([]);

  const [macroForm, setMacroForm] = useState({ title: '', shortcut: '/', body: '', categoryId: '' });
  const [tagForm, setTagForm] = useState({ name: '', color: 'indigo' });
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    const [mRes, tRes, cRes] = await Promise.all([
      apiRequest('/api/macros'),
      apiRequest('/api/tags'),
      apiRequest('/api/categories'),
    ]);
    setMacros(mRes.macros || []);
    setTags(tRes.tags || []);
    setCategories(cRes.categories || []);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateMacro = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/macros', {
        method: 'POST',
        body: {
          title: macroForm.title,
          shortcut: macroForm.shortcut,
          body: macroForm.body,
          categoryId: macroForm.categoryId ? Number(macroForm.categoryId) : null,
        },
      });
      setMacroForm({ title: '', shortcut: '/', body: '', categoryId: '' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteMacro = async (id) => {
    if (!confirm('Usunąć ten szablon odpowiedzi?')) return;
    await apiRequest(`/api/macros/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  const handleCreateTag = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/tags', { method: 'POST', body: tagForm });
      setTagForm({ name: '', color: 'indigo' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Szablony odpowiedzi (Makra) i Tagi</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Przyspiesz obsługę zgłoszeń gotowymi odpowiedziami ze zmiennymi{' '}
          <code className="px-1.5 py-0.5 rounded bg-slate-200 text-xs">{'{{ticketNumber}}'}</code> i{' '}
          <code className="px-1.5 py-0.5 rounded bg-slate-200 text-xs">{'{{userName}}'}</code>.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Macros list + form */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
              <Zap className="w-4 h-4 text-indigo-600" /> Nowy szablon odpowiedzi
            </h2>
            <form onSubmit={handleCreateMacro} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Tytuł szablonu"
                  value={macroForm.title}
                  onChange={(e) => setMacroForm({ ...macroForm, title: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="/skrot"
                  value={macroForm.shortcut}
                  onChange={(e) => setMacroForm({ ...macroForm, shortcut: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
                <select
                  value={macroForm.categoryId}
                  onChange={(e) => setMacroForm({ ...macroForm, categoryId: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">Wszystkie kategorie</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={3}
                required
                placeholder="Treść szablonu (możesz użyć {{ticketNumber}} oraz {{userName}})..."
                value={macroForm.body}
                onChange={(e) => setMacroForm({ ...macroForm, body: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
              >
                <Plus className="w-4 h-4" /> Dodaj szablon
              </button>
            </form>
          </div>

          <div className="space-y-3">
            {macros.map((m) => (
              <div key={m.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                        {m.shortcut}
                      </span>
                      <span className="font-semibold text-slate-900 text-sm">{m.title}</span>
                      {m.categoryName && (
                        <span className="text-xs text-slate-400">• {m.categoryName}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteMacro(m.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                    aria-label="Usuń szablon"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-600 whitespace-pre-wrap mt-2.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  {m.body}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Tags management */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
              <Tag className="w-4 h-4 text-indigo-600" /> Zarządzanie tagami
            </h2>
            <form onSubmit={handleCreateTag} className="space-y-3 mb-5">
              <input
                type="text"
                required
                minLength={2}
                maxLength={30}
                placeholder="Nazwa tagu (np. Pilne)"
                value={tagForm.name}
                onChange={(e) => setTagForm({ ...tagForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <select
                value={tagForm.color}
                onChange={(e) => setTagForm({ ...tagForm, color: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {COLOR_OPTIONS.map((col) => (
                  <option key={col} value={col}>
                    Kolor: {col}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium"
              >
                Dodaj tag
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {tags.map((tg) => (
                <TagBadge key={tg.id} tag={tg} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
