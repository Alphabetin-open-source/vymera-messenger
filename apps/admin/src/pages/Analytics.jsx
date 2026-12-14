import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { BarChart3, Users, MessageSquare, Phone } from 'lucide-react';

const Analytics = () => {
  const [userAnalytics, setUserAnalytics] = useState(null);
  const [messageAnalytics, setMessageAnalytics] = useState(null);
  const [callAnalytics, setCallAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const fetchAnalytics = async () => {
    try {
      const token = localStorage.getItem('admin_token');
      const [users, messages, calls] = await Promise.all([
        axios.get('/api/admin/analytics/users', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        axios.get('/api/admin/analytics/messages', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        axios.get('/api/admin/analytics/calls', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      setUserAnalytics(users.data.analytics);
      setMessageAnalytics(messages.data.analytics);
      setCallAnalytics(calls.data.analytics);
    } catch (error) {
      console.error('Failed to fetch analytics:', error);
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

  return (
    <div>
      <h1 className="text-3xl font-bold text-gray-900 mb-8">Analytics</h1>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-lg shadow-sm p-6 border">
          <div className="flex items-center mb-4">
            <Users className="h-6 w-6 text-primary-600 mr-2" />
            <h2 className="text-lg font-semibold text-gray-900">User Analytics</h2>
          </div>
          <div className="h-48 flex items-center justify-center text-gray-400">
            <BarChart3 className="h-12 w-12 mr-2" />
            <span>User growth chart</span>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm p-6 border">
          <div className="flex items-center mb-4">
            <MessageSquare className="h-6 w-6 text-primary-600 mr-2" />
            <h2 className="text-lg font-semibold text-gray-900">Message Analytics</h2>
          </div>
          <div className="h-48 flex items-center justify-center text-gray-400">
            <BarChart3 className="h-12 w-12 mr-2" />
            <span>Message volume chart</span>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm p-6 border">
          <div className="flex items-center mb-4">
            <Phone className="h-6 w-6 text-primary-600 mr-2" />
            <h2 className="text-lg font-semibold text-gray-900">Call Analytics</h2>
          </div>
          <div className="h-48 flex items-center justify-center text-gray-400">
            <BarChart3 className="h-12 w-12 mr-2" />
            <span>Call duration chart</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Analytics;
