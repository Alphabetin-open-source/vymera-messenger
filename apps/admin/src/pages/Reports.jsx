import React, { useEffect, useState } from 'react';
import axios from 'axios';

const Reports = () => {
  const [reports, setReports] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const headers = () => ({
    headers: { Authorization: `Bearer ${localStorage.getItem('admin_token')}` },
  });

  const load = async () => {
    try {
      const response = await axios.get('/api/admin/reports', headers());
      setReports(response.data.reports || []);
      setError('');
    } catch (e) {
      setError(e.response?.data?.message || 'Could not load reports');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const act = async (reportId, action) => {
    try {
      await axios.put(`/api/admin/reports/${reportId}/action`, { action }, headers());
      load();
    } catch (e) {
      setError(e.response?.data?.message || 'Action failed');
    }
  };

  if (loading) return <div className="p-8">Loading reports…</div>;

  return (
    <div>
      <h1 className="text-3xl font-bold text-gray-900 mb-6">Reports</h1>
      {error && <div className="mb-4 p-3 bg-red-50 text-red-700 rounded">{error}</div>}
      {reports.length === 0 ? (
        <div className="bg-white border rounded p-8 text-gray-500">No reports yet.</div>
      ) : (
        <div className="bg-white border rounded overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left border-b">
                <th className="p-3">When</th>
                <th className="p-3">Type</th>
                <th className="p-3">Reason</th>
                <th className="p-3">Reported</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} className="border-b">
                  <td className="p-3">{r.createdAt}</td>
                  <td className="p-3">{r.reportType || 'user'}</td>
                  <td className="p-3">{r.reason}</td>
                  <td className="p-3">{r.reportedName || r.reportedId}</td>
                  <td className="p-3">{r.status}</td>
                  <td className="p-3 space-x-2">
                    <button type="button" className="text-red-600" onClick={() => act(r.id, 'suspend')}>Suspend</button>
                    <button type="button" className="text-gray-700" onClick={() => act(r.id, 'dismiss')}>Dismiss</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default Reports;
