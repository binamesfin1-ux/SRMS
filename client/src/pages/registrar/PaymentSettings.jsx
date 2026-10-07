import { useEffect, useState } from 'react';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../../components/portal.css';
import '../pages.css';

const MODES = [
  { value: 'free', label: 'Free — registration never asks for payment' },
  { value: 'optional', label: 'Optional — applicants may pay, approval does not wait for it' },
  { value: 'required', label: 'Required — a verified receipt is needed before approval' }
];

export default function RegistrarPaymentSettings() {
  // The registrar sets the admission fee rules. The director can review them but
  // cannot change them.
  const { canEditAdmissions } = useRoleFlags();
  const [settings, setSettings] = useState({
    mode: 'optional', amount: 0, currency: 'ETB', accountPrefix: '', accountNumber: ''
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api.get('/registrar/payment-settings')
      .then((res) => {
        const s = res.data.settings || {};
        setSettings({
          mode: s.mode || 'optional',
          amount: s.amount || 0,
          currency: s.currency || 'ETB',
          accountPrefix: s.accountPrefix || '',
          accountNumber: s.accountNumber || ''
        });
      })
      .catch((e) => setMsg(e.response?.data?.error || 'Failed to load payment settings.'))
      .finally(() => setLoading(false));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    try {
      const res = await api.put('/registrar/payment-settings', {
        mode: settings.mode,
        amount: Number(settings.amount) || 0,
        currency: settings.currency || 'ETB',
        accountPrefix: settings.accountPrefix || '',
        accountNumber: settings.accountNumber || ''
      });
      const s = res.data.settings || {};
      setSettings((prev) => ({ ...prev, mode: s.mode || prev.mode, amount: s.amount || 0 }));
      setMsg('Payment settings saved.');
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to save payment settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <div className="portal-page-head">
        <div>
          <div className="portal-kicker">Registrar Workspace</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <h2 className="page-title" style={{ marginBottom: 4 }}>Payment Settings</h2>
            {!canEditAdmissions && <span className="tag tag-blue">Read Only</span>}
          </div>
          <div className="text-muted" style={{ fontSize: 13 }}>
            These rules decide whether an applicant must settle a fee before you can approve them.
          </div>
        </div>
      </div>

      {msg && (
        <div className="glass panel mb-4">
          <div className={msg.includes('Failed') ? 'error-text' : 'success-text'}>{msg}</div>
        </div>
      )}

      <div className="glass panel" style={{ maxWidth: 640 }}>
        <form onSubmit={save} className="flex flex-col gap-3">
          <div>
            <label className="lb">Payment Mode</label>
            <select disabled={!canEditAdmissions} value={settings.mode} onChange={(e) => setSettings({ ...settings, mode: e.target.value })}>
              {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label className="lb">Amount</label>
              <input disabled={!canEditAdmissions} type="number" min="0" value={settings.amount} onChange={(e) => setSettings({ ...settings, amount: e.target.value })} />
            </div>
            <div>
              <label className="lb">Currency</label>
              <input disabled={!canEditAdmissions} value={settings.currency} onChange={(e) => setSettings({ ...settings, currency: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="lb">Account Prefix</label>
            <input
              disabled={!canEditAdmissions}
              value={settings.accountPrefix}
              onChange={(e) => setSettings({ ...settings, accountPrefix: e.target.value })}
              placeholder="e.g. SHS"
            />
          </div>
          <div>
            <label className="lb">Account Number (shown to applicants)</label>
            <input
              disabled={!canEditAdmissions}
              value={settings.accountNumber}
              onChange={(e) => setSettings({ ...settings, accountNumber: e.target.value })}
              placeholder="e.g. 1000 2345 6789"
            />
          </div>
          {canEditAdmissions && (
            <div className="flex gap-2 mt-2">
              <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save Settings'}</button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}