import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

const fmt = (n) => 'ETB ' + (n == null ? 0 : n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function MyFees() {
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/fees/my')
      .then(res => setAccount(res.data.account || null))
      .catch(() => setAccount(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  if (!account) {
    return (
      <div className="page fade-in">
        <h2 className="page-title">My Fees</h2>
        <div className="glass panel empty">No fee account has been generated for this period yet. Check back once the school opens the fees schedule.</div>
      </div>
    );
  }

  return (
    <div className="page fade-in">
      <h2 className="page-title">My Fees</h2>

      <div className="glass panel" style={{ marginBottom: 20 }}>
        <div className="panel-title" style={{ marginBottom: 4 }}>Balance — {account.periodLabel}</div>
        <div className="text-muted" style={{ fontSize: 13, marginBottom: 16 }}>Grade {account.grade}{account.section} · {account.academicYear}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <div className="stat-chip"><span>Total Billed</span><strong>{fmt(account.billed)}</strong></div>
          <div className="stat-chip"><span>Paid</span><strong style={{ color: 'var(--success)' }}>{fmt(account.paid)}</strong></div>
          <div className="stat-chip"><span>Outstanding</span><strong style={{ color: account.outstanding > 0 ? 'var(--danger)' : 'var(--success)' }}>{fmt(account.outstanding)}</strong></div>
        </div>
      </div>

      <div className="glass panel" style={{ marginBottom: 20 }}>
        <div className="page-section" style={{ marginTop: 0 }}>Fee Items</div>
        {(account.items || []).length === 0 ? <div className="empty">No fee items yet.</div> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Item</th><th>Type</th><th>Amount</th><th>Discount</th><th>Paid</th><th>Remaining</th></tr></thead>
              <tbody>
                {(account.items || []).map((it, i) => (
                  <tr key={i}>
                    <td>{it.name}</td>
                    <td className="text-muted" style={{ textTransform: 'capitalize' }}>{it.feeType}</td>
                    <td>{fmt(it.amount)}</td>
                    <td>{it.discountPct ? it.discountPct + '%' : '—'}</td>
                    <td style={{ color: 'var(--success)' }}>{fmt(it.paidAmount)}</td>
                    <td style={{ color: (it.paidAmount || 0) < it.amount ? 'var(--danger)' : 'var(--text-muted)' }}>{fmt(Math.max(0, it.amount - (it.paidAmount || 0)))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="glass panel">
        <div className="page-section" style={{ marginTop: 0 }}>Payment History</div>
        {(account.payments || []).length === 0 ? <div className="empty">No payments recorded.</div> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Date</th><th>Amount</th><th>Method</th><th>Reference</th><th>Note</th></tr></thead>
              <tbody>
                {(account.payments || []).map((p, i) => (
                  <tr key={i}>
                    <td>{p.receivedAt ? new Date(p.receivedAt).toLocaleDateString() : '—'}</td>
                    <td>{fmt(p.amount)}</td>
                    <td className="text-muted" style={{ textTransform: 'capitalize' }}>{p.method || 'cash'}</td>
                    <td>{p.reference || '—'}</td>
                    <td>{p.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}