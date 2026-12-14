import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Search, Shield, Ban, Trash2, Eye, X, ShieldOff, UserX, UserCheck } from 'lucide-react';

const Users = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    fetchUsers();
  }, [search]);

  const authHeaders = () => ({
    headers: { Authorization: `Bearer ${localStorage.getItem('admin_token')}` },
  });

  const fetchUsers = async () => {
    try {
      const response = await axios.get('/api/admin/users', {
        ...authHeaders(),
        params: { search },
      });
      setUsers(response.data.users);
    } catch (error) {
      console.error('Failed to fetch users:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (userId, action, method = 'put') => {
    setActionError('');
    try {
      if (method === 'delete') {
        await axios.delete(`/api/admin/users/${userId}`, authHeaders());
      } else {
        await axios.put(`/api/admin/users/${userId}/${action}`, {}, authHeaders());
      }
      fetchUsers();
    } catch (error) {
      setActionError(error.response?.data?.message || 'Action failed');
    }
  };

  const confirmDelete = (user) => {
    if (window.confirm(`Delete ${user.fullName} (@${user.username})? This cannot be undone.`)) {
      handleAction(user._id || user.id, 'delete', 'delete');
    }
  };

  const viewUser = async (user) => {
    try {
      const response = await axios.get(`/api/admin/users/${user._id || user.id}`, authHeaders());
      setSelectedUser(response.data.user);
    } catch (error) {
      setSelectedUser(user);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl font-bold text-gray-900 mb-8">Users</h1>

      {actionError && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
          {actionError}
        </div>
      )}

      <div className="bg-white rounded-lg shadow-sm border">
        <div className="p-4 border-b">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
            <input
              type="text"
              placeholder="Search users..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 pr-4 py-2 w-full border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Vymera ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Mobile</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Presence</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Joined</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {users.map((user) => {
                const uid = user._id || user.id;
                return (
                  <tr key={uid} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="h-10 w-10 rounded-full bg-primary-100 flex items-center justify-center">
                          <span className="text-primary-600 font-semibold">
                            {user.fullName?.charAt(0) || 'U'}
                          </span>
                        </div>
                        <div className="ml-4">
                          <div className="text-sm font-medium text-gray-900">
                            {user.fullName}
                            {user.isAdmin ? (
                              <span className="ml-2 px-2 py-0.5 text-xs rounded-full bg-purple-100 text-purple-800">Admin</span>
                            ) : null}
                          </div>
                          <div className="text-sm text-gray-500">@{user.username}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{user.alphaId || '-'}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      {user.countryCode || user.mobileNumber ? `${user.countryCode || ''} ${user.mobileNumber || ''}` : '-'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-1 text-xs font-medium rounded-full ${
                          user.isBlocked
                            ? 'bg-red-100 text-red-800'
                            : user.isSuspended
                            ? 'bg-orange-100 text-orange-800'
                            : user.isMobileVerified
                            ? 'bg-green-100 text-green-800'
                            : 'bg-yellow-100 text-yellow-800'
                        }`}
                      >
                        {user.isBlocked ? 'Blocked' : user.isSuspended ? 'Suspended' : user.isMobileVerified ? 'Verified' : 'Unverified'}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <span className={`inline-flex items-center ${user.isOnline ? 'text-green-600' : 'text-gray-400'}`}>
                        <span className={`w-2 h-2 rounded-full mr-2 ${user.isOnline ? 'bg-green-500' : 'bg-gray-300'}`} />
                        {user.isOnline ? 'Online' : 'Offline'}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      {new Date(user.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <div className="flex space-x-2">
                        <button onClick={() => viewUser(user)} className="text-blue-600 hover:text-blue-800" title="View details">
                          <Eye className="h-5 w-5" />
                        </button>
                        {!user.isMobileVerified && (
                          <button onClick={() => handleAction(uid, 'verify')} className="text-green-600 hover:text-green-800" title="Verify">
                            <Shield className="h-5 w-5" />
                          </button>
                        )}
                        {user.isBlocked ? (
                          <button onClick={() => handleAction(uid, 'unblock')} className="text-green-600 hover:text-green-800" title="Unblock">
                            <UserCheck className="h-5 w-5" />
                          </button>
                        ) : (
                          <button onClick={() => handleAction(uid, 'block')} className="text-red-600 hover:text-red-800" title="Block">
                            <UserX className="h-5 w-5" />
                          </button>
                        )}
                        {user.isSuspended ? (
                          <button onClick={() => handleAction(uid, 'unsuspend')} className="text-green-600 hover:text-green-800" title="Unsuspend">
                            <ShieldOff className="h-5 w-5" />
                          </button>
                        ) : (
                          <button onClick={() => handleAction(uid, 'suspend')} className="text-orange-600 hover:text-orange-800" title="Suspend">
                            <Ban className="h-5 w-5" />
                          </button>
                        )}
                        {!user.isAdmin && (
                          <button onClick={() => confirmDelete(user)} className="text-red-600 hover:text-red-800" title="Delete">
                            <Trash2 className="h-5 w-5" />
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
      </div>

      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-600 bg-opacity-50" onClick={() => setSelectedUser(null)}>
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-gray-900">User Details</h2>
              <button onClick={() => setSelectedUser(null)} className="text-gray-400 hover:text-gray-600">
                <X className="h-6 w-6" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              {[
                ['Name', selectedUser.fullName],
                ['Username', `@${selectedUser.username}`],
                ['Vymera ID', selectedUser.alphaId],
                ['Mobile', `${selectedUser.countryCode || ''} ${selectedUser.mobileNumber || ''}`.trim()],
                ['Email', selectedUser.email],
                ['Status', selectedUser.statusMessage],
                ['Verified', selectedUser.isMobileVerified ? 'Yes' : 'No'],
                ['Blocked', selectedUser.isBlocked ? 'Yes' : 'No'],
                ['Suspended', selectedUser.isSuspended ? 'Yes' : 'No'],
                ['Online', selectedUser.isOnline ? 'Yes' : 'No'],
                ['Last seen', selectedUser.lastSeen ? new Date(selectedUser.lastSeen).toLocaleString() : '-'],
                ['Joined', selectedUser.createdAt ? new Date(selectedUser.createdAt).toLocaleString() : '-'],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between border-b pb-2">
                  <span className="text-gray-500">{label}</span>
                  <span className="text-gray-900 font-medium text-right">{value || '-'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Users;
