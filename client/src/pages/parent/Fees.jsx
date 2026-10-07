import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

const fmt = (n) => 'ETB ' + (n == null ? 0 : n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function FamilyFees() {
  const [children, setChildren] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/fees/family')
      .then(res => setChildren(res.data.children || []))
      .catch(() => setChildren([]))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <h2 className="page-title">Fees & Payments</h2>
      {children.length === 0 ? (
        <div className="glass panel empty">No fee accounts available for your children yet.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          {children.map(c => (
            <div key={String(c._id)} className="glass panel">
              <div className="panel-title" style={{ marginBottom: 4 }}>{c.studentName}</div>
              <div className="text-muted" style={{ fontSize: 12, marginBottom: 14 }}>
                {c.studentCode} · Grade {c.grade}{c.section} · {c.academicYear}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="stat-chip"><span>Total billed</span><strong>{fmt(c.billed)}</strong></div>
                <div className="stat-chip"><span>Paid</span><strong style={{ color: 'var(--success)' }}>{fmt(c.paid)}</strong></div>
                <div className="stat-chip">
                  <span>Outstanding</span>
                  <strong style={{ color: c.outstanding > 0 ? 'var(--danger)' : 'var(--success)' }}>{fmt(c.outstanding)}</strong>
                </div>
              </div>
              <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>
                {c.itemsCount === 0 ? 'No fee items yet.' : `${c.itemsCount} fee item${c.itemsCount === 1 ? '' : 's'}, ${c.paymentsCount} payment${c.paymentsCount === 1 ? '' : 's'}`}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}