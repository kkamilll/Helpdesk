import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Plus, Search, MessageSquare, Download, Star, Layers, ImagePlus, X } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { StatusBadge, PriorityBadge, SlaBadge, TagBadge, formatDateTime } from '../components/Badges.jsx';
import { Modal } from '../components/Modal.jsx';

export function TicketsPage({ onOpenTicket, openNewModalInitially = false, onConsumedNewModal }) {
  const { user } = useAuth();
  const isStaff = user.role === 'agent' || user.role === 'admin';

  const [tickets, setTickets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [tags, setTags] = useState([]);
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pagination, setPagination] = useState({ total: 0, pages: 1 });
  const [pageState, setPageState] = useState({ filters: '', page: 1 });
  const lastRequest = useRef(0);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [mineOnly, setMineOnly] = useState(false);

  // Bulk selection state (staff)
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkPriority, setBulkPriority] = useState('');
  const [bulkAssignee, setBulkAssignee] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(openNewModalInitially);
  const [form, setForm] = useState({ title: '', description: '', categoryId: '', priority: 'medium', tagIds: [] });
  const [pendingFiles, setPendingFiles] = useState([]);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (openNewModalInitially) {
      setCreateOpen(true);
      onConsumedNewModal?.();
    }
  }, [openNewModalInitially, onConsumedNewModal]);

  useEffect(() => {
    apiRequest('/api/categories').then((d) => {
      setCategories(d.categories || []);
      if (d.categories?.length) {
        setForm((prev) => ({ ...prev, categoryId: prev.categoryId || String(d.categories[0].id) }));
      }
    });
    apiRequest('/api/tags').then((d) => setTags(d.tags || []));
    if (isStaff) {
      apiRequest('/api/agents').then((d) => setAgents(d.agents || [])).catch(() => {});
    }
  }, [isStaff]);

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (statusFilter) params.set('status', statusFilter);
    if (priorityFilter) params.set('priority', priorityFilter);
    if (tagFilter) params.set('tagId', tagFilter);
    if (mineOnly) params.set('mine', 'true');
    return params.toString();
  }, [search, statusFilter, priorityFilter, tagFilter, mineOnly]);

  // Changing any filter goes back to the first page
  const filters = buildQueryString();
  const page = pageState.filters === filters ? pageState.page : 1;
  const goToPage = (next) => setPageState({ filters, page: next });

  const loadTickets = useCallback(async () => {
    const request = ++lastRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const data = await apiRequest(`/api/tickets?${filters ? `${filters}&` : ''}page=${page}`);
      if (request !== lastRequest.current) return; // a newer search is already running
      setTickets(data.tickets || []);
      setPagination(data.pagination);
      setSelectedIds([]);
      if (page > data.pagination.pages) setPageState({ filters, page: data.pagination.pages });
    } catch (err) {
      if (request === lastRequest.current) setLoadError(err.message);
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    const t = setTimeout(loadTickets, 200);
    return () => clearTimeout(t);
  }, [loadTickets]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === tickets.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(tickets.map((t) => t.id));
    }
  };

  const handleBulkApply = async () => {
    if (!selectedIds.length) return;
    const payload = { ticketIds: selectedIds };
    if (bulkStatus) payload.status = bulkStatus;
    if (bulkPriority) payload.priority = bulkPriority;
    if (bulkAssignee === 'unassign') payload.assignedTo = null;
    else if (bulkAssignee) payload.assignedTo = Number(bulkAssignee);

    if (payload.status === undefined && payload.priority === undefined && payload.assignedTo === undefined) {
      return;
    }

    setBulkSaving(true);
    try {
      await apiRequest('/api/tickets/bulk', { method: 'POST', body: payload });
      setBulkStatus('');
      setBulkPriority('');
      setBulkAssignee('');
      await loadTickets();
    } catch (err) {
      alert(err.message);
    } finally {
      setBulkSaving(false);
    }
  };

  const toggleFormTag = (tagId) => {
    setForm((prev) => ({
      ...prev,
      tagIds: prev.tagIds.includes(tagId) ? prev.tagIds.filter((id) => id !== tagId) : [...prev.tagIds, tagId],
    }));
  };

  const addPendingFiles = (fileList) => {
    const incoming = Array.from(fileList || []).slice(0, 5 - pendingFiles.length);
    if (!incoming.length) return;
    const mapped = incoming.map((file) => ({
      file,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    }));
    setPendingFiles((prev) => [...prev, ...mapped].slice(0, 5));
  };

  const removePendingFile = (idx) => {
    setPendingFiles((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const res = await apiRequest('/api/tickets', {
        method: 'POST',
        body: {
          title: form.title,
          description: form.description,
          categoryId: Number(form.categoryId),
          priority: form.priority,
          tagIds: form.tagIds,
        },
      });
      if (pendingFiles.length > 0) {
        const fd = new FormData();
        for (const pf of pendingFiles) {
          fd.append('files', pf.file);
        }
        try {
          await apiRequest(`/api/tickets/${res.ticket.id}/attachments`, { method: 'POST', body: fd });
        } catch (err) {
          // The ticket already exists: open it instead of keeping the form, which would create a duplicate
          alert(`Zgłoszenie ${res.ticket.ticketNumber} zostało utworzone, ale bez załączników. ${err.message}`);
        }
      }
      pendingFiles.forEach((pf) => pf.previewUrl && URL.revokeObjectURL(pf.previewUrl));
      setPendingFiles([]);
      setCreateOpen(false);
      setForm({
        title: '',
        description: '',
        categoryId: categories[0] ? String(categories[0].id) : '',
        priority: 'medium',
        tagIds: [],
      });
      onOpenTicket(res.ticket.id);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const exportUrl = `/api/tickets/export${filters ? `?${filters}` : ''}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Zgłoszenia</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {isStaff ? 'Zarządzaj zgłoszeniami, wykonuj akcje zbiorcze i eksportuj raporty.' : 'Lista Twoich zgłoszeń do działu wsparcia.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isStaff && (
            <a
              href={exportUrl}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-sm font-medium transition"
            >
              <Download className="w-4 h-4" />
              Eksport CSV
            </a>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium shadow-xs transition"
          >
            <Plus className="w-4 h-4" />
            Nowe zgłoszenie
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj po numerze (HD-...), temacie lub opisie..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">Wszystkie statusy</option>
          <option value="open">Otwarte</option>
          <option value="in_progress">W trakcie</option>
          <option value="waiting">Oczekuje</option>
          <option value="resolved">Rozwiązane</option>
          <option value="closed">Zamknięte</option>
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">Wszystkie priorytety</option>
          <option value="critical">Krytyczny</option>
          <option value="high">Wysoki</option>
          <option value="medium">Średni</option>
          <option value="low">Niski</option>
        </select>

        <select
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">Wszystkie tagi</option>
          {tags.map((tg) => (
            <option key={tg.id} value={tg.id}>
              #{tg.name}
            </option>
          ))}
        </select>

        {isStaff && (
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer px-2">
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={(e) => setMineOnly(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Moje
          </label>
        )}
      </div>

      {/* Bulk Action Bar (staff) */}
      {isStaff && selectedIds.length > 0 && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-indigo-900">
            <Layers className="w-4 h-4 text-indigo-600" />
            Zaznaczono: {selectedIds.length}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs"
            >
              <option value="">Zmień status...</option>
              <option value="open">Otwarte</option>
              <option value="in_progress">W trakcie</option>
              <option value="waiting">Oczekuje</option>
              <option value="resolved">Rozwiązane</option>
              <option value="closed">Zamknięte</option>
            </select>
            <select
              value={bulkPriority}
              onChange={(e) => setBulkPriority(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs"
            >
              <option value="">Zmień priorytet...</option>
              <option value="critical">Krytyczny</option>
              <option value="high">Wysoki</option>
              <option value="medium">Średni</option>
              <option value="low">Niski</option>
            </select>
            <select
              value={bulkAssignee}
              onChange={(e) => setBulkAssignee(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs"
            >
              <option value="">Przypisz agenta...</option>
              <option value="unassign">- Usuń przypisanie -</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={bulkSaving}
              onClick={handleBulkApply}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium disabled:opacity-60"
            >
              {bulkSaving ? 'Zapisywanie...' : 'Zastosuj'}
            </button>
          </div>
        </div>
      )}

      {loadError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{loadError}</div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
              {isStaff && (
                <th className="py-3 px-3 w-10">
                  <input
                    type="checkbox"
                    checked={tickets.length > 0 && selectedIds.length === tickets.length}
                    onChange={toggleSelectAll}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                </th>
              )}
              <th className="py-3 px-4">Numer</th>
              <th className="py-3 px-4">Temat i tagi</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Priorytet</th>
              <th className="py-3 px-4">SLA</th>
              <th className="py-3 px-4">Przypisany</th>
              <th className="py-3 px-4">Aktualizacja</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {loading ? (
              <tr>
                <td colSpan={isStaff ? 8 : 7} className="py-10 text-center text-slate-500">
                  Ładowanie zgłoszeń...
                </td>
              </tr>
            ) : tickets.length === 0 ? (
              <tr>
                <td colSpan={isStaff ? 8 : 7} className="py-10 text-center text-slate-500">
                  Nie znaleziono zgłoszeń spełniających kryteria.
                </td>
              </tr>
            ) : (
              tickets.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => onOpenTicket(t.id)}
                  className="hover:bg-indigo-50/40 cursor-pointer transition"
                >
                  {isStaff && (
                    <td className="py-3.5 px-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(t.id)}
                        onChange={() => toggleSelect(t.id)}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                    </td>
                  )}
                  <td className="py-3.5 px-4 font-mono text-xs font-semibold text-indigo-600 whitespace-nowrap">
                    {t.ticketNumber}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-slate-900">{t.title}</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
                      <span>{t.categoryName}</span>
                      <span>•</span>
                      <span>{t.creatorName}</span>
                      {t.commentCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <MessageSquare className="w-3 h-3" /> {t.commentCount}
                        </span>
                      )}
                      {t.csatRating && (
                        <span className="inline-flex items-center gap-0.5 text-amber-600 font-semibold">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> {t.csatRating}/5
                        </span>
                      )}
                      {(t.tags || []).map((tg) => (
                        <TagBadge key={tg.id} tag={tg} />
                      ))}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <PriorityBadge priority={t.priority} />
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <SlaBadge slaDueAt={t.slaDueAt} status={t.status} />
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {t.assigneeName || <span className="text-slate-400 italic">Nieprzypisane</span>}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                    {formatDateTime(t.updatedAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pagination.pages > 1 && (
        <div className="flex items-center justify-between gap-3 text-sm text-slate-600">
          <span>
            Strona {page} z {pagination.pages} (łącznie zgłoszeń: {pagination.total})
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => goToPage(page - 1)}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 font-medium disabled:opacity-50"
            >
              Poprzednia
            </button>
            <button
              type="button"
              disabled={loading || page >= pagination.pages}
              onClick={() => goToPage(page + 1)}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 font-medium disabled:opacity-50"
            >
              Następna
            </button>
          </div>
        </div>
      )}

      {/* New Ticket Modal */}
      <Modal open={createOpen} title="Nowe zgłoszenie" onClose={() => setCreateOpen(false)}>
        {formError && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{formError}</div>
        )}
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Temat zgłoszenia</label>
            <input
              type="text"
              required
              minLength={4}
              maxLength={180}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Np. Problem z logowaniem do poczty"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Kategoria</label>
              <select
                required
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Priorytet</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="low">Niski (SLA 72h)</option>
                <option value="medium">Średni (SLA 24h)</option>
                <option value="high">Wysoki (SLA 8h)</option>
                <option value="critical">Krytyczny (SLA 4h)</option>
              </select>
            </div>
          </div>

          {tags.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Tagi (opcjonalnie)</label>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tg) => {
                  const active = form.tagIds.includes(tg.id);
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() => toggleFormTag(tg.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      #{tg.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Szczegółowy opis</label>
            <textarea
              required
              minLength={10}
              maxLength={5000}
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              onPaste={(e) => {
                const items = Array.from(e.clipboardData?.items || []);
                const imgs = items.filter((i) => i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean);
                if (imgs.length) addPendingFiles(imgs);
              }}
              placeholder="Opisz dokładnie problem... (możesz tu też wkleić zrzut ekranu przez Ctrl+V)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Zdjęcia i załączniki (opcjonalnie, maks. 5 plików po 5 MB)
            </label>
            <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-xl border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50 hover:bg-indigo-50/30 cursor-pointer transition">
              <ImagePlus className="w-5 h-5 text-indigo-500" />
              <span className="text-xs font-medium text-slate-700">Kliknij, aby dodać zdjęcia lub pliki (PNG, JPG, WEBP, GIF, PDF, LOG)</span>
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.log,.csv"
                onChange={(e) => {
                  addPendingFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
            {pendingFiles.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mt-2.5">
                {pendingFiles.map((pf, idx) => (
                  <div key={idx} className="relative group rounded-lg border border-slate-200 overflow-hidden bg-slate-100 h-16 flex items-center justify-center">
                    {pf.previewUrl ? (
                      <img src={pf.previewUrl} alt={pf.file.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[10px] text-slate-600 px-1 truncate">{pf.file.name}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => removePendingFile(idx)}
                      className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-slate-900/75 text-white hover:bg-red-600"
                      aria-label="Usuń plik"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60"
            >
              {saving ? 'Wysyłanie...' : 'Utwórz zgłoszenie'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
