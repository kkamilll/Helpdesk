import React, { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft,
  Paperclip,
  Send,
  Lock,
  Download,
  Upload,
  History,
  CheckSquare,
  Square,
  Trash2,
  Timer,
  Star,
  Zap,
  UserCheck,
  AlertOctagon,
  CheckCircle2,
  Plus,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  StatusBadge,
  PriorityBadge,
  SlaBadge,
  STATUS_LABELS,
  PRIORITY_LABELS,
  RoleBadge,
  TagBadge,
  formatDateTime,
  formatMinutes,
} from '../components/Badges.jsx';

const HISTORY_LABELS = {
  created: 'Utworzono zgłoszenie',
  title_changed: 'Temat',
  description_changed: 'Opis',
  status_changed: 'Status',
  priority_changed: 'Priorytet',
  category_changed: 'Kategoria',
  assigned_changed: 'Przypisany agent',
};

function historyValue(action, value) {
  if (action === 'status_changed' || action === 'created') return STATUS_LABELS[value]?.label || value;
  if (action === 'priority_changed') return PRIORITY_LABELS[value]?.label || value;
  return value;
}

export function TicketDetailPage({ ticketId, onBack }) {
  const { user } = useAuth();
  const isStaff = user.role === 'agent' || user.role === 'admin';

  const [data, setData] = useState(null);
  const [agents, setAgents] = useState([]);
  const [allTags, setAllTags] = useState([]);
  const [macros, setMacros] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [commentBody, setCommentBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [lightboxImg, setLightboxImg] = useState(null);

  // Checklist & Worklog & CSAT states
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [worklogMinutes, setWorklogMinutes] = useState('15');
  const [worklogNote, setWorklogNote] = useState('');
  const [csatStars, setCsatStars] = useState(5);
  const [csatComment, setCsatComment] = useState('');
  const [csatSaved, setCsatSaved] = useState(false);

  const loadTicket = useCallback(async () => {
    try {
      const res = await apiRequest(`/api/tickets/${ticketId}`);
      setData(res);
      if (res.rating) {
        setCsatStars(res.rating.rating);
        setCsatComment(res.rating.comment || '');
      }
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    loadTicket();
    apiRequest('/api/tags').then((r) => setAllTags(r.tags || [])).catch(() => {});
    if (isStaff) {
      apiRequest('/api/agents').then((res) => setAgents(res.agents || [])).catch(() => {});
      apiRequest('/api/macros').then((res) => setMacros(res.macros || [])).catch(() => {});
    }
  }, [loadTicket, isStaff]);

  /** Runs a change, then reloads the ticket; a failure is shown to the user. */
  const runAction = async (action) => {
    try {
      await action();
      await loadTicket();
    } catch (err) {
      alert(err.message);
    }
  };

  const handlePatch = (payload) =>
    runAction(() => apiRequest(`/api/tickets/${ticketId}`, { method: 'PATCH', body: payload }));

  const handleComment = async (e) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setSubmittingComment(true);
    try {
      await apiRequest(`/api/tickets/${ticketId}/comments`, {
        method: 'POST',
        body: { body: commentBody, isInternal: isStaff ? isInternal : false },
      });
      setCommentBody('');
      setIsInternal(false);
      await loadTicket();
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmittingComment(false);
    }
  };

  const insertMacro = (macroId) => {
    const m = macros.find((x) => x.id === Number(macroId));
    if (!m || !data?.ticket) return;
    const expanded = m.body
      .replaceAll('{{ticketNumber}}', data.ticket.ticketNumber)
      .replaceAll('{{userName}}', data.ticket.creatorName);
    setCommentBody((prev) => (prev ? `${prev}\n\n${expanded}` : expanded));
  };

  const uploadFiles = async (fileList) => {
    const list = Array.from(fileList || []).slice(0, 5);
    if (!list.length) return;
    setUploading(true);
    setUploadMsg('');
    try {
      const fd = new FormData();
      for (const f of list) {
        fd.append('files', f);
      }
      await apiRequest(`/api/tickets/${ticketId}/attachments`, { method: 'POST', body: fd });
      setUploadMsg(list.length === 1 ? 'Plik został bezpiecznie dodany.' : `Dodano ${list.length} plików.`);
      await loadTicket();
    } catch (err) {
      setUploadMsg(`Błąd: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleUpload = async (e) => {
    await uploadFiles(e.target.files);
    e.target.value = '';
  };

  const handleAddTag = async (tagId) => {
    if (!tagId) return;
    await runAction(() => apiRequest(`/api/tickets/${ticketId}/tags`, { method: 'POST', body: { tagId: Number(tagId) } }));
  };

  const handleRemoveTag = async (tagId) => {
    await runAction(() => apiRequest(`/api/tickets/${ticketId}/tags/${tagId}`, { method: 'DELETE' }));
  };

  const handleAddChecklist = async (e) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    await runAction(async () => {
      await apiRequest(`/api/tickets/${ticketId}/checklist`, { method: 'POST', body: { title: newTaskTitle } });
      setNewTaskTitle('');
    });
  };

  const handleToggleChecklist = async (item) => {
    await runAction(() =>
      apiRequest(`/api/tickets/${ticketId}/checklist/${item.id}`, { method: 'PATCH', body: { isDone: !item.isDone } })
    );
  };

  const handleDeleteChecklist = async (itemId) => {
    await runAction(() => apiRequest(`/api/tickets/${ticketId}/checklist/${itemId}`, { method: 'DELETE' }));
  };

  const handleAddWorklog = async (e) => {
    e.preventDefault();
    await runAction(async () => {
      await apiRequest(`/api/tickets/${ticketId}/worklogs`, {
        method: 'POST',
        body: { minutes: Number(worklogMinutes), note: worklogNote },
      });
      setWorklogMinutes('15');
      setWorklogNote('');
    });
  };

  const handleSubmitRating = async (e) => {
    e.preventDefault();
    await runAction(async () => {
      await apiRequest(`/api/tickets/${ticketId}/rating`, {
        method: 'POST',
        body: { rating: csatStars, comment: csatComment },
      });
      setCsatSaved(true);
    });
  };

  if (loading) return <div className="py-12 text-center text-sm text-slate-500">Ładowanie zgłoszenia...</div>;
  if (error || !data) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-indigo-600">
          <ArrowLeft className="w-4 h-4" /> Wróć do listy
        </button>
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error || 'Nie znaleziono zgłoszenia.'}
        </div>
      </div>
    );
  }

  const { ticket, comments, attachments, history, checklist = [], worklogs = [], rating } = data;
  const totalMinutes = worklogs.reduce((acc, w) => acc + w.minutes, 0);
  const doneTasks = checklist.filter((i) => i.isDone).length;
  const availableTags = allTags.filter((tg) => !(ticket.tags || []).some((x) => x.id === tg.id));
  const canRate = ticket.createdBy === user.id && ['resolved', 'closed'].includes(ticket.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-indigo-600 transition"
        >
          <ArrowLeft className="w-4 h-4" /> Powrót do listy zgłoszeń
        </button>

        {isStaff && (
          <div className="flex flex-wrap items-center gap-2">
            {ticket.assignedTo !== user.id && (
              <button
                type="button"
                onClick={() => handlePatch({ assignedTo: user.id, status: ticket.status === 'open' ? 'in_progress' : ticket.status })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-medium border border-indigo-200"
              >
                <UserCheck className="w-3.5 h-3.5" /> Przypisz do mnie
              </button>
            )}
            {ticket.priority !== 'critical' && (
              <button
                type="button"
                onClick={() => handlePatch({ priority: 'critical' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-medium border border-red-200"
              >
                <AlertOctagon className="w-3.5 h-3.5" /> Eskaluj
              </button>
            )}
            {!['resolved', 'closed'].includes(ticket.status) && (
              <button
                type="button"
                onClick={() => handlePatch({ status: 'resolved' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Oznacz jako rozwiązane
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Thread */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700">
                {ticket.ticketNumber}
              </span>
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.priority} />
              <SlaBadge slaDueAt={ticket.slaDueAt} status={ticket.status} />
            </div>
            <h1 className="text-xl font-bold text-slate-900">{ticket.title}</h1>
            <div className="text-xs text-slate-500 mt-1.5">
              Zgłoszono przez <span className="font-medium text-slate-700">{ticket.creatorName}</span> ({ticket.creatorEmail}) •{' '}
              {formatDateTime(ticket.createdAt)}
            </div>

            {/* Tags row */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {(ticket.tags || []).map((tg) => (
                <TagBadge key={tg.id} tag={tg} onRemove={isStaff ? handleRemoveTag : undefined} />
              ))}
              {isStaff && availableTags.length > 0 && (
                <select
                  value=""
                  onChange={(e) => handleAddTag(e.target.value)}
                  className="px-2 py-0.5 rounded-md border border-dashed border-slate-300 text-[11px] text-slate-600 bg-white"
                >
                  <option value="">+ Dodaj tag</option>
                  {availableTags.map((tg) => (
                    <option key={tg.id} value={tg.id}>
                      #{tg.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
              {ticket.description}
            </div>
          </div>

          {/* CSAT Satisfaction Widget */}
          {(canRate || rating) && (
            <div className="bg-amber-50/70 rounded-2xl border border-amber-200 p-5">
              <h2 className="text-sm font-semibold text-amber-950 flex items-center gap-2 mb-2">
                <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                Ocena satysfakcji ze wsparcia (CSAT)
              </h2>
              {canRate ? (
                <form onSubmit={handleSubmitRating} className="space-y-3">
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCsatStars(n)}
                        className="p-1 transition hover:scale-110"
                        aria-label={`Ocena ${n}`}
                      >
                        <Star
                          className={`w-6 h-6 ${n <= csatStars ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`}
                        />
                      </button>
                    ))}
                    <span className="text-xs font-semibold text-amber-900 ml-2">{csatStars} / 5</span>
                  </div>
                  <input
                    type="text"
                    value={csatComment}
                    onChange={(e) => setCsatComment(e.target.value)}
                    placeholder="Opcjonalna opinia na temat obsługi zgłoszenia..."
                    className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-sm"
                  />
                  <div className="flex items-center gap-3">
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium"
                    >
                      {rating ? 'Zaktualizuj ocenę' : 'Wyślij ocenę'}
                    </button>
                    {csatSaved && <span className="text-xs text-emerald-700 font-medium">Dziękujemy za ocenę!</span>}
                  </div>
                </form>
              ) : (
                <div className="text-sm text-amber-900">
                  Ocena klienta: <strong>{rating.rating} / 5 ★</strong>
                  {rating.comment && <p className="text-xs text-amber-800 mt-1">„{rating.comment}”</p>}
                </div>
              )}
            </div>
          )}

          {/* Checklist / Subtasks */}
          {(isStaff || checklist.length > 0) && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-indigo-600" />
                  Lista kontrolna ({doneTasks}/{checklist.length})
                </h2>
                {checklist.length > 0 && (
                  <span className="text-xs font-medium text-indigo-600">
                    {Math.round((doneTasks / checklist.length) * 100)}%
                  </span>
                )}
              </div>
              {checklist.length > 0 && (
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 transition-all"
                    style={{ width: `${Math.round((doneTasks / checklist.length) * 100)}%` }}
                  />
                </div>
              )}
              <div className="space-y-2">
                {checklist.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
                    <button
                      type="button"
                      disabled={!isStaff}
                      onClick={() => isStaff && handleToggleChecklist(item)}
                      className="flex items-center gap-2.5 text-left min-w-0"
                    >
                      {item.isDone ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className={item.isDone ? 'line-through text-slate-400' : 'text-slate-800'}>
                        {item.title}
                      </span>
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => handleDeleteChecklist(item.id)}
                        className="text-slate-400 hover:text-red-600 p-1"
                        aria-label="Usuń krok"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {isStaff && (
                <form onSubmit={handleAddChecklist} className="flex gap-2 pt-2">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="Dodaj krok do wykonania..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" /> Dodaj
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Attachments & Photo Gallery */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              uploadFiles(e.dataTransfer.files);
            }}
            className={`bg-white rounded-2xl border p-5 shadow-2xs transition ${
              dragActive ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-slate-500" />
                Zdjęcia i załączniki ({attachments.length})
              </h2>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-xs font-medium text-indigo-700 cursor-pointer transition">
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Przesyłanie...' : 'Dodaj zdjęcia / pliki'}
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.log,.csv"
                  onChange={handleUpload}
                  disabled={uploading}
                  className="hidden"
                />
              </label>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Przeciągnij i upuść pliki tutaj lub wklej zrzut ekranu (Ctrl+V) w polu odpowiedzi. Dozwolone: PNG, JPG, WEBP, GIF, PDF, TXT, LOG, CSV (maks. 5 MB).
            </p>
            {uploadMsg && (
              <div className={`mb-3 text-xs px-3 py-2 rounded-lg ${uploadMsg.startsWith('Błąd') ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
                {uploadMsg}
              </div>
            )}

            {attachments.length === 0 ? (
              <div className="text-xs text-slate-400 italic">Brak zdjęć ani załączników.</div>
            ) : (
              <div className="space-y-4">
                {/* Inline Photo Gallery */}
                {attachments.some((a) => a.isImage) && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {attachments
                      .filter((a) => a.isImage)
                      .map((img) => {
                        const inlineUrl = `/api/tickets/${ticket.id}/attachments/${img.id}?inline=1`;
                        const downloadUrl = `/api/tickets/${ticket.id}/attachments/${img.id}`;
                        return (
                          <div
                            key={img.id}
                            className="group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxImg({ url: inlineUrl, downloadUrl, name: img.originalName })}
                              className="block w-full h-32 overflow-hidden"
                            >
                              <img
                                src={inlineUrl}
                                alt={img.originalName}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                              />
                            </button>
                            <div className="px-2.5 py-1.5 bg-white flex items-center justify-between gap-2 text-[11px]">
                              <span className="truncate text-slate-700 font-medium flex items-center gap-1">
                                <ImageIcon className="w-3 h-3 text-indigo-500 shrink-0" />
                                {img.originalName}
                              </span>
                              <a
                                href={downloadUrl}
                                className="text-indigo-600 hover:text-indigo-800 shrink-0"
                                title="Pobierz"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}

                {/* Non-image files */}
                {attachments.some((a) => !a.isImage) && (
                  <div className="space-y-2">
                    {attachments
                      .filter((a) => !a.isImage)
                      .map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 truncate">{att.originalName}</div>
                            <div className="text-slate-400">
                              {(att.sizeBytes / 1024).toFixed(1)} KB • {att.uploaderName}
                            </div>
                          </div>
                          <a
                            href={`/api/tickets/${ticket.id}/attachments/${att.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-indigo-50 text-indigo-600 font-medium shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" /> Pobierz
                          </a>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Fullscreen Image Lightbox */}
          {lightboxImg && (
            <div
              onClick={() => setLightboxImg(null)}
              className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative max-w-4xl max-h-[90vh] flex flex-col bg-slate-900 rounded-2xl overflow-hidden border border-slate-700 shadow-2xl"
              >
                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-white text-xs">
                  <span className="truncate font-medium">{lightboxImg.name}</span>
                  <div className="flex items-center gap-3">
                    <a
                      href={lightboxImg.downloadUrl}
                      className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200"
                    >
                      <Download className="w-3.5 h-3.5" /> Pobierz oryginał
                    </a>
                    <button
                      type="button"
                      onClick={() => setLightboxImg(null)}
                      className="p-1 rounded-lg hover:bg-slate-800"
                      aria-label="Zamknij podgląd"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <img
                  src={lightboxImg.url}
                  alt={lightboxImg.name}
                  className="max-h-[80vh] w-auto object-contain bg-black"
                />
              </div>
            </div>
          )}

          {/* Comments + Canned Responses */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Konwersacja ({comments.length})</h2>
            <div className="space-y-3">
              {comments.length === 0 ? (
                <p className="text-sm text-slate-400 italic">Brak komentarzy. Dodaj pierwszą odpowiedź poniżej.</p>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    className={`p-4 rounded-xl border text-sm ${
                      c.isInternal ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{c.authorName}</span>
                        <RoleBadge role={c.authorRole} />
                        {c.isInternal && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-amber-200 text-amber-900">
                            <Lock className="w-3 h-3" /> Notatka wewnętrzna
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-400">{formatDateTime(c.createdAt)}</span>
                    </div>
                    <div className="text-slate-700 whitespace-pre-wrap">{c.body}</div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleComment} className="pt-3 border-t border-slate-100 space-y-3">
              {isStaff && macros.length > 0 && (
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-indigo-500 shrink-0" />
                  <select
                    value=""
                    onChange={(e) => insertMacro(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-slate-700"
                  >
                    <option value="">Wstaw szablon odpowiedzi (Makro)...</option>
                    {macros.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.shortcut} - {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <textarea
                rows={4}
                required
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                onPaste={(e) => {
                  const items = Array.from(e.clipboardData?.items || []);
                  const imgs = items.filter((i) => i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean);
                  if (imgs.length) uploadFiles(imgs);
                }}
                placeholder={isInternal ? 'Wpisz notatkę wewnętrzną (widoczną tylko dla agentów i adminów)...' : 'Napisz odpowiedź... (Ctrl+V wklei zrzut ekranu jako załącznik)'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                {isStaff ? (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-amber-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isInternal}
                      onChange={(e) => setIsInternal(e.target.checked)}
                      className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                    />
                    <Lock className="w-3.5 h-3.5" />
                    Notatka wewnętrzna (ukryta przed klientem)
                  </label>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={submittingComment}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  {submittingComment ? 'Wysyłanie...' : 'Dodaj odpowiedź'}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Right Sidebar: Controls, Time Tracking & History */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Szczegóły i akcje</h2>

            {isStaff ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Status</label>
                  <select
                    value={ticket.status}
                    onChange={(e) => handlePatch({ status: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="open">Otwarte</option>
                    <option value="in_progress">W trakcie</option>
                    <option value="waiting">Oczekuje</option>
                    <option value="resolved">Rozwiązane</option>
                    <option value="closed">Zamknięte</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Priorytet</label>
                  <select
                    value={ticket.priority}
                    onChange={(e) => handlePatch({ priority: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="low">Niski</option>
                    <option value="medium">Średni</option>
                    <option value="high">Wysoki</option>
                    <option value="critical">Krytyczny</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Przypisany agent</label>
                  <select
                    value={ticket.assignedTo || ''}
                    onChange={(e) => handlePatch({ assignedTo: e.target.value ? Number(e.target.value) : null })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="">- Nieprzypisane -</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">Kategoria:</span>
                  <span className="font-medium text-slate-800">{ticket.categoryName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Agent:</span>
                  <span className="font-medium text-slate-800">{ticket.assigneeName || 'Oczekuje na przypisanie'}</span>
                </div>
                <div className="pt-2">
                  {ticket.status !== 'closed' ? (
                    <button
                      type="button"
                      onClick={() => handlePatch({ status: 'closed' })}
                      className="w-full py-2 px-3 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      Zamknij zgłoszenie
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handlePatch({ status: 'open' })}
                      className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-xs font-medium text-indigo-700"
                    >
                      Otwórz ponownie
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1.5">
              <div>Termin SLA: {formatDateTime(ticket.slaDueAt)}</div>
              <div>Utworzono: {formatDateTime(ticket.createdAt)}</div>
              <div>Zaktualizowano: {formatDateTime(ticket.updatedAt)}</div>
            </div>
          </div>

          {/* Time Tracking / Worklogs (staff only) */}
          {isStaff && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Timer className="w-4 h-4 text-sky-600" /> Czas pracy
                </h2>
                <span className="text-xs font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-lg">
                  Łącznie: {formatMinutes(totalMinutes)}
                </span>
              </div>

              <form onSubmit={handleAddWorklog} className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    required
                    value={worklogMinutes}
                    onChange={(e) => setWorklogMinutes(e.target.value)}
                    className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                    placeholder="min"
                  />
                  <input
                    type="text"
                    value={worklogNote}
                    onChange={(e) => setWorklogNote(e.target.value)}
                    placeholder="Opis wykonanych prac..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium"
                >
                  Zarejestruj czas (min)
                </button>
              </form>

              {worklogs.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                  {worklogs.map((w) => (
                    <div key={w.id} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                      <div className="flex justify-between font-medium text-slate-800">
                        <span>{w.authorName}</span>
                        <span className="text-sky-700">{formatMinutes(w.minutes)}</span>
                      </div>
                      {w.note && <div className="text-slate-500 mt-0.5">{w.note}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* History */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2 mb-3">
              <History className="w-4 h-4 text-slate-500" /> Historia zmian
            </h2>
            <div className="space-y-2.5 text-xs">
              {history.map((h) => (
                <div key={h.id} className="border-l-2 border-indigo-200 pl-3 py-0.5">
                  <div className="font-medium text-slate-800">{h.actorName}</div>
                  <div className="text-slate-600">
                    {HISTORY_LABELS[h.action] || h.action}: {h.oldValue ? `${historyValue(h.action, h.oldValue)} → ` : ''}
                    <span className="font-semibold">{historyValue(h.action, h.newValue)}</span>
                  </div>
                  <div className="text-slate-400">{formatDateTime(h.createdAt)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
