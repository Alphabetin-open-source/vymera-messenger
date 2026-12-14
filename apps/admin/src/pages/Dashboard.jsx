import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  Users,
  MessageSquare,
  Users as UsersIcon,
  Phone,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

const timeAgo = (dateStr) => {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return `${Math.floor(hrs / 24)} days ago`;
};

const Dashboard = () => {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDashboard();
  }, []);

  const fetchDashboard = async () => {
    try {
      const token = localStorage.getItem('admin_token');
      const response = await axios.get('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${token}` },
      });
      setDashboard(response.data.dashboard);
    } catch (error) {
      console.error('Failed to fetch dashboard:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
      </div>
    );
  }

  const stats = [
    { name: 'Total Users', value: dashboard?.totalUsers || 0, icon: Users, color: 'bg-blue-500' },
    { name: 'Active Users', value: dashboard?.activeUsers || 0, icon: UsersIcon, color: 'bg-green-500' },
    { name: 'Messages Sent', value: dashboard?.totalMessages || 0, icon: MessageSquare, color: 'bg-purple-500' },
    { name: 'Total Calls', value: dashboard?.totalCalls || 0, icon: Phone, color: 'bg-orange-500' },
    { name: 'Groups', value: dashboard?.totalGroups || 0, icon: UsersIcon, color: 'bg-teal-500' },
    { name: 'Channels', value: dashboard?.totalChannels || 0, icon: MessageSquare, color: 'bg-sky-500' },
  ];

  const growthData = (dashboard?.dailyRegistrations || []).map((d) => ({
    date: d._id,
    users: d.count,
  }));

  const recentUsers = dashboard?.recentUsers || [];

  return (
    <div>
      <h1 className="text-3xl font-bold text-gray-900 mb-8">Dashboard</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        {stats.map((stat) => (
          <div key={stat.name} className="bg-white rounded-lg shadow-sm p-6 border">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-gray-600">{stat.name}</p>
                <p className="text-3xl font-bold text-gray-900 mt-2">
                  {stat.value.toLocaleString()}
                </p>
              </div>
              <div className={`${stat.color} p-3 rounded-lg`}>
                <stat.icon className="h-6 w-6 text-white" />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        {[
          ['Messages Today', dashboard?.messagesToday],
          ['Delivered', dashboard?.messagesDelivered],
          ['Read', dashboard?.messagesRead],
          ['Failed', dashboard?.messagesFailed],
          ['Voice Calls', dashboard?.voiceCalls],
          ['Video Calls', dashboard?.videoCalls],
        ].map(([label, value]) => (
          <div key={label} className="bg-white rounded-lg shadow-sm p-4 border flex justify-between items-center">
            <span className="text-sm text-gray-600">{label}</span>
            <span className="text-xl font-bold text-gray-900">{(value || 0).toLocaleString()}</span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg shadow-sm p-6 border">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">User Growth (30 days)</h2>
          <div className="h-64">
            {growthData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={growthData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Line type="monotone" dataKey="users" stroke="#4f46e5" strokeWidth={2} dot />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-gray-400">
                No registrations in the last 30 days
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm p-6 border">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Recent Registrations</h2>
          <div className="space-y-4">
            {recentUsers.length ? (
              recentUsers.map((u) => (
                <div key={u.id} className="flex items-center text-sm">
                  <span className={`w-2 h-2 rounded-full mr-3 ${u.isOnline ? 'bg-green-500' : 'bg-gray-300'}`} />
                  <span className="text-gray-600">
                    {u.fullName} <span className="text-gray-400">(@{u.username})</span>
                  </span>
                  <span className="ml-auto text-gray-400">{timeAgo(u.createdAt)}</span>
                </div>
              ))
            ) : (
              <div className="text-gray-400 text-sm">No recent registrations</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
