import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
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

function publicationChip(status) {
  if (status === 'released') return <span className="exam-ov-chip exam-ov-chip--green">Released</span>;
  if (status === 'scheduled') return <span className="exam-ov-chip exam-ov-chip--amber">Scheduled</span>;
  if (status === 'awaiting') return <span className="exam-ov-chip exam-ov-chip--blue">Awaiting release</span>;
  if (status === 'hidden') return <span className="exam-ov-chip exam-ov-chip--red">Hidden</span>;
  return <span className="exam-ov-chip exam-ov-chip--gray">Not ready</span>;
}

function percentText(value) {
  if (value === null || value === undefined) return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${n.toFixed(1)}%`;
}

// The print sheet reads the same results endpoint every other results view
// uses. Fold either the flat row shape or the older nested session/student
// shape into one predictable row so the sheet can never render `[object Object]`
// or drop a submission.
function normalizePrintRow(r) {
  const sess = r?.session || {};
  const st = r?.student && typeof r.student === 'object' ? r.student : {};
  const studentId = r?.studentId
    || st.studentId
    || (typeof r?.student === 'string' || typeof r?.student === 'number' ? r.student : '')
    || sess.studentId
    || '';
  const name = r?.studentName || r?.name
    || [st.firstName, st.lastName].filter(Boolean).join(' ')
    || studentId;
  const toCount = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    ...r,
    sessionId: r?.sessionId || sess._id || '',
    studentId,
    studentName: name,
    grade: r?.grade ?? st.grade ?? null,
    section: r?.section ?? st.section ?? '',
    status: r?.status || sess.status || 'submitted',
    score: r?.score ?? sess.score ?? null,
    correctCount: toCount(r?.correctCount),
    questionCount: toCount(r?.questionCount)
  };
}

function computePrintStats(rows, passMark, passMarkRaw, maxMarks) {
  const scores = rows
    .map(r => (r.score == null ? null : Number(r.score)))
    .filter(v => v != null && Number.isFinite(v));
  const total = rows.length;
  const passed = passMark != null ? scores.filter(s => s >= passMark).length : null;
  const failed = passMark != null ? scores.length - passed : null;
  const passRate = passMark != null && scores.length ? (passed / scores.length) * 100 : null;
  const failRate = passRate != null ? 100 - passRate : null;
  const average = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const rawPass = passMarkRaw != null
    ? passMarkRaw
    : (passMark != null && maxMarks != null ? (passMark * maxMarks) / 100 : null);
  return {
    total,
    scored: scores.length,
    passed,
    failed,
    passRate,
    failRate,
    average,
    highest: scores.length ? Math.max(...scores) : null,
    lowest: scores.length ? Math.min(...scores) : null,
    passMark,
    passMarkRaw: rawPass,
    maxMarks
  };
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
  const [releasingId, setReleasingId] = useState('');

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
  const [printSelectedSections, setPrintSelectedSections] = useState([]);
  const [printExams, setPrintExams] = useState([]);
  const [printExamsLoading, setPrintExamsLoading] = useState(false);
  const [printExamResults, setPrintExamResults] = useState([]);
  const [printPassMark, setPrintPassMark] = useState(null);
  const [printPassMarkRaw, setPrintPassMarkRaw] = useState(null);
  const [printMaxMarks, setPrintMaxMarks] = useState(null);
  const [printLoading, setPrintLoading] = useState(false);
  const [printError, setPrintError] = useState('');

  const currentAcademicYear = options.academicYears?.find(y => y.isCurrent)?.name
    || session?.academicYear
    || '';
  const academicYearCur = currentAcademicYear || '—';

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

  const releaseExamResults = async (exam, releaseDate) => {
    if (!exam?._id) return;
    setReleasingId(exam._id);
    try {
      await api.put(`/admin/exams/${exam._id}/results-release`, { releaseDate });
      setToast({ msg: releaseDate ? `Results released for ${exam.title}.` : `Results hidden for ${exam.title}.`, kind: 'ok' });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 5000);
      await Promise.all([loadResults(), loadExams(), loadOverview()]);
    } catch (e) {
      alert(e.response?.data?.error || 'Failed to update results publication.');
    } finally {
      setReleasingId('');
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
  // Only papers from the current academic year are offered for printing. The
  // grade comes from the selected exam, so the user only picks the exam and
  // the section; grade and subject are shown in the exam label for clarity.
  useEffect(() => {
    if (activeTab !== 'print') return undefined;
    let cancelled = false;
    setPrintExamsLoading(true);
    setPrintError('');
    const params = { limit: 100 };
    if (currentAcademicYear) params.academicYear = currentAcademicYear;
    api.get('/exam-oversight/exams', { params })
      .then(res => {
        if (cancelled) return;
        const list = res.data?.exams || [];
        setPrintExams(currentAcademicYear
          ? list.filter(ex => String(ex.academicYear || '') === String(currentAcademicYear))
          : list);
      })
      .catch(e => {
        if (!cancelled) setPrintError(e.response?.data?.error || 'Could not load exams for printing.');
      })
      .finally(() => {
        if (!cancelled) setPrintExamsLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeTab, currentAcademicYear]);

  useEffect(() => {
    if (activeTab !== 'print' || !printExam) {
      setPrintExamResults([]);
      setPrintPassMark(null);
      setPrintPassMarkRaw(null);
      setPrintMaxMarks(null);
      setPrintLoading(false);
      return undefined;
    }
    let cancelled = false;
    setPrintLoading(true);
    setPrintError('');
    setPrintExamResults([]);
    setPrintPassMark(null);
    setPrintPassMarkRaw(null);
    setPrintMaxMarks(null);
    api.get(`/admin/exams/${printExam}/results`)
      .then(res => {
        if (cancelled) return;
        setPrintExamResults((res.data?.results || []).map(normalizePrintRow));
        const pm = res.data?.passMark ?? res.data?.exam?.passMark ?? null;
        const pmNum = pm == null ? null : Number(pm);
        setPrintPassMark(Number.isFinite(pmNum) ? pmNum : null);
        const raw = res.data?.passMarkRaw;
        const rawNum = raw == null ? null : Number(raw);
        setPrintPassMarkRaw(Number.isFinite(rawNum) ? rawNum : null);
        const mm = res.data?.maxMarks ?? res.data?.exam?.maxMarks ?? null;
        const mmNum = mm == null ? null : Number(mm);
        setPrintMaxMarks(Number.isFinite(mmNum) && mmNum > 0 ? mmNum : null);
      })
      .catch(e => {
        if (!cancelled) {
          setPrintError(e.response?.data?.error
            || (e.response?.status === 403
              ? 'You do not have permission to view results for this exam.'
              : 'Could not load results for this exam.'));
        }
      })
      .finally(() => {
        if (!cancelled) setPrintLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeTab, printExam]);

  const printSelectedExam = useMemo(
    () => printExams.find(ex => String(ex._id) === String(printExam)) || null,
    [printExams, printExam]
  );
  const printGrade = printSelectedExam?.gradeLevel ?? null;
  const printSubjectName = printSelectedExam?.subject?.name
    || (options.subjects || []).find(s => String(s._id) === String(printSelectedExam?.subjectId))?.name
    || '';
  const printSections = useMemo(() => {
    const targetGrade = printGrade != null ? Number(printGrade) : null;
    const sections = new Set();
    for (const r of printExamResults) {
      const rowGrade = r.grade != null ? Number(r.grade) : null;
      if (targetGrade != null && rowGrade != null && rowGrade !== targetGrade) continue;
      if (r.section) sections.add(String(r.section));
    }
    return [...sections].sort((a, b) => a.localeCompare(b));
  }, [printExamResults, printGrade]);
  // The school pass rule is a percentage (for example 80%). On a paper out of
  // 10 that is 8 marks; on a paper out of 50 it is 40 marks. Keep the percentage
  // comparison for pass/fail and show the raw threshold alongside it.
  const printMax = printMaxMarks
    ?? (Number(printSelectedExam?.maxMarks) > 0 ? Number(printSelectedExam.maxMarks) : null);
  const fmtMark = (v) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Math.round(Number(v) * 100) / 100;
    return Number.isInteger(n) ? String(n) : String(n);
  };
  const printSelectedValid = useMemo(
    () => printSections.filter(section => printSelectedSections.includes(section)),
    [printSections, printSelectedSections]
  );
  // Every selected section gets its own block and its own statistics so
  // multiple sections can print in one job without their rows mixing.
  const printSectionReports = useMemo(() => {
    if (!printExam || printSelectedValid.length === 0) return [];
    const targetGrade = printGrade != null ? Number(printGrade) : null;
    return printSelectedValid.map(section => {
      const rows = printExamResults.filter(r => {
        const rowGrade = r.grade != null ? Number(r.grade) : targetGrade;
        const gradeMatches = targetGrade == null || rowGrade == null || rowGrade === targetGrade;
        return gradeMatches && String(r.section || '') === String(section);
      });
      return {
        section,
        rows,
        stats: computePrintStats(rows, printPassMark, printPassMarkRaw, printMax)
      };
    });
  }, [printExam, printSelectedValid, printGrade, printExamResults, printPassMark, printPassMarkRaw, printMax]);
  const togglePrintSection = (section) => {
    setPrintSelectedSections(prev => (
      prev.includes(section) ? prev.filter(s => s !== section) : [...prev, section]
    ));
  };
  const allPrintSectionsSelected = printSections.length > 0
    && printSections.every(section => printSelectedSections.includes(section));
  const fmtRate = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v).toFixed(1)}%`);
  const printExamLabel = (ex) => {
    const subject = ex.subject?.name
      || (options.subjects || []).find(s => String(s._id) === String(ex.subjectId))?.name
      || 'No subject';
    return `${subject} — ${ex.title} (Grade ${ex.gradeLevel})`;
  };

  const doPrint = () => { window.print(); };
  const severity = row => row.cheatFlags === 0 ? 'ok' : row.cheatFlags <= 3 ? 'warn' : 'danger';
  const stats = overview?.stats || { totalExams: 0, activeNow: 0, upcoming: 0, awaitingResults: 0, resultsReleased: 0 };
  const pagesTotal = Math.max(1, Math.ceil((exams.total || 0) / (exams.limit || 50)));
  const gradeOptions = [...new Set([
    ...(options.subjects || []).map(s => s.gradeLevel).filter(v => v !== null && v !== undefined),
    9, 10, 11, 12
  ])].sort((a, b) => Number(a) - Number(b));
  const setFilter = (key, value) => setFilters(f => ({ ...f, [key]: value }));
  const filterControls = (
    <div className="exam-ov-filters">
      <div className="exam-ov-filter exam-ov-filter__search">
        <span className="exam-ov-filter__label">Search</span>
        <input
          className="exam-ov-filter__input"
          type="search"
          placeholder="Exam title…"
          aria-label="Search exams"
          value={filters.q}
          onChange={e => setFilter('q', e.target.value)}
        />
      </div>
      <div className="exam-ov-filter">
        <span className="exam-ov-filter__label">Grade</span>
        <select className="exam-ov-filter__select" aria-label="Filter by grade" value={filters.grade} onChange={e => setFilter('grade', e.target.value)}>
          <option value="">All grades</option>
          {gradeOptions.map(g => <option key={g} value={g}>Grade {g}</option>)}
        </select>
      </div>
      <div className="exam-ov-filter">
        <span className="exam-ov-filter__label">Subject</span>
        <select className="exam-ov-filter__select" aria-label="Filter by subject" value={filters.subjectId} onChange={e => setFilter('subjectId', e.target.value)}>
          <option value="">All subjects</option>
          {(options.subjects || []).map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
        </select>
      </div>
      <div className="exam-ov-filter">
        <span className="exam-ov-filter__label">Status</span>
        <select className="exam-ov-filter__select" aria-label="Filter by status" value={filters.status} onChange={e => setFilter('status', e.target.value)}>
          <option value="">All statuses</option>
          <option value="pending">Draft / Pending</option>
          <option value="active">Open now</option>
          <option value="closed">Closed</option>
        </select>
      </div>
      <div className="exam-ov-filter">
        <span className="exam-ov-filter__label">Creator</span>
        <select className="exam-ov-filter__select" aria-label="Filter by creator" value={filters.createdBy} onChange={e => setFilter('createdBy', e.target.value)}>
          <option value="">All creators</option>
          {(options.creators || []).map(c => (
            <option key={c._id} value={c._id}>{[c.firstName, c.lastName].filter(Boolean).join(' ') || c.role || c._id}</option>
          ))}
        </select>
      </div>
      <div className="exam-ov-filter">
        <span className="exam-ov-filter__label">Academic Year</span>
        <select className="exam-ov-filter__select" aria-label="Filter by academic year" value={filters.academicYear} onChange={e => setFilter('academicYear', e.target.value)}>
          <option value="">All years</option>
          {(options.academicYears || []).map(y => <option key={y.name || y} value={y.name || y}>{y.name || y}</option>)}
        </select>
      </div>
      <div className="exam-ov-filter">
        <span className="exam-ov-filter__label">Semester</span>
        <select className="exam-ov-filter__select" aria-label="Filter by semester" value={filters.semester} onChange={e => setFilter('semester', e.target.value)}>
          <option value="">Both</option>
          <option value="1">Semester 1</option>
          <option value="2">Semester 2</option>
        </select>
      </div>
      <button
        type="button"
        className="exam-ov-btn"
        onClick={() => setFilters({ q: '', grade: '', subjectId: '', status: '', academicYear: '', semester: '', createdBy: '' })}
      >
        Clear filters
      </button>
    </div>
  );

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

      {activeTab === 'exams' && (
        <section className="exam-ov-panel">
          <header className="exam-ov-panel__header">
            <div>
              <h2 className="exam-ov-panel__title">All Exams</h2>
              <p className="exam-ov-panel__subtitle">Every paper in the school — view details, questions and results. Editing stays with each exam's creator.</p>
            </div>
            <span className="exam-ov-chip exam-ov-chip--gray">{exams.total || 0} total</span>
          </header>
          {filterControls}
          {loading && (exams.exams || []).length === 0 ? (
            <div className="spinner" />
          ) : (exams.exams || []).length === 0 ? (
            <div className="exam-ov-empty">No exams match these filters.</div>
          ) : (
            <div className="exam-ov-table-wrap">
              <table className="exam-ov-table">
                <thead>
                  <tr>
                    <th>Exam</th>
                    <th>Creator</th>
                    <th>Status</th>
                    <th>Questions</th>
                    <th>Submissions</th>
                    <th>Results</th>
                    <th>Scheduled start</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {(exams.exams || []).map(ex => (
                    <tr key={ex._id}>
                      <td>
                        <div className="exam-ov-table__title">{ex.title}</div>
                        <div className="exam-ov-table__sub">
                          {ex.subject?.name || 'No subject'} · Grade {ex.gradeLevel}
                          {ex.academicYear ? ` · ${ex.academicYear}` : ''}
                        </div>
                      </td>
                      <td className="exam-ov-table__sub">{ex.createdByUser?.name || '—'}</td>
                      <td>{statusChip(ex)}</td>
                      <td>{ex.questionCount ?? 0}</td>
                      <td>{ex.submittedCount ?? 0} / {ex.sessionCount ?? 0}</td>
                      <td>{resultsChip(ex)}</td>
                      <td className="exam-ov-table__sub">{fmtDateTime(ex.scheduledStart)}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="exam-ov-btn" onClick={() => setSelectedExamId(ex._id)}>
                            <Icon name="eye" size={14} /> Details
                          </button>
                          <Link className="exam-ov-btn" to={`${base}/exam-questions/${ex._id}`}>
                            <Icon name="fileText" size={14} /> Questions
                          </Link>
                          <Link className="exam-ov-btn" to={`${base}/exam-results/${ex._id}`}>
                            <Icon name="poll" size={14} /> Results
                          </Link>
                          {ex.status === 'active' && (
                            <Link className="exam-ov-btn" to={`${base}/exam-live/${ex._id}`}>
                              <Icon name="monitor" size={14} /> Live
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="exam-ov-pagination">
            <span className="exam-ov-table__sub">
              Page {exams.page || page} of {pagesTotal} · {exams.total || 0} exam(s)
            </span>
            <div className="exam-ov-pagination__group">
              <button type="button" className="exam-ov-btn" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
                Previous
              </button>
              <button type="button" className="exam-ov-btn" disabled={page >= pagesTotal} onClick={() => setPage(p => p + 1)}>
                Next
              </button>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'results' && (
        <section className="exam-ov-panel">
          <header className="exam-ov-panel__header">
            <div>
              <h2 className="exam-ov-panel__title">Results &amp; Publication</h2>
              <p className="exam-ov-panel__subtitle">Review every exam's publication state and open the full student results table.</p>
            </div>
          </header>
          {filterControls}
          {results.length === 0 ? (
            <div className="exam-ov-empty">No exams match these filters.</div>
          ) : (
            <div className="exam-ov-table-wrap">
              <table className="exam-ov-table">
                <thead>
                  <tr>
                    <th>Exam</th>
                    <th>Publication</th>
                    <th>Release date</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((item, idx) => {
                    const ex = item.exam || {};
                    const canRelease = isDirector || (!!ex.createdBy && String(ex.createdBy) === String(session?.admin_id));
                    const hasReleaseDate = !!ex.resultsReleasedAt;
                    return (
                      <tr key={ex._id || idx}>
                        <td>
                          <div className="exam-ov-table__title">{ex.title || 'Untitled exam'}</div>
                          <div className="exam-ov-table__sub">
                            Grade {ex.gradeLevel}{ex.academicYear ? ` · ${ex.academicYear}` : ''}
                            {ex.status ? ` · ${ex.status}` : ''}
                          </div>
                        </td>
                        <td>{publicationChip(item.publicationStatus)}</td>
                        <td className="exam-ov-table__sub">{fmtDateTime(item.resultsReleasedAt || ex.resultsReleasedAt)}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <Link className="exam-ov-btn" to={`${base}/exam-results/${ex._id}`}>
                              <Icon name="poll" size={14} /> View Results
                            </Link>
                            {canRelease && item.publicationStatus !== 'released' && (
                              <button
                                type="button"
                                className="exam-ov-btn"
                                disabled={releasingId === ex._id}
                                onClick={() => releaseExamResults(ex, new Date().toISOString())}
                              >
                                <Icon name="check" size={14} /> Release Now
                              </button>
                            )}
                            {canRelease && hasReleaseDate && (
                              <button
                                type="button"
                                className="exam-ov-btn"
                                disabled={releasingId === ex._id}
                                onClick={() => releaseExamResults(ex, null)}
                              >
                                <Icon name="x" size={14} /> Hide Results
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === 'calendar' && (
        <section className="exam-ov-panel">
          <header className="exam-ov-panel__header">
            <div>
              <h2 className="exam-ov-panel__title">Exam Calendar</h2>
              <p className="exam-ov-panel__subtitle">Scheduled and recent papers, with timetable conflicts highlighted.</p>
            </div>
            {(calendar.conflicts || []).length > 0 && (
              <span className="exam-ov-chip exam-ov-chip--red">
                {(calendar.conflicts || []).length} conflict(s)
              </span>
            )}
          </header>
          {filterControls}
          {(calendar.events || []).length === 0 ? (
            <div className="exam-ov-empty">No exams scheduled in this window.</div>
          ) : (
            <div className="exam-ov-calendar">
              {[...(calendar.events || [])]
                .sort((a, b) => {
                  const ta = new Date(a.exam?.scheduledStart || a.exam?.createdAt || 0).getTime();
                  const tb = new Date(b.exam?.scheduledStart || b.exam?.createdAt || 0).getTime();
                  return ta - tb;
                })
                .map((ev, idx) => {
                  const ex = ev.exam || {};
                  return (
                    <div key={ex._id || idx} className={`exam-ov-calendar__event${ev.conflict ? ' is-conflict' : ''}`}>
                      <div className="exam-ov-card__item-text">
                        <span className="exam-ov-card__item-title">{ex.title || 'Untitled exam'}</span>
                        <span className="exam-ov-card__item-sub">
                          {ev.subject?.name || 'No subject'} · Grade {ex.gradeLevel}
                          {' · '}
                          {ex.scheduledStart ? fmtDateTime(ex.scheduledStart) : 'No start time'}
                          {ex.scheduledEnd ? ` → ${fmtDateTime(ex.scheduledEnd)}` : ''}
                        </span>
                        {ev.conflict && (
                          <span className="exam-ov-card__item-sub" style={{ color: '#f87171' }}>
                            Overlaps with another paper for this grade.
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {statusChip(ex)}
                        <button type="button" className="exam-ov-btn" onClick={() => setSelectedExamId(ex._id)}>
                          <Icon name="eye" size={14} /> Details
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'insights' && (
        <section className="exam-ov-panel">
          <header className="exam-ov-panel__header">
            <div>
              <h2 className="exam-ov-panel__title">Assessment Insights</h2>
              <p className="exam-ov-panel__subtitle">Question coverage, participation, averages and pass rates across papers.</p>
            </div>
          </header>
          {filterControls}
          {(insights.examSummaries || []).length === 0 ? (
            <div className="exam-ov-empty">No assessment data available yet.</div>
          ) : (
            <>
              <div className="exam-ov-table-wrap">
                <table className="exam-ov-table">
                  <thead>
                    <tr>
                      <th>Exam</th>
                      <th>Grade</th>
                      <th>Questions</th>
                      <th>Submitted</th>
                      <th>Average</th>
                      <th>Pass mark</th>
                      <th>Pass rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(insights.examSummaries || []).map((row, idx) => (
                      <tr key={row.examId || idx}>
                        <td><div className="exam-ov-table__title">{row.title || 'Untitled exam'}</div></td>
                        <td>{row.gradeLevel ?? '—'}</td>
                        <td>{row.questionCount ?? 0}</td>
                        <td>{row.submittedCount ?? 0}</td>
                        <td>{percentText(row.averageScore)}</td>
                        <td>{row.passMark == null ? '—' : row.passMark}</td>
                        <td>
                          <span className={`exam-ov-chip ${
                            row.passRate == null ? 'exam-ov-chip--gray'
                              : row.passRate >= 80 ? 'exam-ov-chip--green'
                                : row.passRate >= 50 ? 'exam-ov-chip--amber' : 'exam-ov-chip--red'
                          }`}>
                            {percentText(row.passRate)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="exam-ov-grid-2" style={{ padding: '20px 26px' }}>
                <article className="exam-ov-card">
                  <h3 className="exam-ov-card__title">Lowest pass rate</h3>
                  <div className="exam-ov-card__list">
                    {(insights.lowestPassRate || []).slice(0, 5).map((row, idx) => (
                      <div className="exam-ov-card__item" key={row.examId || idx}>
                        <div className="exam-ov-card__item-text">
                          <span className="exam-ov-card__item-title">{row.title}</span>
                          <span className="exam-ov-card__item-sub">Grade {row.gradeLevel} · {row.submittedCount} submitted</span>
                        </div>
                        <span className="exam-ov-chip exam-ov-chip--red">{percentText(row.passRate)}</span>
                      </div>
                    ))}
                    {(insights.lowestPassRate || []).length === 0 && <div className="exam-ov-empty">No graded submissions yet.</div>}
                  </div>
                </article>
                <article className="exam-ov-card">
                  <h3 className="exam-ov-card__title">Highest pass rate</h3>
                  <div className="exam-ov-card__list">
                    {(insights.highestPassRate || []).slice(0, 5).map((row, idx) => (
                      <div className="exam-ov-card__item" key={row.examId || idx}>
                        <div className="exam-ov-card__item-text">
                          <span className="exam-ov-card__item-title">{row.title}</span>
                          <span className="exam-ov-card__item-sub">Grade {row.gradeLevel} · {row.submittedCount} submitted</span>
                        </div>
                        <span className="exam-ov-chip exam-ov-chip--green">{percentText(row.passRate)}</span>
                      </div>
                    ))}
                    {(insights.highestPassRate || []).length === 0 && <div className="exam-ov-empty">No graded submissions yet.</div>}
                  </div>
                </article>
              </div>
            </>
          )}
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
          <section className="exam-ov-panel no-print">
            <header className="exam-ov-panel__header">
              <div>
                <h2 className="exam-ov-panel__title">Print Class Results</h2>
                <p className="exam-ov-panel__subtitle">
                  Choose an exam from {academicYearCur} and one or more sections. Each selected section prints as its own sheet, never mixed together.
                </p>
              </div>
              {printSectionReports.length > 0 && (
                <button type="button" className="exam-ov-btn" onClick={doPrint}>
                  <Icon name="printer" size={14} /> Print Class Sheet
                </button>
              )}
            </header>
            <div style={{ padding: '20px 26px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
              <div className="exam-ov-filter" style={{ minWidth: 320 }}>
                <span className="exam-ov-filter__label">Exam (current academic year)</span>
                <select
                  className="exam-ov-filter__select"
                  aria-label="Exam to print"
                  value={printExam}
                  disabled={printExamsLoading}
                  onChange={e => {
                    setPrintExam(e.target.value);
                    setPrintSelectedSections([]);
                    setPrintError('');
                  }}
                >
                  <option value="">
                    {printExamsLoading
                      ? 'Loading exams…'
                      : printExams.length === 0
                        ? 'No exams in current academic year'
                        : 'Select Exam'}
                  </option>
                  {printExams.map(ex => (
                    <option key={ex._id} value={ex._id}>{printExamLabel(ex)}</option>
                  ))}
                </select>
              </div>
              <div className="exam-ov-filter" style={{ minWidth: 260 }}>
                <span className="exam-ov-filter__label">Sections to print</span>
                {!printExam ? (
                  <span className="exam-ov-filter__hint" style={{ display: 'block', paddingTop: 6 }}>Select Exam first</span>
                ) : printLoading ? (
                  <span className="exam-ov-filter__hint" style={{ display: 'block', paddingTop: 6 }}>Loading sections…</span>
                ) : printSections.length === 0 ? (
                  <span className="exam-ov-filter__hint" style={{ display: 'block', paddingTop: 6 }}>No sections with submissions</span>
                ) : (
                  <div role="group" aria-label="Sections to print" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', paddingTop: 4 }}>
                    {printSections.map(section => (
                      <label
                        key={section}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 10px',
                          borderRadius: 8,
                          border: printSelectedSections.includes(section) ? '1px solid #3b82f6' : '1px solid rgba(148,163,184,0.35)',
                          background: printSelectedSections.includes(section) ? 'rgba(59,130,246,0.12)' : 'transparent',
                          cursor: 'pointer',
                          fontSize: 13,
                          fontWeight: 600
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={printSelectedSections.includes(section)}
                          onChange={() => togglePrintSection(section)}
                        />
                        Section {section}
                      </label>
                    ))}
                    {printSections.length > 1 && (
                      <button
                        type="button"
                        className="exam-ov-btn"
                        onClick={() => setPrintSelectedSections(allPrintSectionsSelected ? [] : [...printSections])}
                      >
                        {allPrintSectionsSelected ? 'Clear all' : 'Select all'}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {printExam && (
                <div className="exam-ov-filter">
                  <span className="exam-ov-filter__label">Grade</span>
                  <span className="exam-ov-chip exam-ov-chip--blue">Grade {printGrade ?? '—'}</span>
                </div>
              )}
            </div>
          </section>

          {printError && (
            <section className="exam-ov-panel no-print">
              <div className="exam-ov-empty" style={{ color: '#f87171' }}>{printError}</div>
            </section>
          )}

          {printLoading && (
            <section className="exam-ov-panel no-print"><div className="spinner" /></section>
          )}

          {!printLoading && !printError && printExam && printExamResults.length === 0 && (
            <section className="exam-ov-panel no-print">
              <div className="exam-ov-empty">No submitted results for this exam yet.</div>
            </section>
          )}

          {!printLoading && !printError && printExam && printExamResults.length > 0 && printSections.length === 0 && (
            <section className="exam-ov-panel no-print">
              <div className="exam-ov-empty">Submissions for this exam do not match its grade level.</div>
            </section>
          )}

          {printSectionReports.length > 0 && (
            <div className="exam-ov-panel print-area" style={{ background: '#fff', color: '#111', border: 'none', boxShadow: 'none' }}>
              {printSectionReports.map(({ section, rows, stats }, blockIndex) => (
                <section
                  key={section}
                  className="print-section-block"
                  data-testid={`print-section-${section}`}
                >
                  <div style={{ padding: '40px 40px 24px', textAlign: 'center' }}>
                    <h2 style={{ color: '#111', fontSize: 28, fontWeight: 800, margin: 0 }}>{session?.school_name || 'EduOS'}</h2>
                    <p style={{ color: '#222', fontSize: 18, fontWeight: 600, marginTop: 10, marginBottom: 0 }}>
                      {printSubjectName ? `${printSubjectName} — ` : ''}{printSelectedExam?.title || 'Exam'}
                    </p>
                    <p style={{ color: '#444', fontSize: 15, marginTop: 6 }}>
                      Grade {printGrade}{section ? ` · Section ${section}` : ''}
                      {' · '}Pass mark {stats.passMarkRaw != null && stats.maxMarks != null
                        ? `${fmtMark(stats.passMarkRaw)} / ${fmtMark(stats.maxMarks)}`
                        : '—'}
                      {stats.passMark != null ? ` (${fmtMark(stats.passMark)}%)` : ''}
                    </p>
                    <p style={{ color: '#666', fontSize: 13, marginTop: 4 }}>
                      {currentAcademicYear ? `Academic Year ${currentAcademicYear} · ` : ''}Generated on {new Date().toLocaleDateString()}
                      {printSectionReports.length > 1 ? ` · Sheet ${blockIndex + 1} of ${printSectionReports.length}` : ''}
                    </p>
                  </div>

                  <div className="print-summary">
                    <article className="print-stat" style={{ '--stat-accent': '#2563eb', '--stat-bg': '#eff6ff' }}>
                      <div className="print-stat__label">Students Sat</div>
                      <div className="print-stat__value" data-testid={`print-stat-sat-${section}`}>{stats.total}</div>
                      <div className="print-stat__hint">Submitted scripts</div>
                    </article>
                    <article className="print-stat" style={{ '--stat-accent': '#16a34a', '--stat-bg': '#f0fdf4' }}>
                      <div className="print-stat__label">Passed</div>
                      <div className="print-stat__value" data-testid={`print-stat-passed-${section}`}>{stats.passed ?? '—'}</div>
                      <div className="print-stat__hint">{stats.passMark != null ? `Score ≥ ${stats.passMark}%` : 'Pass mark unavailable'}</div>
                    </article>
                    <article className="print-stat" style={{ '--stat-accent': '#dc2626', '--stat-bg': '#fef2f2' }}>
                      <div className="print-stat__label">Failed</div>
                      <div className="print-stat__value" data-testid={`print-stat-failed-${section}`}>{stats.failed ?? '—'}</div>
                      <div className="print-stat__hint">{stats.passMark != null ? `Score < ${stats.passMark}%` : 'Pass mark unavailable'}</div>
                    </article>
                    <article className="print-stat" style={{ '--stat-accent': stats.passRate != null && stats.passRate >= 50 ? '#16a34a' : '#d97706', '--stat-bg': stats.passRate != null && stats.passRate >= 50 ? '#f0fdf4' : '#fffbeb' }}>
                      <div className="print-stat__label">Pass Rate</div>
                      <div className="print-stat__value" data-testid={`print-stat-pass-rate-${section}`}>{fmtRate(stats.passRate)}</div>
                      <div className="print-stat__hint">{stats.scored ? `${stats.passed ?? 0} of ${stats.scored} passed` : 'No scored scripts'}</div>
                    </article>
                    <article className="print-stat" style={{ '--stat-accent': '#dc2626', '--stat-bg': '#fef2f2' }}>
                      <div className="print-stat__label">Fail Rate</div>
                      <div className="print-stat__value" data-testid={`print-stat-fail-rate-${section}`}>{fmtRate(stats.failRate)}</div>
                      <div className="print-stat__hint">{stats.scored ? `${stats.failed ?? 0} of ${stats.scored} failed` : 'No scored scripts'}</div>
                    </article>
                    <article className="print-stat" style={{ '--stat-accent': '#7c3aed', '--stat-bg': '#f5f3ff' }}>
                      <div className="print-stat__label">Average Score</div>
                      <div className="print-stat__value" data-testid={`print-stat-average-${section}`}>{fmtRate(stats.average)}</div>
                      <div className="print-stat__hint">
                        Highest {fmtRate(stats.highest)} · Lowest {fmtRate(stats.lowest)}
                      </div>
                    </article>
                    <article className="print-stat" style={{ '--stat-accent': '#d97706', '--stat-bg': '#fffbeb' }}>
                      <div className="print-stat__label">Pass Mark</div>
                      <div className="print-stat__value" data-testid={`print-stat-pass-mark-${section}`}>
                        {stats.passMarkRaw != null && stats.maxMarks != null
                          ? `${fmtMark(stats.passMarkRaw)} / ${fmtMark(stats.maxMarks)}`
                          : '—'}
                      </div>
                      <div className="print-stat__hint">
                        {stats.passMark != null ? `${fmtMark(stats.passMark)}% threshold` : 'Unavailable'} · out of {stats.maxMarks != null ? fmtMark(stats.maxMarks) : '—'}
                      </div>
                    </article>
                  </div>

                  <div style={{ padding: '0 40px 40px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ background: '#1e293b' }}>
                          <th style={{ textAlign: 'left', padding: '11px 14px', border: '1px solid #1e293b', color: '#fff', fontSize: 13 }}>#</th>
                          <th style={{ textAlign: 'left', padding: '11px 14px', border: '1px solid #1e293b', color: '#fff', fontSize: 13 }}>Student Name</th>
                          <th style={{ textAlign: 'left', padding: '11px 14px', border: '1px solid #1e293b', color: '#fff', fontSize: 13 }}>Student ID</th>
                          <th style={{ textAlign: 'center', padding: '11px 14px', border: '1px solid #1e293b', color: '#fff', fontSize: 13 }}>Score (%)</th>
                          <th style={{ textAlign: 'center', padding: '11px 14px', border: '1px solid #1e293b', color: '#fff', fontSize: 13 }}>Correct Answers</th>
                          <th style={{ textAlign: 'center', padding: '11px 14px', border: '1px solid #1e293b', color: '#fff', fontSize: 13 }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => {
                          const scoreNum = r.score != null && Number.isFinite(Number(r.score)) ? Number(r.score) : null;
                          const pct = scoreNum != null ? Math.round(scoreNum) : null;
                          const isPass = scoreNum != null && stats.passMark != null ? scoreNum >= stats.passMark : null;
                          const rowBg = isPass === true ? '#f0fdf4' : isPass === false ? '#fef2f2' : '#fff';
                          return (
                            <tr key={r.sessionId || r.studentId || i} style={{ background: rowBg }}>
                              <td style={{ padding: '10px 14px', border: '1px solid #dee2e6', color: '#111', background: rowBg }}>{i + 1}</td>
                              <td style={{ padding: '10px 14px', border: '1px solid #dee2e6', color: '#111', fontWeight: 600, background: rowBg }}>{r.studentName || '—'}</td>
                              <td style={{ padding: '10px 14px', border: '1px solid #dee2e6', color: '#111', background: rowBg }}>{r.studentId || '—'}</td>
                              <td style={{ padding: '10px 14px', border: '1px solid #dee2e6', textAlign: 'center', background: rowBg }}>
                                <span
                                  className="print-score-badge"
                                  style={{
                                    background: isPass === true ? '#dcfce7' : isPass === false ? '#fee2e2' : '#f1f5f9',
                                    color: isPass === true ? '#166534' : isPass === false ? '#991b1b' : '#334155'
                                  }}
                                >
                                  {pct != null ? `${pct}%` : '—'}
                                </span>
                              </td>
                              <td
                                data-testid={`print-correct-${r.studentId || i}`}
                                style={{ padding: '10px 14px', border: '1px solid #dee2e6', color: '#111', textAlign: 'center', fontWeight: 700, background: rowBg }}
                              >
                                {r.correctCount != null && r.questionCount != null
                                  ? `${r.correctCount} / ${r.questionCount}`
                                  : '—'}
                              </td>
                              <td style={{ padding: '10px 14px', border: '1px solid #dee2e6', color: '#111', textAlign: 'center', background: rowBg }}>
                                {r.status === 'submitted' ? 'Submitted' : (r.status || 'Submitted')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}

          {!printLoading && !printError && printExam && printSelectedSections.length > 0 && printSectionReports.length === 0 && printExamResults.length > 0 && (
            <section className="exam-ov-panel no-print"><div className="exam-ov-empty">No results found for the selected section(s).</div></section>
          )}

          <style>{`
            .print-area { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .print-section-block { background: #fff; color: #111; }
            .print-section-block + .print-section-block { border-top: 1px dashed #cbd5e1; }
            .print-summary {
              display: grid;
              grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
              gap: 12px;
              margin: 0 40px 24px;
            }
            .print-stat {
              border: 1px solid #dbe3ee;
              border-top: 4px solid var(--stat-accent, #64748b);
              border-radius: 10px;
              padding: 12px 14px;
              background: var(--stat-bg, #f8fafc);
              break-inside: avoid;
            }
            .print-stat__label {
              font-size: 11px;
              text-transform: uppercase;
              letter-spacing: .05em;
              color: #475569;
              font-weight: 700;
            }
            .print-stat__value {
              font-size: 22px;
              font-weight: 800;
              margin-top: 4px;
              color: var(--stat-accent, #111);
              line-height: 1.1;
            }
            .print-stat__hint {
              font-size: 11px;
              color: #64748b;
              margin-top: 3px;
            }
            .print-score-badge {
              display: inline-block;
              min-width: 52px;
              padding: 3px 10px;
              border-radius: 999px;
              font-size: 13px;
              font-weight: 800;
            }
            @media print {
              html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
              /* Drop the app shell from the print flow so the sheet paginates
                 normally across pages; keeping only the branch that contains
                 the print area also removes blank leading pages. */
              body *:not(:has(.print-area)):not(.print-area):not(.print-area *) {
                display: none !important;
              }
              .shell, .shell-main, .shell-content, .exam-ov-page {
                display: block !important;
                grid-template-columns: none !important;
                margin: 0 !important;
                padding: 0 !important;
                gap: 0 !important;
                width: 100% !important;
                max-width: none !important;
                min-height: 0 !important;
                height: auto !important;
                overflow: visible !important;
                background: #fff !important;
              }
              .print-area {
                position: static !important;
                width: 100% !important;
                display: block !important;
                margin: 0 !important;
                border: none !important;
                box-shadow: none !important;
                background: #fff !important;
                color: #111 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .print-area * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .no-print { display: none !important; }
              .print-section-block + .print-section-block {
                border-top: none !important;
                break-before: page;
                page-break-before: always;
              }
              .print-area thead { display: table-header-group; }
              .print-area tr, .print-stat { break-inside: avoid; page-break-inside: avoid; }
              @page { margin: 12mm; }
            }
          `}</style>
        </div>
      )}

      {selectedExamId && <ExamDetailDrawer examId={selectedExamId} onClose={() => setSelectedExamId(null)} />}
    </div>
  );
}
