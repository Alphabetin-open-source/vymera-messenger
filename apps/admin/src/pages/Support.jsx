import React, { useEffect, useState } from 'react';
import axios from 'axios';

const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('admin_token')}` } });

const Support = () => {
  const [source, setSource] = useState('');
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const load = async () => {
    const res = await axios.get('/api/admin/support/tickets', { ...auth(), params: source ? { source } : {} });
    setTickets(res.data.tickets || []);
  };

  useEffect(() => {
    load().catch((e) => setError(e.response?.data?.message || 'Could not load tickets'));
  }, [source]);

  const open = async (id) => {
    setError('');
    const res = await axios.get(`/api/admin/support/tickets/${id}`, auth());
    setSelected(res.data);
    setReply('');
  };

  const send = async (close) => {
    if (!selected?.ticket) return;
    if (!close && !reply.trim()) return;
    setSending(true);
    setError('');
    try {
      const res = await axios.post(
        `/api/admin/support/tickets/${selected.ticket.id}/reply`,
        { body: reply.trim(), close },
        auth()
      );
      setSelected(res.data);
      setReply('');
      await load();
    } catch (e) {
      setError(e.response?.data?.message || 'Reply failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="p-6">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-gray-900">Support</h1>
        <p className="text-sm text-gray-500 mt-1">
          App tickets, info@vymera.app and support@vymera.app. Replies are emailed from support@vymera.app.
        </p>
      </div>
      {error && <div className="mb-3 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}
      <div className="flex gap-2 mb-4">
        {[
          ['', 'All'],
          ['app', 'App'],
          ['info', 'info@'],
          ['support', 'support@'],
        ].map(([key, label]) => (
          <button
            key={label}
            onClick={() => setSource(key)}
            className={`px-3 py-1.5 rounded-full text-sm ${source === key ? 'bg-primary-600 text-white' : 'bg-white border text-gray-700'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl border overflow-hidden">
          {tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => open(t.id)}
              className={`w-full text-left px-4 py-3 border-b hover:bg-gray-50 ${selected?.ticket?.id === t.id ? 'bg-primary-50' : ''}`}
            >
              <div className="flex justify-between gap-2">
                <span className="font-medium text-gray-900 truncate">{t.subject}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${t.status === 'closed' ? 'bg-gray-200 text-gray-600' : 'bg-green-100 text-green-700'}`}>
                  {t.status}
                </span>
              </div>
              <div className="text-xs text-gray-500 mt-1">{t.ref} · {t.source} · {t.contactEmail || t.contactName}</div>
            </button>
          ))}
          {!tickets.length && <div className="p-6 text-sm text-gray-500">No tickets yet.</div>}
        </div>
        <div className="lg:col-span-3 bg-white rounded-xl border p-4 min-h-[420px]">
          {!selected && <p className="text-sm text-gray-500">Select a ticket to review the message and screenshot.</p>}
          {selected && (
            <>
              <div className="mb-3">
                <h2 className="text-lg font-semibold">{selected.ticket.subject}</h2>
                <p className="text-xs text-gray-500">{selected.ticket.ref} · {selected.ticket.contactName} · {selected.ticket.contactEmail}</p>
              </div>
              <div className="space-y-3 max-h-80 overflow-y-auto mb-4">
                {(selected.messages || []).map((m) => (
                  <div key={m.id} className={`p-3 rounded-lg text-sm ${m.senderType === 'admin' ? 'bg-primary-50' : m.senderType === 'system' ? 'bg-amber-50' : 'bg-gray-50'}`}>
                    <div className="text-xs text-gray-500 mb-1">{m.senderName} · {m.senderType}</div>
                    <div className="whitespace-pre-wrap text-gray-800">{m.body}</div>
                    {m.attachmentUrl && (
                      <a href={m.attachmentUrl} target="_blank" rel="noreferrer" className="block mt-2">
                        <img src={m.attachmentUrl} alt="Screenshot" className="max-h-48 rounded border" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
              {selected.ticket.status !== 'closed' && (
                <>
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={4}
                    placeholder="Write a clear reply. The customer receives this by email."
                    className="w-full border rounded-lg p-3 text-sm"
                  />
                  <div className="flex gap-2 mt-2">
                    <button disabled={sending || !reply.trim()} onClick={() => send(false)} className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm disabled:opacity-50">
                      Send reply
                    </button>
                    <button disabled={sending || !reply.trim()} onClick={() => send(true)} className="px-4 py-2 bg-gray-800 text-white rounded-lg text-sm disabled:opacity-50">
                      Reply and close
                    </button>
                    <button disabled={sending} onClick={() => send(true)} className="px-4 py-2 border border-gray-300 text-gray-800 rounded-lg text-sm disabled:opacity-50">
                      Close ticket
                    </button>
                  </div>
                </>
              )}
              {selected.ticket.status === 'closed' && (
                <p className="text-sm text-gray-500">This ticket is closed.</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default Support;
