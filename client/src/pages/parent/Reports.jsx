import { useState, useEffect, useCallback } from 'react';
import api from '../../api';
import ReportCardDocument from '../../components/report/ReportCardDocument';
import '../pages.css';

export default function ParentReports() {
  const [reports, setReports] = useState([]);
  const [children, setChildren] = useState([]);
  const [active, setActive] = useState(null);
  const [studentSel, setStudentSel] = useState('');
  const [sem, setSem] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  // Official, published report cards (item 15) — the school's record, as
  // opposed to the AI narrative below.
  const [cards, setCards] = useState([]);
  const [openCard, setOpenCard] = useState(null);

  useEffect(() => {
    api.get('/family/children').then(res => {
      setChildren((res.data.children || []).map(c => c.student));
    }).catch(() => {});
    api.get('/family/reports').then(res => setReports(res.data.reports || [])).catch(() => {});
    api.get('/family/report-cards').then(res => setCards(res.data.cards || [])).catch(() => {});
  }, []);

  const refresh = useCallback(async (id) => {
    const res = await api.get('/family/reports').catch(() => null);
    if (!res) return;
    const list = res.data.reports || [];
    setReports(list);
    const found = list.find(r => r._id === id);
    if (found) setActive(found);
  }, []);

  // Poll only while a report is actually still generating. This effect had no
  // dependency array, so it re-ran after every render and re-scheduled a
  // timeout each time — an unbounded render loop.
  useEffect(() => {
    if (!active || active.status !== 'generating') return;
    const timer = setTimeout(() => refresh(active._id), 2500);
    return () => clearTimeout(timer);
  }, [active, refresh]);

  const generate = async () => {
    if (!studentSel) return setMsg('Select a child first.');
    setBusy(true); setMsg('');
    try {
      const res = await api.post(`/family/staff/report/${studentSel}/${sem}`, null, {
        headers: { 'Content-Type': 'application/json' }
      });
      setMsg('Report generation started. It appears here when ready.');
      setActive(res.data.report);
    } catch (e) {
      setMsg(e.response?.data?.error || 'Generation failed.');
    }
    setBusy(false);
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Reports</h2>

      <div className="glass panel" style={{ marginBottom: 16 }}>
        <div className="panel-title">Official report cards</div>
        {cards.length === 0 ? (
          <div className="text-muted" style={{ fontSize: 13 }}>
            Your school has not published a report card for your children yet. Published cards appear
            here with the exact grades, rank and attendance the school released.
          </div>
        ) : (
          <>
            <div className="filters" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
              {cards.map(c => (
                <button
                  key={c._id}
                  className={`btn btn-sm ${openCard?._id === c._id ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setOpenCard(c)}
                >
                  {c.studentName} · {c.academicYear || `Grade ${c.grade}`}
                </button>
              ))}
            </div>
            {openCard && (
              <>
                <ReportCardDocument report={openCard.presentation} rawCard={openCard} />
              </>
            )}
          </>
        )}
      </div>

      <div className="glass panel" style={{ marginBottom: 16, display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <label className="lb">Child</label>
          <select value={studentSel} onChange={e => setStudentSel(e.target.value)}>
            <option value="">Select…</option>
            {children.map(c => <option key={c.studentId} value={c.studentId}>{c.firstName} {c.lastName}</option>)}
          </select>
        </div>
        <div>
          <label className="lb">Semester</label>
          <select value={sem} onChange={e => setSem(Number(e.target.value))}>
            <option value={1}>Semester 1</option>
            <option value={2}>Semester 2</option>
          </select>
        </div>
        <button className="btn btn-primary" onClick={generate} disabled={busy}>
          {busy ? 'Requesting…' : 'Generate AI Report'}
        </button>
        {msg && <div className="text-muted" style={{ fontSize: 13 }}>{msg}</div>}
      </div>

      {reports.length === 0 ? <div className="empty">No reports yet. Use the form above to request one from your school.</div> : (
        <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 20 }} className="respons-grid">
          <div className="glass panel">
            <div className="panel-title">Generated Reports</div>
            {reports.map(r => (
              <button key={r._id} className="btn btn-ghost btn-block" style={{ textAlign: 'left', marginBottom: 8 }}
                onClick={() => { setActive(r); setMsg(''); }}>
                <div><strong>{r.studentId}</strong> · Sem {r.semester} · {r.academicYear}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {r.status === 'ready' ? 'Ready' : r.status === 'failed' ? 'Failed' : 'Generating…'}
                </div>
              </button>
            ))}
          </div>

          <div className="glass panel">
            {!active ? <div className="empty">Select a report to read it.</div> : (
              <>
                <div className="panel-title">Report · {active.studentId} · Semester {active.semester} · {active.academicYear}</div>
                {active.status === 'generating' && <div className="text-muted" style={{ marginTop: 8 }}>Generating… this can take a minute. This page refreshes automatically.</div>}
                {active.status === 'failed' && <div className="error-text" style={{ marginTop: 8 }}>{active.error || 'Generation failed. BnexusAI may be offline.'}</div>}
                {active.status === 'ready' && (
                  <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', lineHeight: 1.7, fontSize: 14 }}>{active.html}</pre>
                )}
                <div className="text-muted" style={{ fontSize: 12, marginTop: 12 }}>Generated {new Date(active.updatedAt || active.createdAt).toLocaleString()}</div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}