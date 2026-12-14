import React, { useEffect, useState } from 'react';
import axios from 'axios';

const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('admin_token')}` } });

const Groups = () => {
  const [groups, setGroups] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [selected, setSelected] = useState(null);

  const load = async (q = search) => {
    setLoading(true);
    try {
      const res = await axios.get('/api/admin/groups', {
        ...auth(),
        params: q.trim() ? { search: q.trim() } : {},
      });
      setGroups(res.data.groups || []);
    } catch (e) {
      setMsg(e.response?.data?.message || 'Could not load groups');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const remove = async (g) => {
    if (!window.confirm(`Delete group “${g.name}” for everyone? This cannot be undone.`)) return;
    try {
      await axios.delete(`/api/admin/groups/${g.id}`, auth());
      setMsg(`Deleted ${g.name}`);
      if (selected?.id === g.id) setSelected(null);
      await load();
    } catch (e) {
      setMsg(e.response?.data?.message || 'Delete failed');
    }
  };

  const copy = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      setMsg('Invite link copied');
    } catch (e) {
      setMsg(url);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Groups</h1>
          <p className="mt-2 text-gray-600">
            Manage group chats, invite links and membership. Group calls are available in the app; channels are separate broadcast feeds.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            className="border rounded-lg px-3 py-2 text-sm min-w-[200px]"
            placeholder="Search groups…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
          />
          <button type="button" onClick={() => load()} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-sm">
            Search
          </button>
        </div>
      </div>

      {msg && <div className="rounded-lg bg-amber-50 text-amber-900 px-4 py-2 text-sm">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg shadow">
          <div className="px-4 py-3 border-b font-semibold flex justify-between">
            <span>All groups</span>
            <span className="text-sm font-normal text-gray-500">{groups.length}</span>
          </div>
          {loading ? (
            <p className="p-4 text-gray-500">Loading…</p>
          ) : (
            <ul className="divide-y max-h-[70vh] overflow-auto">
              {groups.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(g)}
                    className={`w-full text-left px-4 py-3 hover:bg-gray-50 ${selected?.id === g.id ? 'bg-primary-50' : ''}`}
                  >
                    <div className="font-semibold text-gray-900">{g.name}</div>
                    <div className="text-sm text-gray-500">
                      {g.memberCount} members · {g.adminCount} admins
                    </div>
                  </button>
                </li>
              ))}
              {!groups.length && <li className="p-4 text-gray-500">No groups found</li>}
            </ul>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-4">
          {!selected ? (
            <p className="text-gray-500">Select a group to inspect invite links and moderation actions.</p>
          ) : (
            <>
              <div>
                <h2 className="text-xl font-bold">{selected.name}</h2>
                <p className="text-sm text-gray-500 mt-1">{selected.description || 'No description'}</p>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="bg-gray-50 rounded-lg p-3">
                  <dt className="text-gray-500">Members</dt>
                  <dd className="text-lg font-semibold">{selected.memberCount}</dd>
                </div>
                <div className="bg-gray-50 rounded-lg p-3">
                  <dt className="text-gray-500">Admins</dt>
                  <dd className="text-lg font-semibold">{selected.adminCount}</dd>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 col-span-2">
                  <dt className="text-gray-500">Owner ID</dt>
                  <dd className="font-mono text-xs break-all">{selected.ownerId}</dd>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 col-span-2">
                  <dt className="text-gray-500 mb-1">Invite link</dt>
                  <dd className="text-sm break-all text-sky-700">
                    {selected.inviteUrl || 'No invite code yet'}
                  </dd>
                  {selected.inviteUrl && (
                    <button
                      type="button"
                      onClick={() => copy(selected.inviteUrl)}
                      className="mt-2 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs"
                    >
                      Copy link
                    </button>
                  )}
                </div>
              </dl>
              <button
                type="button"
                onClick={() => remove(selected)}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm"
              >
                Delete group
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default Groups;
