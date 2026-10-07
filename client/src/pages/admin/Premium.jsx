import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import '../pages.css';

export default function Premium() {
  const { session } = useAuth();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api.get('/auth/schools')
      .then((res) => {
        const school = (res.data.schools || []).find((s) => s._id === session?.school_id);
        setStatus(school || null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (session?.role !== 'admin') {
    return (
      <div className="page fade-in">
        <h2 className="page-title">Premium</h2>
        <div className="glass panel">
          <div className="empty">Only directors can manage premium settings.</div>
        </div>
      </div>
    );
  }

  const activate = async () => {
    setActionLoading(true); setMsg('');
    try {
      await api.post('/admin/premium/activate', { plan: 'pro_enterprise', theme: 'cyber_gold' });
      setStatus((prev) => prev ? { ...prev, isPremium: true } : prev);
      setMsg('Premium activated.');
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to activate.');
    }
    setActionLoading(false);
  };

  const cancel = async () => {
    setActionLoading(true); setMsg('');
    try {
      await api.post('/admin/premium/cancel');
      setStatus((prev) => prev ? { ...prev, isPremium: false } : prev);
      setMsg('Premium cancelled.');
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to cancel.');
    }
    setActionLoading(false);
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Premium</h2>
      <div className="glass panel" style={{ maxWidth: 500 }}>
        <div className="panel-title">Premium Status</div>
        {loading ? <div className="spinner" /> : (
          <>
            <div className="flex items-center gap-3 mb-4">
              <span style={{ fontSize: 14 }}>Current Status:</span>
              <span className={`tag ${status?.isPremium ? 'tag-green' : 'tag-amber'}`}>
                {status?.isPremium ? 'Active' : 'Free'}
              </span>
            </div>
            <div className="flex gap-3">
              <button
                className="btn btn-success"
                disabled={actionLoading || status?.isPremium}
                onClick={activate}
              >
                {actionLoading ? 'Processing...' : 'Activate Premium'}
              </button>
              <button
                className="btn btn-danger"
                disabled={actionLoading || !status?.isPremium}
                onClick={cancel}
              >
                Cancel Premium
              </button>
            </div>
            {msg && <div className={msg.includes('Failed') ? 'error-text' : 'success-text mt-3'}>{msg}</div>}
          </>
        )}
      </div>
    </div>
  );
}
