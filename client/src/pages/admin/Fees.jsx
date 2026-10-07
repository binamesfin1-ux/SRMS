import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

const fmt = (n) => 'ETB ' + (n == null ? 0 : n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function Fees() {
  const [tab, setTab] = useState('grades');
  const [grades, setGrades] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [detail, setDetail] = useState(null);
  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', method: 'cash', reference: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [genMsg, setGenMsg] = useState('');

  const load = async (t) => {
    setBusy(true);
    try {
      if (t === 'grades') {
        const res = await api.get('/fees/grades');
        setGrades(res.data.grades || []);
      } else {
        const res = await api.get('/fees/accounts');
        setAccounts(res.data.accounts || []);
      }
    } catch (e) { alert(e.response?.data?.error || 'Failed to load fees'); }
    setBusy(false);
  };

  useEffect(() => { load(tab); }, [tab]);

  const openDetail = async (acc) => {
    try {
      const res = await api.get(`/fees/account/${acc.studentId}`);
      setDetail(res.data.account || null);
    } catch (e) { alert(e.response?.data?.error || 'Failed to load account'); }
  };

  const generate = async () => {
    if (!confirm('Generate fee accounts for all active students from the school fee structures? Existing accounts will be updated with any new fee items.')) return;
    setBusy(true);
    try {
      const res = await api.post('/fees/generate', {});
      setGenMsg(`Done — ${res.data.created} created, ${res.data.updated} updated for ${res.data.academicYear}.`);
      load(tab);
    } catch (e) { alert(e.response?.data?.error || 'Generation failed'); }
    setBusy(false);
  };

  const recordPayment = async () => {
    if (!payModal || !payForm.amount || Number(payForm.amount) <= 0) return alert('Enter a positive amount.');
    setBusy(true);
    try {
      const res = await api.post('/fees/pay', { studentId: payModal.studentId, ...payForm });
      setPayModal(null);
      setPayForm({ amount: '', method: 'cash', reference: '', note: '' });
      if (detail && String(detail.studentId) === String(payModal.studentId)) setDetail(res.data.account);
      load(tab);
    } catch (e) { alert(e.response?.data?.error || 'Payment failed'); }
    setBusy(false);
  };

  const statusTag = (s) => {
    if (s === 'paid') return <span className="tag tag-green">Fully paid</span>;
    if (s === 'partial') return <span className="tag tag-blue">Partial</span>;
    if (s === 'unpaid') return <span className="tag tag-red">Unpaid</span>;
    return <span className="tag">No charges</span>;
  };

  return (
    <div className="page fade-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 6 }}>
        <h2 className="page-title" style={{ marginBottom: 0 }}>Student Fees & Finance</h2>
        <button className="btn btn-primary" onClick={generate} disabled={busy}><span style={{ fontSize: 14 }}>＋</span> Generate Fee Accounts</button>
      </div>
      {genMsg && <div style={{ background: 'rgba(16,185,129,.12)', color: 'var(--accent)', border: '1px solid rgba(16,185,129,.3)', padding: '10px 14px', borderRadius: 10, marginBottom: 12, fontSize: 13 }}>{genMsg}</div>}

      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        <button className={`btn btn-sm${tab === 'grades' ? ' btn-primary' : ' btn-ghost'}`} onClick={() => setTab('grades')}>Grade Overview</button>
        <button className={`btn btn-sm${tab === 'accounts' ? ' btn-primary' : ' btn-ghost'}`} onClick={() => setTab('accounts')}>All Accounts</button>
      </div>

      {tab === 'grades' && (
        <div>
          {busy ? <div className="spinner" /> : grades.length === 0 ? (
            <div className="glass panel"><div className="empty">No fee accounts yet. Configure fee structures and generate accounts.</div></div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Class</th><th>Students</th><th>Billed</th><th>Collected</th><th>Outstanding</th>
                    <th>Collection</th><th>Fully paid</th><th>Partial</th><th>Unpaid</th>
                  </tr>
                </thead>
                <tbody>
                  {grades.map(g => (
                    <tr key={g.grade + '-' + g.section}>
                      <td><strong>Grade {g.grade}{g.section}</strong></td>
                      <td>{g.students}</td>
                      <td>{fmt(g.billed)}</td>
                      <td style={{ color: 'var(--success)' }}>{fmt(g.paid)}</td>
                      <td style={{ color: g.outstanding > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>{fmt(g.outstanding)}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div style={{ width: 80, height: 8, background: 'var(--card-border)', borderRadius: 4, overflow: 'hidden' }}>
                            <div style={{ width: g.paidPct + '%', height: '100%', background: g.paidPct >= 50 ? 'var(--success)' : g.paidPct >= 20 ? 'var(--warning)' : 'var(--danger)' }} />
                          </div>
                          <span style={{ fontSize: 12 }}>{g.paidPct}%</span>
                        </div>
                      </td>
                      <td>{g.paidStudents}</td>
                      <td>{g.partialStudents}</td>
                      <td style={{ color: g.unpaidStudents ? 'var(--danger)' : 'var(--text-muted)' }}>{g.unpaidStudents}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'accounts' && (
        <div>
          {busy ? <div className="spinner" /> : accounts.length === 0 ? (
            <div className="glass panel"><div className="empty">No fee accounts yet.</div></div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Student</th><th>Class</th><th>Period</th><th>Items</th><th>Billed</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr>
                </thead>
                <tbody>
                  {accounts.map(acc => (
                    <tr key={String(acc._id)}>
                      <td>
                        <strong>{acc.studentName}</strong>
                        <div className="text-muted" style={{ fontSize: 12 }}>{acc.studentCode}</div>
                      </td>
                      <td>Grade {acc.grade}{acc.section}</td>
                      <td>{acc.academicYear}</td>
                      <td>{acc.itemsCount}</td>
                      <td>{fmt(acc.billed)}</td>
                      <td style={{ color: 'var(--success)' }}>{fmt(acc.paid)}</td>
                      <td style={{ color: acc.outstanding > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>{fmt(acc.outstanding)}</td>
                      <td>{statusTag(acc.status)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn btn-sm btn-ghost" onClick={() => openDetail(acc)}>View</button>
                        <button className="btn btn-sm btn-primary" onClick={() => setPayModal(acc)}>Record payment</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {detail && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.6)' }}
          onClick={() => setDetail(null)}>
          <div className="glass panel" style={{ maxWidth: 720, width: '94%', maxHeight: '85vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontFamily: 'Outfit' }}>{detail.studentName} — Fees</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>✕</button>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
              <div className="stat-chip"><span>Billed</span><strong>{fmt(detail.billed)}</strong></div>
              <div className="stat-chip"><span>Paid</span><strong style={{ color: 'var(--success)' }}>{fmt(detail.paid)}</strong></div>
              <div className="stat-chip"><span>Outstanding</span><strong style={{ color: detail.outstanding ? 'var(--danger)' : 'var(--success)' }}>{fmt(detail.outstanding)}</strong></div>
            </div>
            <div className="page-section">Fee Items</div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Item</th><th>Type</th><th>Amount</th><th>Discount</th><th>Paid</th><th>Due</th></tr></thead>
                <tbody>
                  {(detail.items || []).map((it, i) => (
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
            <div className="page-section">Payments</div>
            {(detail.payments || []).length === 0 ? <div className="empty">No payments recorded.</div> : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Date</th><th>Amount</th><th>Method</th><th>Reference</th><th>Received by</th><th>Note</th></tr></thead>
                  <tbody>
                    {(detail.payments || []).map((p, i) => (
                      <tr key={i}>
                        <td>{p.receivedAt ? new Date(p.receivedAt).toLocaleDateString() : '—'}</td>
                        <td>{fmt(p.amount)}</td>
                        <td className="text-muted">{p.method || 'cash'}</td>
                        <td>{p.reference || '—'}</td>
                        <td>{p.receivedBy || '—'}</td>
                        <td>{p.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {payModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1001, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.6)' }}
          onClick={() => setPayModal(null)}>
          <div className="glass panel" style={{ maxWidth: 420, width: '94%' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontFamily: 'Outfit' }}>Record Payment</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setPayModal(null)}>✕</button>
            </div>
            <div className="text-muted" style={{ fontSize: 13, marginBottom: 10 }}>
              <strong>{payModal.studentName}</strong> (Grade {payModal.grade}{payModal.section}) — balance {fmt(payModal.outstanding)}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input type="number" placeholder="Amount (ETB)" value={payForm.amount} onChange={e => setPayForm({ ...payForm, amount: e.target.value })} />
              <select value={payForm.method} onChange={e => setPayForm({ ...payForm, method: e.target.value })}>
                <option value="cash">Cash</option>
                <option value="telebirr">Telebirr</option>
                <option value="cbe">CBE Birr</option>
                <option value="bank">Bank transfer</option>
                <option value="other">Other</option>
              </select>
              <input placeholder="Reference (optional)" value={payForm.reference} onChange={e => setPayForm({ ...payForm, reference: e.target.value })} />
              <input placeholder="Note (optional)" value={payForm.note} onChange={e => setPayForm({ ...payForm, note: e.target.value })} />
              <button className="btn btn-primary" onClick={recordPayment} disabled={busy}>Record Payment</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}