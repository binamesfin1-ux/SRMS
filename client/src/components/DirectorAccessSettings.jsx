import { useEffect, useState } from 'react';
import api from '../api';
import { useRoleFlags } from '../utils/portal';
import { oversightEndpoint } from '../utils/oversight';
import { academicsLinks } from './academics/AcademicsLayout';
import { registrarLinks } from './registrar/RegistrarLayout';
import './portal.css';
import '../pages/pages.css';

// The specialist's own "Director access" panel, shown on the workspace Overview
// page. Whoever runs the workspace decides which of its pages the director may
// open; the director never sees this panel, and their navigation is trimmed in
// the workspace layouts from the same server-stored map. The maps are read-only
// for the director: the server refuses their PUTs outright.
export default function DirectorAccessSettings({ workspace }) {
  const { isDirector } = useRoleFlags();
  const links = workspace === 'academics' ? academicsLinks : registrarLinks;
  const [pages, setPages] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isDirector) return;
    api.get(oversightEndpoint(workspace))
      .then((res) => setPages(res.data?.pages || {}))
      .catch((e) => setError(e.response?.data?.error || 'Could not load director access.'));
  }, [isDirector, workspace]);

  if (isDirector) return null;

  const toggle = (key) => {
    setSaved(false);
    setPages((p) => ({ ...p, [key]: !p[key] }));
  };

  const save = async () => {
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      const res = await api.put(oversightEndpoint(workspace), { pages });
      if (res.data?.pages) setPages(res.data.pages);
      setSaved(true);
    } catch (e) {
      setError(e.response?.data?.error || 'Could not save director access.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="glass panel" style={{ marginTop: 20 }}>
      <div className="panel-title">Director access</div>
      <p className="text-muted" style={{ fontSize: 13, marginTop: -8, marginBottom: 12 }}>
        Choose which pages of this workspace the director can open. Pages you turn off are hidden from
        the director and blocked when opened directly. Overview is always open
        {workspace === 'registrar' && '; ID Cards stays closed because the server never gives the director card permissions'}.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '6px 16px' }}>
        {links
          // Dashboard and profile are personal/always-open, so they are never
          // part of the share map; id-cards has no director permission at all.
          .filter((l) => l.to !== 'dashboard' && l.to !== 'id-cards' && l.to !== 'profile')
          .map((l) => (
            <label key={l.to} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!!pages?.[l.to]}
                disabled={!pages || saving}
                onChange={() => toggle(l.to)}
              />
              <span>{l.label}</span>
            </label>
          ))}
      </div>
      {!pages && error && <div className="error-text" style={{ fontSize: 13, marginTop: 10 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14 }}>
        <button className="btn btn-primary btn-sm" onClick={save} disabled={!pages || saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        {saved && <span className="text-muted" style={{ fontSize: 13 }}>Saved. The director now sees the pages you have ticked.</span>}
        {error && pages && <span className="error-text" style={{ fontSize: 13 }}>{error}</span>}
      </div>
      <div className="text-muted" style={{ fontSize: 12, marginTop: 8 }}>
        This only shapes the director's view of the workspace — your own navigation never changes.
      </div>
    </div>
  );
}
