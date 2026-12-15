import React, { useEffect, useState, useCallback } from 'react';
import { BookOpen, Search, Plus, Eye, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Modal } from '../components/Modal.jsx';
import { formatDateTime } from '../components/Badges.jsx';

export function KnowledgeBasePage() {
  const { user } = useAuth();
  const isStaff = user.role === 'agent' || user.role === 'admin';

  const [articles, setArticles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ title: '', categoryId: '', content: '', published: true });
  const [error, setError] = useState('');

  const loadArticles = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    const data = await apiRequest(`/api/kb?${params.toString()}`);
    setArticles(data.articles || []);
  }, [search]);

  useEffect(() => {
    apiRequest('/api/categories').then((d) => setCategories(d.categories || []));
  }, []);

  useEffect(() => {
    const t = setTimeout(loadArticles, 200);
    return () => clearTimeout(t);
  }, [loadArticles]);

  const openArticle = async (id) => {
    const data = await apiRequest(`/api/kb/${id}`);
    setSelected(data.article);
    loadArticles();
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/kb', {
        method: 'POST',
        body: {
          title: form.title,
          categoryId: form.categoryId ? Number(form.categoryId) : null,
          content: form.content,
          published: form.published,
        },
      });
      setCreateOpen(false);
      setForm({ title: '', categoryId: '', content: '', published: true });
      loadArticles();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('Czy na pewno chcesz usunąć ten artykuł?')) return;
    await apiRequest(`/api/kb/${id}`, { method: 'DELETE' });
    setSelected(null);
    loadArticles();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Baza wiedzy</h1>
          <p className="text-sm text-slate-500 mt-0.5">Instrukcje, poradniki bezpieczeństwa i odpowiedzi na częste pytania.</p>
        </div>
        {isStaff && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium shadow-xs"
          >
            <Plus className="w-4 h-4" /> Dodaj artykuł
          </button>
        )}
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Przeszukaj bazę wiedzy..."
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-slate-200 text-sm shadow-2xs focus:ring-2 focus:ring-indigo-500 outline-none"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {articles.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => openArticle(a.id)}
            className="text-left bg-white rounded-2xl border border-slate-200 p-5 hover:border-indigo-300 hover:shadow-sm transition"
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                {a.categoryName || 'Ogólne'}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <Eye className="w-3.5 h-3.5" /> {a.views}
              </span>
            </div>
            <h3 className="font-semibold text-slate-900 flex items-start gap-2">
              <BookOpen className="w-4 h-4 text-indigo-500 shrink-0 mt-1" />
              <span>{a.title}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-2 line-clamp-2">{a.content}</p>
            <div className="text-xs text-slate-400 mt-3">
              Autor: {a.authorName} • {formatDateTime(a.updatedAt)}
            </div>
          </button>
        ))}
      </div>

      {/* Article View Modal */}
      <Modal open={Boolean(selected)} title={selected?.title || ''} onClose={() => setSelected(null)}>
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                Kategoria: <strong>{selected.categoryName || 'Ogólne'}</strong> • Autor: {selected.authorName}
              </span>
              <span>Wyświetleń: {selected.views}</span>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
              {selected.content}
            </div>
            {isStaff && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleDelete(selected.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Usuń artykuł
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Create Article Modal */}
      <Modal open={createOpen} title="Nowy artykuł bazy wiedzy" onClose={() => setCreateOpen(false)}>
        {error && <div className="mb-3 p-3 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>}
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Tytuł</label>
            <input
              type="text"
              required
              minLength={4}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Kategoria</label>
            <select
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="">Ogólne</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Treść artykułu</label>
            <textarea
              required
              minLength={10}
              rows={7}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 text-sm"
            >
              Anuluj
            </button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium">
              Zapisz artykuł
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
