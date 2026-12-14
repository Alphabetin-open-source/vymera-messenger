import React, { useEffect, useState } from 'react';
import axios from 'axios';

const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('admin_token')}` } });
const PUBLIC = import.meta.env.VITE_API_URL || 'https://api.vymera.app';

const Channels = () => {
  const [channels, setChannels] = useState([]);
  const [selected, setSelected] = useState(null);
  const [posts, setPosts] = useState([]);
  const [composer, setComposer] = useState('');
  const [purpose, setPurpose] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/channels', auth());
      setChannels(res.data.channels || []);
    } catch (e) {
      setMsg(e.response?.data?.message || 'Could not load channels');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const open = async (ch) => {
    setSelected(ch);
    setPurpose(ch.purpose || ch.description || '');
    setMsg('');
    try {
      const res = await axios.get(`/api/channels/${ch.id}/posts`, auth());
      setPosts(res.data.posts || []);
    } catch (e) {
      setPosts([]);
    }
  };

  const savePurpose = async () => {
    if (!selected) return;
    try {
      await axios.put(`/api/channels/${selected.id}`, { purpose, description: purpose }, auth());
      setMsg('Channel info saved');
      await load();
    } catch (e) {
      setMsg(e.response?.data?.message || 'Save failed — sign in as the channel owner admin');
    }
  };

  const toggleVerified = async () => {
    if (!selected || selected.isOfficial) return;
    try {
      await axios.put(`/api/channels/${selected.id}`, { isVerified: !selected.isVerified }, auth());
      setMsg(selected.isVerified ? 'Verification removed' : 'Channel verified (blue tick)');
      await load();
      setSelected((s) => (s ? { ...s, isVerified: !s.isVerified } : s));
    } catch (e) {
      setMsg(e.response?.data?.message || 'Only platform admin can verify channels');
    }
  };

  const publish = async () => {
    if (!selected || !composer.trim()) return;
    try {
      await axios.post(`/api/channels/${selected.id}/posts`, { content: composer.trim(), postType: 'text' }, auth());
      setComposer('');
      setMsg('Post published — followers get a notification');
      await open(selected);
      await load();
    } catch (e) {
      setMsg(e.response?.data?.message || 'Only the channel owner/admin can post');
    }
  };

  const ensureOfficial = async () => {
    try {
      await axios.post('/api/channels/ensure-official', {}, auth());
      setMsg('Official Vymera channel is ready. Manage phone 8929808808 becomes owner when that number signs in.');
      await load();
    } catch (e) {
      setMsg(e.response?.data?.message || 'Could not seed official channel');
    }
  };

  const inviteUrl = (c) => c?.inviteUrl || (c?.username ? `${PUBLIC}/c/${c.username}` : `${PUBLIC}/c/${c?.id}`);

  const copyInvite = async () => {
    const url = inviteUrl(selected);
    try {
      await navigator.clipboard.writeText(url);
      setMsg('Invite link copied');
    } catch (e) {
      setMsg(url);
    }
  };

  const removeChannel = async () => {
    if (!selected || selected.isOfficial) return;
    if (!window.confirm(`Delete channel “${selected.name}”?`)) return;
    try {
      await axios.delete(`/api/channels/${selected.id}`, auth());
      setMsg('Channel deleted');
      setSelected(null);
      await load();
    } catch (e) {
      setMsg(e.response?.data?.message || 'Could not delete channel');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Channels</h1>
          <p className="mt-2 text-gray-600">
            WhatsApp-style broadcast channels under Updates. Verify blue ticks, publish official posts, copy invite links.
            Auto-verify at 1,00,000 followers. Official Vymera channel stays verified and auto-follows every user.
          </p>
        </div>
        <button
          type="button"
          onClick={ensureOfficial}
          className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm whitespace-nowrap"
        >
          Ensure official Vymera channel
        </button>
      </div>

      {msg && <div className="rounded-lg bg-amber-50 text-amber-900 px-4 py-2 text-sm">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg shadow">
          <div className="px-4 py-3 border-b font-semibold flex justify-between">
            <span>All channels</span>
            <span className="text-sm font-normal text-gray-500">{channels.length}</span>
          </div>
          {loading ? (
            <p className="p-4 text-gray-500">Loading…</p>
          ) : (
            <ul className="divide-y max-h-[70vh] overflow-auto">
              {channels.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => open(c)}
                    className={`w-full text-left px-4 py-3 hover:bg-gray-50 ${selected?.id === c.id ? 'bg-primary-50' : ''}`}
                  >
                    <div className="font-semibold text-gray-900 flex items-center gap-2 flex-wrap">
                      {c.name}
                      {c.isOfficial ? <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">Official</span> : null}
                      {(c.isVerified || c.isOfficial) ? <span className="text-xs bg-sky-100 text-sky-700 px-2 py-0.5 rounded-full">Verified</span> : null}
                    </div>
                    <div className="text-sm text-gray-500">
                      @{c.username} · {(c.subscriberCount || 0).toLocaleString()} followers · {c.postCount || 0} posts
                    </div>
                  </button>
                </li>
              ))}
              {!channels.length && <li className="p-4 text-gray-500">No channels yet</li>}
            </ul>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-4">
          {!selected ? (
            <p className="text-gray-500">Select a channel to manage posts, verification and invite links.</p>
          ) : (
            <>
              <div>
                <h2 className="text-xl font-bold flex items-center gap-2">
                  {selected.name}
                  {(selected.isVerified || selected.isOfficial) && (
                    <span className="text-sky-600 text-sm font-semibold">✓ Verified</span>
                  )}
                </h2>
                <p className="text-sm text-gray-500">@{selected.username}</p>
                <p className="text-xs text-sky-700 break-all mt-1">{inviteUrl(selected)}</p>
                <button type="button" onClick={copyInvite} className="mt-2 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs">
                  Copy invite link
                </button>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Purpose / about</label>
                <textarea
                  className="w-full border rounded-lg p-2 text-sm min-h-[90px]"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={savePurpose} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-sm">
                    Save info
                  </button>
                  {!selected.isOfficial && (
                    <button type="button" onClick={toggleVerified} className="px-4 py-2 rounded-lg bg-sky-600 text-white text-sm">
                      {selected.isVerified ? 'Remove blue tick' : 'Verify (blue tick)'}
                    </button>
                  )}
                  {selected.isOfficial && (
                    <span className="text-xs self-center text-emerald-700">Official channel stays verified</span>
                  )}
                  {!selected.isOfficial && (
                    <button type="button" onClick={removeChannel} className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm">
                      Delete
                    </button>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  Non-official channels also auto-verify after 1,00,000 followers.
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Publish update</label>
                <textarea
                  className="w-full border rounded-lg p-2 text-sm min-h-[80px]"
                  placeholder="Write as the channel admin…"
                  value={composer}
                  onChange={(e) => setComposer(e.target.value)}
                />
                <button type="button" onClick={publish} className="mt-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm">
                  Post to channel
                </button>
              </div>
              <div>
                <h3 className="font-semibold mb-2">Recent posts</h3>
                <ul className="space-y-2 max-h-72 overflow-auto">
                  {posts.map((p) => (
                    <li key={p.id} className="border rounded-lg p-3 text-sm">
                      <div className="text-gray-500 text-xs mb-1">
                        {p.postType || 'text'} · {p.publishedAt ? new Date(Number(p.publishedAt) * 1000).toLocaleString() : ''}
                      </div>
                      {p.content || (p.mediaUrl ? `[${p.postType || 'media'}]` : '')}
                    </li>
                  ))}
                  {!posts.length && <li className="text-gray-500">No posts yet</li>}
                </ul>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default Channels;
