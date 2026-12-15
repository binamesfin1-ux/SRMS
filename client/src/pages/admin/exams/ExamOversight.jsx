import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useRoleFlags } from '../../../utils/portal';
import Icon from '../../../components/Icon';
import api, { WS_URL } from '../../../api';
import EvidenceThumb from '../../../components/EvidenceThumb';
import ExamDetailDrawer from './ExamDetailDrawer';
import { labelOf, severityOf, severityTone, sourceLabel } from '../../../utils/proctor';
import './examOversight.css';
import '../../pages.css';

function fmtDateTime(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

function statusChip(exam) {
  if (exam.status === 'active') return <span className="exam-ov-chip exam-ov-chip--green">Open now</span>;
  if (exam.status === 'closed') return <span className="exam-ov-chip exam-ov-chip--gray">Closed</span>;
  if (exam.scheduledStart) return <span className="exam-ov-chip exam-ov-chip--amber">Scheduled</span>;
  return <span className="exam-ov-chip exam-ov-chip--amber">Draft</span>;
}

function resultsChip(exam) {
  const at = exam.resultsReleasedAt ? new Date(exam.resultsReleasedAt).getTime() : null;
  if (at === null) return <span className="exam-ov-chip exam-ov-chip--red">Hidden</span>;
  if (at <= Date.now()) return <span className="exam-ov-chip exam-ov-chip--green">Released</span>;
  return <span className="exam-ov-chip exam-ov-chip--amber">Scheduled</span>;
}

function EType({ type }) {
  const sev = severityOf(type);
  const { background, color } = severityTone(sev);
  return <span className="exam-ov-chip" style={{ background, color, borderColor: 'transparent' }}>{labelOf(type)}</span>;
}

function TimelineView({ timeline, loading, onRefresh }) {
  if (loading) return <div className="spinner" />;
  if (timeline.length === 0) return <div className="exam-ov-empty">No proctoring events recorded yet.</div>;
  return (
    <div>
      <div className="exam-ov-panel__header" style={{ padding: '18px 26px' }}>
        <div>
          <h3 className="exam-ov-panel__title" style={{ fontSize: 16 }}>Proctoring Timeline</h3>
          <p className="exam-ov-panel__subtitle">Chronological audit trail across all sessions</p>
        </div>
        <button className="exam-ov-btn" onClick={onRefresh}><Icon name="refresh" size={14} /> Refresh</button>
      </div>
      <div className="exam-ov-list">
        {timeline.map((ev, idx) => (
          <div className="exam-ov-list__item" key={idx}>
            <div className="exam-ov-card__item-text">
              <span className="exam-ov-card__item-title">{ev.name || ev.studentId} · {labelOf(ev.type)}</span>
              <span className="exam-ov-card__item-sub">{ev.studentId}{ev.grade ? ` · Grade ${ev.grade}` : ''}{ev.section ? ` · Sec ${ev.section}` : ''} · {sourceLabel(ev.source)} · {ev.at ? new Date(ev.at).toLocaleString() : '—'}</span>
              {(ev.detail || ev.note) && <span className="exam-ov-card__item-sub">{ev.detail || ev.note}</span>}
              {ev.evidenceUrl && <span style={{ marginTop: 6 }}><EvidenceThumb url={ev.evidenceUrl} /></span>}
            </div>
            <EType type={ev.type} />
          </div>
        ))}
      </div>
    </div>
  );
}

const TABS = [
  { id: 'overview', label: 'Overview', icon: 'dashboard' },
  { id: 'exams', label: 'All Exams', icon: 'fileText' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar' },
  { id: 'results', label: 'Results & Publication', icon: 'grad' },
  { id: 'proctor', label: 'Proctoring', icon: 'shield' },
  { id: 'print', label: 'Print Results', icon: 'printer' },
  { id: 'insights', label: 'Assessment Insights', icon: 'chart' }
];

export default function ExamOversight() {
  const { session } = useAuth();
  const { base, isDirector, isAcademic } = useRoleFlags();
  const [activeTab, setActiveTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [options, setOptions] = useState({ subjects: [], creators: [], academicYears: [] });
  const [exams, setExams] = useState({ exams: [], total: 0, page: 1, limit: 50 });
  const [results, setResults] = useState([]);
  const [calendar, setCalendar] = useState({ events: [], conflicts: [] });
  const [insights, setInsights] = useState({ examSummaries: [], lowestPassRate: [], highestPassRate: [] });
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ q: '', grade: '', subjectId: '', status: '', academicYear: '', semester: '', createdBy: '' });
  const [page, setPage] = useState(1);
  const [selectedExamId, setSelectedExamId] = useState(null);
  const [exporting, setExporting] = useState(false);

  // Proctoring state
  const [proctorExamId, setProctorExamId] = useState('');
  const [proctorExam, setProctorExam] = useState(null);
  const [board, setBoard] = useState([]);
  const [counts, setCounts] = useState({ total: 0, inProgress: 0, submitted: 0, withViolations: 0 });
  const [proctorLoading, setProctorLoading] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const [toast, setToast] = useState(null);
  const [online, setOnline] = useState(false);
  const [proctorTabView, setProctorTabView] = useState('board');
  const [timeline, setTimeline] = useState([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const wsRef = useRef(null);
  const toastTimer = useRef(null);

  // Print state
  const [printExam, setPrintExam] = useState('');
  const [printGrade, setPrintGrade] = useState('');
  const [printSection, setPrintSection] = useState('');
  const [studentsList, setStudentsList] = useState([]);
  const [printResults, setPrintResults] = useState([]);
  const [printTitle, setPrintTitle] = useState('');
  const [printLoading, setPrintLoading] = useState(false);

  const academicYearCur = session?.academicYear || options.academicYears?.find(y => y.isCurrent)?.name || '—';

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.get('/exam-oversight/overview');
      setOverview(res.data);
    } catch {}
  }, []);

  const loadOptions = useCallback(async () => {
    try {
      const res = await api.get('/exam-oversight/options');
      setOptions(res.data || {});
    } catch {}
  }, []);

  const loadExams = useCallback(async () => {
    try {
      const params = {};
      if (filters.q) params.q = filters.q;
      if (filters.grade) params.grade = filters.grade;
      if (filters.subjectId) params.subjectId = filters.subjectId;
      if (filters.status) params.status = filters.status;
      if (filters.academicYear) params.academicYear = filters.academicYear;
      if (filters.semester) params.semester = filters.semester;
      if (filters.createdBy) params.createdBy = filters.createdBy;
      params.page = page;
      params.limit = 50;
      const res = await api.get('/exam-oversight/exams', { params });
      setExams(res.data || { exams: [], total: 0, page: 1, limit: 50 });
    } catch {}
  }, [filters, page]);

  const loadResults = useCallback(async () => {
    try {
      const params = {};
      if (filters.grade) params.grade = filters.grade;
      if (filters.academicYear) params.academicYear = filters.academicYear;
      if (filters.q) params.q = filters.q;
      const res = await api.get('/exam-oversight/results', { params });
      setResults(res.data.results || []);
    } catch {}
  }, [filters]);

  const loadCalendar = useCallback(async () => {
    try {
      const params = {};
      if (filters.grade) params.grade = filters.grade;
      const res = await api.get('/exam-oversight/calendar', { params });
      setCalendar(res.data || { events: [], conflicts: [] });
    } catch {}
  }, [filters]);

  const loadInsights = useCallback(async () => {
    try {
      const params = {};
      if (filters.grade) params.grade = filters.grade;
      const res = await api.get('/exam-oversight/insights', { params });
      setInsights(res.data || { examSummaries: [], lowestPassRate: [], highestPassRate: [] });
    } catch {}
  }, [filters]);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadOverview(), loadOptions(), loadExams(), loadResults(), loadCalendar(), loadInsights()]).finally(() => setLoading(false));
  }, [loadOverview, loadOptions, loadExams, loadResults, loadCalendar, loadInsights]);

  useEffect(() => { setPage(1); }, [filters]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const params = {};
      if (filters.q) params.q = filters.q;
      if (filters.grade) params.grade = filters.grade;
      if (filters.subjectId) params.subjectId = filters.subjectId;
      if (filters.status) params.status = filters.status;
      if (filters.academicYear) params.academicYear = filters.academicYear;
      if (filters.semester) params.semester = filters.semester;
      if (filters.createdBy) params.createdBy = filters.createdBy;
      const res = await api.get('/exam-oversight/export', { params, responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'exam-oversight.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      alert(e.response?.data?.error || 'Failed to export exams.');
    } finally {
      setExporting(false);
    }
  };

  // Proctoring functions
  const fetchLive = useCallback(async () => {
    if (!proctorExamId) return;
    try {
      const res = await api.get(`/admin/exams/${proctorExamId}/live`);
      setProctorExam(res.data.exam);
      setBoard(res.data.board || []);
      setCounts(res.data.counts || { total: 0, inProgress: 0, submitted: 0, withViolations: 0 });
      setLastSync(new Date());
    } catch (e) {
      if (e.response?.status === 404) setProctorExam({ notFound: true });
    } finally {
      setProctorLoading(false);
    }
  }, [proctorExamId]);

  const fetchTimeline = useCallback(async () => {
    if (!proctorExamId) return;
    setTimelineLoading(true);
    try {
      const res = await api.get(`/admin/exams/${proctorExamId}/proctor-report`);
      const events = (res.data.sessions || []).flatMap(s => (s.events || []).map(ev => ({ ...ev, name: s.name, studentId: s.studentId, grade: s.grade, section: s.section, sessionId: s.sessionId })));
      events.sort((a, b) => new Date(b.at) - new Date(a.at));
      setTimeline(events);
    } catch {
      setTimeline([]);
    } finally {
      setTimelineLoading(false);
    }
  }, [proctorExamId]);

  useEffect(() => {
    if (proctorExamId && activeTab === 'proctor') {
      setProctorLoading(true);
      fetchLive();
      const iv = setInterval(fetchLive, 4000);
      return () => clearInterval(iv);
    }
  }, [proctorExamId, activeTab, fetchLive]);

  useEffect(() => {
    if (!proctorExamId || activeTab !== 'proctor') return;
    const token = localStorage.getItem('token') || session?.token || '';
    try {
      const ws = new WebSocket(`${WS_URL}?token=${token}&portal=admin`);
      wsRef.current = ws;
      ws.onopen = () => setOnline(true);
      ws.onclose = () => setOnline(false);
      ws.onerror = () => setOnline(false);
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === 'cheat_alert' && msg.examId === proctorExamId) {
            setToast({ msg: `${msg.studentId} — ${labelOf(msg.event)} (violation #${msg.flags}${msg.score != null ? ' · score ' + msg.score + '%' : ''})`, kind: 'alert' });
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(() => setToast(null), 6000);
            fetchLive();
          } else if (msg.type === 'exam_live_update' && msg.examId === proctorExamId) {
            fetchLive();
          }
        } catch {}
      };
      return () => { try { ws.close(); } catch {} };
    } catch {}
  }, [proctorExamId, activeTab, fetchLive]);

  const flagSession = async (row) => {
    if (!window.confirm(`Flag ${row.studentName || row.studentId} for a live-displayed violation?`)) return;
    try {
      await api.post(`/admin/exams/${proctorExamId}/live/flag`, { sessionId: row.sessionId, note: 'flagged by invigilator' });
      setToast({ msg: `Flagged ${row.studentName || row.studentId} — discipline evidence added`, kind: 'ok' });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 6000);
      fetchLive();
    } catch (e) {
      alert(e.response?.data?.error || 'Failed to flag.');
    }
  };

  // Print functions
  useEffect(() => {
    if (activeTab === 'print') {
      api.get('/admin/exams').then(res => setOptions(o => ({ ...o, exams: res.data.exams || [] }))).catch(() => {});
      api.get('/admin/class-list').then(res => setStudentsList(res.data.students || [])).catch(() => {});
    }
  }, [activeTab]);

  const printExamsList = options.exams || exams.exams || [];
  const printGrades = [...new Set(studentsList.map(s => s.grade))].sort((a, b) => a - b);
  const printSections = [...new Set(studentsList.filter(s => !printGrade || s.grade === Number(printGrade)).map(s => s.section))].sort();

  const generatePrint = async () => {
    if (!printExam || !printGrade || !printSection) return;
    setPrintLoading(true);
    try {
      const res = await api.get(`/admin/exams/${printExam}/results`);
      const allResults = res.data.results || [];
      const gradeNum = Number(printGrade);
      const filtered = allResults.filter(r => {
        const st = studentsList.find(s => s.studentId === r.student || s.studentId === r.studentId);
        return st && st.grade === gradeNum && st.section === printSection;
      });
      setPrintResults(filtered);
      setPrintTitle(res.data.exam?.title || 'Exam');
    } catch {} finally { setPrintLoading(false); }
  };

  const doPrint = () => { window.print(); };
  const severity = row => row.cheatFlags === 0 ? 'ok' : row.cheatFlags <= 3 ? 'warn' : 'danger';
  const stats = overview?.stats || { totalExams: 0, activeNow: 0, upcoming: 0, awaitingResults: 0, resultsReleased: 0 };
  const pagesTotal = Math.max(1, Math.ceil((exams.total || 0) / (exams.limit || 50)));

  return (
    <div className="exam-ov-page">
      {toast && (
        <div style={{
          position: 'fixed', top: 18, right: 18, zIndex: 9999, maxWidth: 380,
          padding: '14px 20px', borderRadius: 999, boxShadow: '0 20px 40px rgba(0,0,0,.5)',
          background: toast.kind === 'ok' ? 'linear-gradient(90deg, rgba(16,185,129,.95), rgba(5,150,105,.95))' : 'linear-gradient(90deg, rgba(239,68,68,.95), rgba(220,38,38,.95))',
          color: '#fff', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10
        }}>
          <Icon name={toast.kind === 'ok' ? 'check' : 'shield'} size={16} /> {toast.msg}
        </div>
      )}

      <header className="exam-ov-hero">
        <div className="exam-ov-hero__content">
          <span className="exam-ov-kicker">Exam Management</span>
          <h1 className="exam-ov-hero__title">Exams</h1>
          <p className="exam-ov-hero__subtitle">
            Oversight of every exam across the school — schedules, live proctoring, results publication, and class result printing in one premium workspace.
          </p>
          <div className="exam-ov-hero__meta">
            <div className="exam-ov-meta-pill">
              <span className="exam-ov-meta-pill__label">Academic Year</span>
              <span className="exam-ov-meta-pill__value">{academicYearCur}</span>
            </div>
            <div className="exam-ov-meta-pill">
              <span className="exam-ov-meta-pill__label">Total Exams</span>
              <span className="exam-ov-meta-pill__value">{stats.totalExams}</span>
            </div>
            <div className="exam-ov-meta-pill">
              <span className="exam-ov-meta-pill__label">Active Now</span>
              <span className="exam-ov-meta-pill__value">{stats.activeNow}</span>
            </div>
            <div className="exam-ov-meta-pill">
              <span className="exam-ov-meta-pill__label">Awaiting Results</span>
              <span className="exam-ov-meta-pill__value">{stats.awaitingResults}</span>
            </div>
            <div className="exam-ov-meta-pill">
              <span className="exam-ov-meta-pill__label">Released</span>
              <span className="exam-ov-meta-pill__value">{stats.resultsReleased}</span>
            </div>
          </div>
        </div>
        <div className="exam-ov-actions">
          <button className="exam-ov-btn" onClick={handleExport} disabled={exporting}><Icon name="download" size={14} /> {exporting ? 'Exporting...' : 'Export CSV'}</button>
          <button className="exam-ov-btn" onClick={() => { setLoading(true); Promise.all([loadOverview(), loadOptions(), loadExams(), loadResults(), loadCalendar(), loadInsights()]).finally(() => setLoading(false)); }}><Icon name="refresh" size={14} /> Refresh</button>
        </div>
      </header>

      <nav className="exam-ov-tabs">
        {TABS.map(tab => (
          <button key={tab.id} className={`exam-ov-tab ${activeTab === tab.id ? 'is-active' : ''}`} onClick={() => setActiveTab(tab.id)}>
            <Icon name={tab.icon} size={14} /> {tab.label}
          </button>
        ))}
      </nav>

      {activeTab === 'overview' && (
        <section className="exam-ov-stats">
          <article className="exam-ov-stat">
            <span className="exam-ov-stat__label">Total Exams</span>
            <span className="exam-ov-stat__value">{stats.totalExams}</span>
            <span className="exam-ov-stat__detail">Across all grades & subjects</span>
          </article>
          <article className="exam-ov-stat">
            <span className="exam-ov-stat__label">Active Now</span>
            <span className="exam-ov-stat__value" style={{ color: '#34d399' }}>{stats.activeNow}</span>
            <span className="exam-ov-stat__detail">Currently open for students</span>
          </article>
          <article className="exam-ov-stat">
            <span className="exam-ov-stat__label">Upcoming</span>
            <span className="exam-ov-stat__value" style={{ color: '#60a5fa' }}>{stats.upcoming}</span>
            <span className="exam-ov-stat__detail">Scheduled to start</span>
          </article>
          <article className="exam-ov-stat">
            <span className="exam-ov-stat__label">Awaiting Results</span>
            <span className="exam-ov-stat__value" style={{ color: '#f59e0b' }}>{stats.awaitingResults}</span>
            <span className="exam-ov-stat__detail">Closed, results not yet released</span>
          </article>
          <article className="exam-ov-stat">
            <span className="exam-ov-stat__label">Results Released</span>
            <span className="exam-ov-stat__value" style={{ color: '#22d3ee' }}>{stats.resultsReleased}</span>
            <span className="exam-ov-stat__detail">Visible to students/parents</span>
          </article>
        </section>
      )}
      {activeTab === 'proctor' && (
        <div className="exam-ov-page" style={{ gap: 20 }}>
          {toast && (
            <div style={{
              position: 'fixed', top: 18, right: 18, zIndex: 9999, maxWidth: 380,
              padding: '14px 20px', borderRadius: 999, boxShadow: '0 20px 40px rgba(0,0,0,.5)',
              background: toast.kind === 'ok' ? 'linear-gradient(90deg, rgba(16,185,129,.95), rgba(5,150,105,.95))' : 'linear-gradient(90deg, rgba(239,68,68,.95), rgba(220,38,38,.95))',
              color: '#fff', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10
            }}>
              <Icon name={toast.kind === 'ok' ? 'check' : 'shield'} size={16} /> {toast.msg}
            </div>
          )}
          <section className="exam-ov-panel">
            <header className="exam-ov-panel__header">
              <div>
                <h2 className="exam-ov-panel__title">Live Proctoring</h2>
                <p className="exam-ov-panel__subtitle">Monitor active exams in real-time with violation tracking</p>
              </div>
            </header>
            <div style={{ padding: '20px 26px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
              <div className="exam-ov-filter">
                <span className="exam-ov-filter__label">Select Exam</span>
                <select className="exam-ov-filter__select" value={proctorExamId} onChange={e => { setProctorExamId(e.target.value); setProctorLoading(true); setBoard([]); }}>
                  <option value="">Choose an exam to monitor</option>
                  {(exams.exams || []).map(ex => <option key={ex._id} value={ex._id}>{ex.title} (Grade {ex.gradeLevel})</option>)}
                </select>
              </div>
              {proctorExamId && (
                <>
                  <div className="exam-ov-meta-pill">
                    <span className="exam-ov-meta-pill__label">Connection</span>
                    <span className="exam-ov-meta-pill__value">{online ? 'Real-time connected' : 'Reconnecting...'}</span>
                  </div>
                  {lastSync && <div className="exam-ov-meta-pill"><span className="exam-ov-meta-pill__label">Updated</span><span className="exam-ov-meta-pill__value">{lastSync.toLocaleTimeString()}</span></div>}
                  <button className="exam-ov-btn" onClick={fetchLive}><Icon name="refresh" size={14} /> Refresh Live</button>
                </>
              )}
            </div>
          </section>

          {proctorExamId && (
            <>
              <section className="exam-ov-stats">
                <article className="exam-ov-stat">
                  <span className="exam-ov-stat__label">Total Sessions</span>
                  <span className="exam-ov-stat__value">{counts.total}</span>
                  <span className="exam-ov-stat__detail">Students assigned</span>
                </article>
                <article className="exam-ov-stat">
                  <span className="exam-ov-stat__label">In Progress</span>
                  <span className="exam-ov-stat__value" style={{ color: '#60a5fa' }}>{counts.inProgress}</span>
                  <span className="exam-ov-stat__detail">Actively writing</span>
                </article>
                <article className="exam-ov-stat">
                  <span className="exam-ov-stat__label">Submitted</span>
                  <span className="exam-ov-stat__value" style={{ color: '#34d399' }}>{counts.submitted}</span>
                  <span className="exam-ov-stat__detail">Completed</span>
                </article>
                <article className="exam-ov-stat">
                  <span className="exam-ov-stat__label">With Violations</span>
                  <span className="exam-ov-stat__value" style={{ color: counts.withViolations ? '#f87171' : 'var(--text-muted)' }}>{counts.withViolations}</span>
                  <span className="exam-ov-stat__detail">Require review</span>
                </article>
              </section>

              <nav className="exam-ov-tabs">
                <button className={`exam-ov-tab ${proctorTabView === 'board' ? 'is-active' : ''}`} onClick={() => setProctorTabView('board')}><Icon name="users" size={14} /> Live Board</button>
                <button className={`exam-ov-tab ${proctorTabView === 'timeline' ? 'is-active' : ''}`} onClick={() => { setProctorTabView('timeline'); fetchTimeline(); }}><Icon name="fileText" size={14} /> Proctoring Timeline</button>
              </nav>

              <section className="exam-ov-panel">
                {proctorTabView === 'timeline' ? (
                  <TimelineView timeline={timeline} loading={timelineLoading} onRefresh={fetchTimeline} />
                ) : proctorLoading ? (
                  <div className="spinner" />
                ) : board.length === 0 ? (
                  <div className="exam-ov-empty">No students have started this exam yet. Scores update live as they answer.</div>
                ) : (
                  <div className="exam-ov-table-wrap">
                    <table className="exam-ov-table">
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Status</th>
                          <th>Live Score</th>
                          <th>Answered</th>
                          <th>Elapsed</th>
                          <th>Calculator</th>
                          <th>Violations</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {board.map(row => {
                          const sev = severity(row);
                          return (
                            <tr key={row.sessionId} style={{ background: sev === 'danger' ? 'rgba(239,68,68,.08)' : sev === 'warn' ? 'rgba(245,158,11,.06)' : 'none' }}>
                              <td>
                                <div className="exam-ov-table__title">{row.studentName || row.studentId}</div>
                                <div className="exam-ov-table__sub">{row.studentId}{row.grade ? ` · Grade ${row.grade}` : ''}{row.section ? ` · Sec ${row.section}` : ''}</div>
                              </td>
                              <td>{row.status === 'in_progress' ? <span className="exam-ov-chip exam-ov-chip--green">LIVE</span> : <span className="exam-ov-chip exam-ov-chip--gray">Submitted</span>}</td>
                              <td>
                                {row.total > 0 ? (
                                  <div>
                                    <span style={{ fontWeight: 800, fontSize: 16, color: row.score >= 50 ? '#34d399' : '#f87171' }}>{row.score}%</span>
                                    <span className="exam-ov-table__sub">  {row.earned}/{row.total} pts</span>
                                  </div>
                                ) : <span className="exam-ov-table__sub">—</span>}
                              </td>
                              <td><span style={{ fontWeight: 600 }}>{row.answered}</span> / {row.total}</td>
                              <td className="exam-ov-table__sub">{row.elapsed || '—'}</td>
                              <td>
                                {row.calculatorUnlocked ? <span className="exam-ov-chip exam-ov-chip--amber">Unlocked ({row.calculatorUnlocks || 0})</span> : <span className="exam-ov-chip exam-ov-chip--gray">Locked</span>}
                              </td>
                              <td>
                                <span className={`exam-ov-chip ${row.cheatFlags > 3 ? 'exam-ov-chip--red' : row.cheatFlags > 0 ? 'exam-ov-chip--amber' : 'exam-ov-chip--green'}`}>
                                  {row.cheatFlags || 0} {row.cheatFlags === 1 ? 'flag' : 'flags'}
                                </span>
                                {(row.cheatEvents || []).filter((ev) => ev.evidenceUrl).slice(-1).map((ev, i) => (
                                  <div key={`ev-${i}`} style={{ marginTop: 6 }}>
                                    <EvidenceThumb url={ev.evidenceUrl} />
                                  </div>
                                ))}
                              </td>
                              <td><button className="exam-ov-btn" onClick={() => flagSession(row)}><Icon name="shield" size={14} /> Flag</button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {!proctorExamId && (
            <section className="exam-ov-panel">
              <div className="exam-ov-empty">Select an exam above to start live proctoring and view violation history.</div>
            </section>
          )}
        </div>
      )}
      {activeTab === 'print' && (
        <div className="exam-ov-page" style={{ gap: 20 }}>
          <section className="exam-ov-panel">
            <header className="exam-ov-panel__header">
              <div>
                <h2 className="exam-ov-panel__title">Print Class Results</h2>
                <p className="exam-ov-panel__subtitle">Generate clean, printable class-wide exam result sheets</p>
              </div>
              {printResults.length > 0 && <button className="exam-ov-btn" onClick={doPrint}><Icon name="printer" size={14} /> Print Class Sheet</button>}
            </header>
            <div style={{ padding: '20px 26px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
              <div className="exam-ov-filter">
                <span className="exam-ov-filter__label">Exam</span>
                <select className="exam-ov-filter__select" value={printExam} onChange={e => setPrintExam(e.target.value)}>
                  <option value="">Select Exam</option>
                  {printExamsList.map(ex => <option key={ex._id} value={ex._id}>{ex.title}</option>)}
                </select>
              </div>
              <div className="exam-ov-filter">
                <span className="exam-ov-filter__label">Grade</span>
                <select className="exam-ov-filter__select" value={printGrade} onChange={e => { setPrintGrade(e.target.value); setPrintSection(''); }}>
                  <option value="">Select Grade</option>
                  {printGrades.map(g => <option key={g} value={g}>Grade {g}</option>)}
                </select>
              </div>
              <div className="exam-ov-filter">
                <span className="exam-ov-filter__label">Section</span>
                <select className="exam-ov-filter__select" value={printSection} onChange={e => setPrintSection(e.target.value)}>
                  <option value="">Select Section</option>
                  {printSections.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <button className="exam-ov-btn" onClick={generatePrint} disabled={printLoading || !printExam || !printGrade || !printSection}>
                <Icon name="search" size={14} /> {printLoading ? 'Generating...' : 'Generate Sheet'}
              </button>
            </div>
          </section>

          {printResults.length > 0 && (
            <section className="exam-ov-panel print-area" style={{ background: '#fff', color: '#111', border: 'none', boxShadow: 'none' }}>
              <div style={{ padding: '40px', textAlign: 'center' }}>
                <h2 style={{ color: '#111', fontSize: 28, fontWeight: 800, margin: 0 }}>{session?.school_name || 'EduOS'}</h2>
                <p style={{ color: '#444', fontSize: 16, marginTop: 8 }}>{printTitle} — Grade {printGrade} {printSection}</p>
                <p style={{ color: '#666', fontSize: 13, marginTop: 4 }}>Generated on {new Date().toLocaleDateString()}</p>
              </div>
              <div style={{ padding: '0 40px 40px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#f8f9fa' }}>
                      <th style={{ textAlign: 'left', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>#</th>
                      <th style={{ textAlign: 'left', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Student Name</th>
                      <th style={{ textAlign: 'left', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Student ID</th>
                      <th style={{ textAlign: 'center', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Score (%)</th>
                      <th style={{ textAlign: 'center', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printResults.map((r, i) => {
                      const st = studentsList.find(s => s.studentId === r.student || s.studentId === r.studentId);
                      const pct = r.score != null ? Math.round(r.score) : (r.session?.score != null ? Math.round(r.session.score) : '—');
                      return (
                        <tr key={i}>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111' }}>{i + 1}</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111', fontWeight: 600 }}>{st ? `${st.firstName} ${st.lastName}` : r.studentName || r.name || '—'}</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111' }}>{r.student || r.studentId}</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111', textAlign: 'center', fontWeight: 700 }}>{pct}%</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111', textAlign: 'center' }}>{r.status || 'Submitted'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {printResults.length === 0 && !printLoading && printExam && printGrade && printSection && (
            <section className="exam-ov-panel"><div className="exam-ov-empty">No results found for this selection.</div></section>
          )}

          <style>{`
            @media print {
              .exam-ov-hero, .exam-ov-tabs, .exam-ov-actions, .no-print { display: none !important; }
              .exam-ov-page { gap: 0; }
              .exam-ov-panel { border: none !important; box-shadow: none !important; background: #fff !important; }
              .print-area { display: block !important; }
              body { background: #fff !important; }
            }
          `}</style>
        </div>
      )}

      {selectedExamId && <ExamDetailDrawer examId={selectedExamId} onClose={() => setSelectedExamId(null)} />}
    </div>
  );
}
