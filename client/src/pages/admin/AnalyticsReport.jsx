import { useState, useEffect, useCallback } from 'react';
import api from '../../api';
import '../pages.css';
import '../../components/charts.css';
import {
  Donut, GroupedBars, HorizontalBars, DivergingBars, Scatter, StackedBar, Sparkline
} from '../../components/charts';

const FAIL_PER_PAGE = 20;
const GRADES = [7, 8, 9, 10, 11, 12];
const SECTIONS = ['A', 'B', 'C', 'D'];

const C = {
  pass: 'var(--accent)',
  fail: 'var(--danger)',
  male: '#3b82f6',
  female: '#ec4899',
  subject: 'var(--primary)',
  amber: 'var(--amber)'
};

// Category metadata drives both the section order and the per-finding badge, so
// the rule engine on the server and the layout here stay in step.
const CATEGORIES = {
  summary: { label: 'Overall', icon: 'trend' },
  'at-risk-grades': { label: 'At-Risk Grades', icon: 'shield' },
  'subject-weakness': { label: 'Subject Weakness', icon: 'book' },
  'attendance-impact': { label: 'Attendance Impact', icon: 'calendar' },
  'improvement-trends': { label: 'Improvement Trends', icon: 'trend' },
  'gender-gap': { label: 'Gender Gap', icon: 'users' },
  'teacher-effectiveness': { label: 'Teacher Effectiveness', icon: 'users' }
};

function fmtDate(d) { return d ? new Date(d).toLocaleDateString() : '—'; }
function n1(v) { return v == null ? '—' : Number(Number(v).toFixed(1)); }

// "top 10" (or whatever the caller wants) of a sorted list.
function head(list, count) { return (list || []).slice(0, count); }

function Avatar({ src, name }) {
  const initials = String(name || '').split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();
  return src
    ? <img className="viz-avatar" src={src} alt="" />
    : <span className="viz-avatar">{initials}</span>;
}

function Person({ rank, row, right }) {
  return (
    <div className="viz-person">
      {rank != null && <span className="viz-rank">{rank}</span>}
      <Avatar src={row.profileImage} name={row.fullName} />
      <div className="viz-person-main">
        <div className="viz-person-name" title={row.fullName}>{row.fullName}</div>
        <div className="viz-person-meta">
          {row.studentId} · Grade {row.grade}{row.section ? `-${row.section}` : ''}
          {row.strongestSubject ? ` · best ${row.strongestSubject}` : ''}
        </div>
      </div>
      {right || <span className="viz-person-score">{n1(row.average)}</span>}
    </div>
  );
}

// A titled block. The note under the heading states what the chart answers, so
// a reader never has to guess why a visualization is on the page.
function Section({ id, title, note, children, right }) {
  return (
    <section className="viz-section" id={id}>
      <div className="viz-section-head">
        <span className="viz-section-title">{title}</span>
        {note && <span className="viz-section-note">{note}</span>}
        {right && <span style={{ marginLeft: 'auto' }}>{right}</span>}
      </div>
      {children}
    </section>
  );
}

function InsightList({ findings }) {
  if (!findings || !findings.length) return <div className="empty">Nothing to flag in this category.</div>;
  return (
    <div>
      {findings.map((f, i) => (
        <article className={`viz-insight sev-${f.severity || 'info'}`} key={`${f.category}-${i}`}>
          <div className="viz-insight-title">
            <span>{f.title}</span>
            {f.metric != null && (
              <span className={`tag ${f.severity === 'critical' ? 'tag-red' : f.severity === 'warning' ? 'tag-amber' : 'tag-blue'}`}>
                {f.metric}
              </span>
            )}
          </div>
          <div className="viz-insight-detail">{f.detail}</div>
          {f.recommendation && (
            <div className="viz-insight-rec"><strong>Recommended action: </strong>{f.recommendation}</div>
          )}
        </article>
      ))}
    </div>
  );
}

export default function AnalyticsReport() {
  const [me, setMe] = useState(null);
  const [school, setSchool] = useState(null);
  const [insights, setInsights] = useState(null);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [insightsErr, setInsightsErr] = useState('');
  const [schoolErr, setSchoolErr] = useState('');
  const [schoolLoading, setSchoolLoading] = useState(true);
  const [year, setYear] = useState(String(new Date().getFullYear()));

  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [classData, setClassData] = useState(null);
  const [classLoading, setClassLoading] = useState(false);
  const [classMsg, setClassMsg] = useState('');

  const [failGrade, setFailGrade] = useState('');
  const [failData, setFailData] = useState(null);
  const [failPage, setFailPage] = useState(1);
  const [failLoading, setFailLoading] = useState(true);
  const [failMsg, setFailMsg] = useState('');

  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportErr, setReportErr] = useState('');

  const isDirector = me && (me.role === 'admin' || me.role === 'director');

  // A cancelled request must not write into state after the year has changed,
  // so each load carries a flag and the response is dropped when it is stale.
  const loadAnalytics = useCallback((forYear) => {
    let live = true;
    setSchoolLoading(true);
    setInsightsLoading(true);
    setSchoolErr('');
    setInsightsErr('');
    api.get('/analytics/school', { params: { year: forYear } })
      .then(res => { if (live) setSchool(res.data); })
      .catch(e => { if (live) setSchoolErr(e.response?.data?.error || 'Failed to load school analytics.'); })
      .finally(() => { if (live) setSchoolLoading(false); });
    api.get('/analytics/insights', { params: { year: forYear } })
      .then(res => { if (live) setInsights(res.data); })
      .catch(e => { if (live) setInsightsErr(e.response?.data?.error || 'Failed to load insights.'); })
      .finally(() => { if (live) setInsightsLoading(false); });
    return () => { live = false; };
  }, []);

  // Two effects rather than one combined: the session lookup does not depend on
  // the selected year, so changing the year must not re-run it.
  useEffect(() => {
    api.get('/auth/me').then(res => setMe(res.data.session || null)).catch(() => {});
  }, []);

  useEffect(() => loadAnalytics(year), [loadAnalytics, year]);

  useEffect(() => {
    let live = true;
    setFailLoading(true);
    api.get('/analytics/failed-students', { params: { grade: failGrade || undefined, year, page: failPage, perPage: FAIL_PER_PAGE } })
      .then(res => { if (live) setFailData(res.data); })
      .catch(e => { if (live) setFailMsg(e.response?.data?.error || 'Failed to load failing students.'); })
      .finally(() => { if (live) setFailLoading(false); });
    return () => { live = false; };
  }, [failGrade, failPage, year]);

  const openFailureReport = (g) => {
    const target = g && g.grade != null ? `Grade ${g.grade}` : 'All Grades';
    setReport({ grade: g && g.grade != null ? g.grade : null, title: target, page: 1, data: null });
    setReportErr('');
    setReportLoading(true);
    api.get('/analytics/failed-students', { params: { grade: g && g.grade != null ? g.grade : undefined, year, page: 1, perPage: FAIL_PER_PAGE } })
      .then(res => setReport(cur => (cur ? { ...cur, data: res.data } : cur)))
      .catch(e => setReportErr(e.response?.data?.error || 'Failed to load failing students.'))
      .finally(() => setReportLoading(false));
  };

  const loadReportPage = (page) => {
    if (!report) return;
    setReportLoading(true);
    api.get('/analytics/failed-students', { params: { grade: report.grade, year, page, perPage: FAIL_PER_PAGE } })
      .then(res => setReport(cur => (cur ? { ...cur, page, data: res.data } : cur)))
      .catch(e => setReportErr(e.response?.data?.error || 'Failed to load failing students.'))
      .finally(() => setReportLoading(false));
  };

  const loadClass = () => {
    if (!grade) { setClassMsg('Select a grade first.'); return; }
    setClassLoading(true);
    setClassMsg('');
    api.get('/analytics/class', { params: { grade, section, year } })
      .then(res => setClassData(res.data))
      .catch(e => setClassMsg(e.response?.data?.error || 'Failed to load class analytics.'))
      .finally(() => setClassLoading(false));
  };

  const failTotal = Math.max(1, Math.ceil((failData?.total || 0) / FAIL_PER_PAGE));

  // ---------- derived chart data ----------
  const grades = school?.grades || [];
  const subjects = school?.subjects || [];
  const perf = school?.performance || {};
  const gender = school?.gender || {};
  const attendance = school?.attendance || {};
  const trends = school?.trends || {};
  const teachers = school?.teachers || [];

  const gradePassChart = {
    categories: grades.map(g => ({
      key: `g${g.grade}`,
      label: `G${g.grade}`,
      sublabel: g.passRate != null ? `${n1(g.passRate)}%` : '',
      values: [g.passRate, g.failRate],
      grade: g.grade
    })),
    series: [
      { key: 'pass', label: 'Passed', color: C.pass },
      { key: 'fail', label: 'Failed', color: C.fail }
    ]
  };

  const gradeGenderChart = {
    categories: grades.map(g => ({
      key: `g${g.grade}`,
      label: `G${g.grade}`,
      sublabel: `${g.male}M / ${g.female}F`,
      values: [g.malePassRate, g.femalePassRate],
      grade: g.grade
    })),
    series: [
      { key: 'm', label: 'Male', color: C.male },
      { key: 'f', label: 'Female', color: C.female }
    ]
  };

  // Attendance bands are already the aggregate behind the correlation, so the
  // scatter shows one bubble per band rather than one per student.
  const attendanceBands = attendance.bands || [];
  const attendancePoints = attendanceBands
    .filter(b => b.studentCount > 0 && b.average != null)
    .map(b => ({
      key: b.key,
      x: parseFloat(b.key.split('-')[0]) + (b.key.split('-')[1] - b.key.split('-')[0]) / 2,
      y: b.average,
      count: b.studentCount,
      label: `${b.label} attendance`
    }));

  const hasInsights = (insights?.total || 0) > 0;

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Analytics Reports</h2>
        <div className="filters" style={{ margin: 0 }}>
          <select value={year} onChange={e => setYear(e.target.value)} title="Academic year">
            {[String(new Date().getFullYear()), String(new Date().getFullYear() - 1)].map(y => (
              <option key={y} value={y}>Year {y}</option>
            ))}
          </select>
        </div>
      </div>

      {/* ============ 1. PASS RATE ============ */}
      <div className="glass panel mb-4">
        <Section
          title="Pass Rate"
          note={`${school?.totals?.evaluatedStudents ?? 0} of ${school?.totals?.activeStudents ?? 0} students have recorded results`}
        >
          {schoolLoading ? <div className="spinner" /> : schoolErr ? (
            <div className="empty">{schoolErr}</div>
          ) : (
            <>
              <div className="stat-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: C.pass }}>{n1(perf.passRate)}{perf.passRate != null && '%'}</div>
                  <div className="stat-label">School Pass Rate</div>
                </div>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--secondary)' }}>{n1(perf.schoolAverage)}</div>
                  <div className="stat-label">School Average</div>
                </div>
                <div className="stat-card glass clickable-stat" onClick={() => perf.failed?.count > 0 && openFailureReport({ grade: null })}>
                  <div className="stat-value" style={{ color: C.fail }}>{perf.passed?.count ?? '—'}</div>
                  <div className="stat-label">Passed</div>
                </div>
                <div className="stat-card glass clickable-stat" onClick={() => perf.failed?.count > 0 && openFailureReport({ grade: null })}>
                  <div className="stat-value" style={{ color: C.fail }}>{perf.failed?.count ?? '—'}</div>
                  <div className="stat-label">Failed (click for report)</div>
                </div>
              </div>

              <div className="viz-split">
                <div className="viz-panel">
                  <div className="viz-panel-title">Passed vs Failed — whole school</div>
                  <Donut
                    slices={[
                      { key: 'pass', label: 'Passed', value: perf.passed?.count || 0, color: C.pass },
                      { key: 'fail', label: 'Failed', value: perf.failed?.count || 0, color: C.fail }
                    ]}
                    centerValue={`${n1(perf.passRate)}%`}
                    centerLabel="pass rate"
                    caption="Passed versus failed students"
                  />
                </div>
                <div className="viz-panel">
                  <div className="viz-panel-title">Pass rate by grade</div>
                  <GroupedBars {...gradePassChart} onSelect={c => c.grade != null && openFailureReport({ grade: c.grade })} />
                </div>
              </div>
            </>
          )}
        </Section>
      </div>

      {/* ============ 2. GENDER ============ */}
      <div className="glass panel mb-4">
        <Section
          title="Male & Female Breakdown"
          note="Pass rate by gender, whole school and per grade"
        >
          {schoolLoading ? <div className="spinner" /> : (
            <>
              <div className="viz-split">
                <div className="viz-panel">
                  <div className="viz-panel-title">Enrolment — whole school</div>
                  <Donut
                    slices={[
                      { key: 'm', label: 'Male', value: gender.male?.total || 0, color: C.male },
                      { key: 'f', label: 'Female', value: gender.female?.total || 0, color: C.female }
                    ]}
                    centerValue={school?.totals?.activeStudents ?? '—'}
                    centerLabel="students"
                    caption="Male and female enrolment"
                  />
                </div>
                <div className="viz-panel">
                  <div className="viz-panel-title">Pass rate by gender</div>
                  <HorizontalBars
                    rows={[
                      { key: 'm', label: 'Male', value: gender.male?.passRate ?? null, color: C.male, sublabel: `${gender.male?.passed ?? 0} passed, ${gender.male?.failed ?? 0} failed of ${gender.male?.evaluated ?? 0} evaluated` },
                      { key: 'f', label: 'Female', value: gender.female?.passRate ?? null, color: C.female, sublabel: `${gender.female?.passed ?? 0} passed, ${gender.female?.failed ?? 0} failed of ${gender.female?.evaluated ?? 0} evaluated` }
                    ]}
                    max={100}
                    valueSuffix="%"
                  />
                  {gender.gap != null && Math.abs(gender.gap) >= 5 && (
                    <div className="viz-insight sev-info" style={{ marginTop: 14 }}>
                      <div className="viz-insight-detail">
                        The school-wide gender gap is <strong>{Math.abs(gender.gap)} points</strong> in favour of{' '}
                        {gender.gap > 0 ? 'male' : 'female'} students.
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="viz-panel mt-4">
                <div className="viz-panel-title">Male vs female pass rate by grade</div>
                <GroupedBars {...gradeGenderChart} />
              </div>
            </>
          )}
        </Section>
      </div>

      {/* ============ 3. PER GRADE ============ */}
      <div className="glass panel mb-4">
        <Section
          title="Per Grade"
          note="Passed / failed counts split by gender for every grade"
          right={<span className="text-muted" style={{ fontSize: 12 }}>Click a failed count for the student list</span>}
        >
          {schoolLoading ? <div className="spinner" /> : !grades.length ? (
            <div className="empty">No grades have students with assigned marks yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Grade</th><th>Students</th>
                    <th>Male</th><th>Female</th>
                    <th>Passed</th><th>Failed</th>
                    <th>Pass&nbsp;Rate</th><th>Avg</th>
                  </tr>
                </thead>
                <tbody>
                  {grades.map(g => (
                    <tr key={g.grade}>
                      <td style={{ fontWeight: 600 }}>
                        Grade {g.grade} <span className="text-muted" style={{ fontSize: 11 }}>pass ≥ {g.passMark}</span>
                      </td>
                      <td>{g.totalStudents}</td>
                      <td>
                        <span style={{ color: C.male }}>{g.male}</span>
                        <div style={{ width: 46, marginTop: 3 }}>
                          <StackedBar slices={[{ key: 'm', label: 'Male', value: g.male, color: C.male }]} height={5} />
                        </div>
                      </td>
                      <td>
                        <span style={{ color: C.female }}>{g.female}</span>
                        <div style={{ width: 46, marginTop: 3 }}>
                          <StackedBar slices={[{ key: 'f', label: 'Female', value: g.female, color: C.female }]} height={5} />
                        </div>
                      </td>
                      <td>
                        <span style={{ color: C.pass, fontWeight: 600 }}>{g.passedStudents}</span>
                        <div className="text-muted" style={{ fontSize: 11 }}>
                          {g.passedMale}M / {g.passedFemale}F
                        </div>
                      </td>
                      <td>
                        <span
                          className="clickable-stat"
                          style={{ color: g.failedStudents ? C.fail : 'var(--text-muted)', fontWeight: 600 }}
                          onClick={() => g.failedStudents > 0 && openFailureReport({ grade: g.grade })}
                          title="View failing students in this grade"
                        >
                          {g.failedStudents}
                        </span>
                        <div className="text-muted" style={{ fontSize: 11 }}>{g.failedMale}M / {g.failedFemale}F</div>
                      </td>
                      <td>
                        {g.passRate != null ? (
                          <>
                            <strong style={{ color: g.passRate >= 70 ? C.pass : C.fail }}>{n1(g.passRate)}%</strong>
                            <div style={{ width: 72, marginTop: 4 }}>
                              <StackedBar
                                slices={[
                                  { key: 'p', label: 'Passed', value: g.passedStudents, color: C.pass },
                                  { key: 'f', label: 'Failed', value: g.failedStudents, color: C.fail }
                                ]}
                                height={6}
                              />
                            </div>
                          </>
                        ) : '—'}
                      </td>
                      <td>
                        {n1(g.average)}
                        {g.trend != null && (
                          <div className="text-muted" style={{ fontSize: 11, color: g.trend >= 0 ? C.pass : C.fail }}>
                            {g.trend >= 0 ? '▲' : '▼'} {Math.abs(g.trend)}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>

      {/* ============ 4. SUBJECTS ============ */}
      <div className="glass panel mb-4">
        <Section
          title="Subject Performance"
          note="Weakest first — every subject carrying marks for this year"
        >
          {schoolLoading ? <div className="spinner" /> : !subjects.length ? (
            <div className="empty">No subject marks recorded for {year}.</div>
          ) : (
            <>
              <div className="viz-panel mb-3">
                <div className="viz-panel-title">Subject averages (0–100)</div>
                <HorizontalBars
                  rows={head(subjects, 12).map(s => ({
                    key: s.subjectId,
                    label: s.name + (s.isEes ? ' (EES)' : ''),
                    value: s.average,
                    color: s.average < 55 ? C.fail : (s.average < 70 ? C.amber : C.subject),
                    sublabel: `${s.gradedCount} results · grades ${s.grades.join(', ')} · pass ${n1(s.passRate)}%${s.trend != null ? ` · ${s.trend >= 0 ? '▲' : '▼'} ${Math.abs(s.trend)}` : ''}`
                  }))}
                  max={100}
                />
              </div>
              <div className="viz-panel">
                <div className="viz-panel-title">Subject pass rate (0–100%)</div>
                <HorizontalBars
                  rows={head(subjects, 12).map(s => ({
                    key: s.subjectId,
                    label: s.name,
                    value: s.passRate,
                    color: s.passRate < 60 ? C.fail : (s.passRate < 85 ? C.amber : C.pass),
                    sublabel: `${s.passedCount} passed · ${s.failedCount} below the pass mark`
                  }))}
                  max={100}
                  valueSuffix="%"
                />
              </div>
            </>
          )}
        </Section>
      </div>

      {/* ============ 5. TOP PERFORMERS ============ */}
      <div className="glass panel mb-4">
        <Section title="Top Performers" note="Highest evaluated averages this year">
          {schoolLoading ? <div className="spinner" /> : !(school?.topPerformers || []).length ? (
            <div className="empty">No students with recorded results yet.</div>
          ) : (
            <div className="viz-split">
              <div className="viz-panel">
                <div className="viz-panel-title">Ranked top 10</div>
                {school.topPerformers.map((s, i) => (
                  <Person
                    key={s.studentId}
                    rank={i + 1}
                    row={s}
                    right={(
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Sparkline points={[s.sem1Average, s.sem2Average]} />
                        <span className="viz-person-score">{n1(s.average)}</span>
                      </div>
                    )}
                  />
                ))}
              </div>
              <div className="viz-panel">
                <div className="viz-panel-title">Biggest risers — semester 1 → 2</div>
                {(trends.risers || []).length
                  ? trends.risers.map(s => (
                    <Person key={s.studentId} row={s} right={(
                      <span className="viz-person-score" style={{ color: C.pass }}>
                        <Sparkline points={[s.sem1Average, s.sem2Average]} />
                        <span style={{ display: 'block' }}>+{n1(s.trend)}</span>
                      </span>
                    )} />
                  ))
                  : <div className="empty">No student has marks in both semesters.</div>}
              </div>
            </div>
          )}
        </Section>
      </div>

      {/* ============ 6. IMPROVEMENT TRENDS ============ */}
      <div className="glass panel mb-4">
        <Section title="Improvement Trends" note="Change in average between semester 1 and 2">
          {schoolLoading ? <div className="spinner" /> : (
            <>
              <div className="stat-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--secondary)' }}>{n1(trends.sem1Average)}</div>
                  <div className="stat-label">Semester 1 Average</div>
                </div>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: C.subject }}>{n1(trends.sem2Average)}</div>
                  <div className="stat-label">Semester 2 Average</div>
                </div>
                <div className="stat-card glass">
                  <div
                    className="stat-value"
                    style={{ color: (trends.sem2Average ?? 0) >= (trends.sem1Average ?? 0) ? C.pass : C.fail }}
                  >
                    {trends.sem1Average != null && trends.sem2Average != null
                      ? `${trends.sem2Average - trends.sem1Average >= 0 ? '+' : ''}${n1(trends.sem2Average - trends.sem1Average)}`
                      : '—'}
                  </div>
                  <div className="stat-label">Change</div>
                </div>
              </div>

              <div className="viz-split">
                <div className="viz-panel">
                  <div className="viz-panel-title">Movement by grade</div>
                  <DivergingBars
                    rows={(trends.gradesMoving || []).map(g => ({
                      key: `g${g.grade}`,
                      label: `Grade ${g.grade}`,
                      value: g.trend
                    }))}
                  />
                </div>
                <div className="viz-panel">
                  <div className="viz-panel-title">Biggest decliners</div>
                  {(trends.decliners || []).length
                    ? trends.decliners.map(s => (
                      <Person key={s.studentId} row={s} right={(
                        <span className="viz-person-score" style={{ color: C.fail }}>
                          <span style={{ display: 'block' }}>{n1(s.trend)}</span>
                          <Sparkline points={[s.sem1Average, s.sem2Average]} />
                        </span>
                      )} />
                    ))
                    : <div className="empty">No student has marks in both semesters.</div>}
                </div>
              </div>
            </>
          )}
        </Section>
      </div>

      {/* ============ 7. ATTENDANCE ============ */}
      <div className="glass panel mb-4">
        <Section
          title="Attendance & Performance"
          note={`Last ${attendance.windowDays || 90} days · correlation r = ${attendance.correlation?.coefficient ?? 'n/a'} (${attendance.correlation?.strength || 'unknown'})`}
        >
          {schoolLoading ? <div className="spinner" /> : !attendance.recordCount ? (
            <div className="empty">No attendance has been recorded in the last {attendance.windowDays || 90} days.</div>
          ) : (
            <div className="viz-split">
              <div className="viz-panel">
                <div className="viz-panel-title">Average score by attendance band</div>
                <Scatter
                  points={attendancePoints}
                  xLabel="attendance %"
                  yLabel="average score"
                  height={230}
                />
                <div className="viz-hbar-sub mt-2">
                  Each bubble is an attendance band; size is the number of students in it.
                </div>
              </div>
              <div className="viz-panel">
                <div className="viz-panel-title">Attendance bands</div>
                <HorizontalBars
                  rows={attendanceBands.map(b => ({
                    key: b.key,
                    label: `${b.label} attendance`,
                    value: b.average,
                    color: b.average == null ? 'var(--track)' : (b.average < 55 ? C.fail : b.average < 70 ? C.amber : C.pass),
                    sublabel: `${b.studentCount} student(s) · pass ${n1(b.passRate)}%`
                  }))}
                  max={100}
                />
              </div>
            </div>
          )}
        </Section>
      </div>

      {/* ============ 8. TEACHER EFFECTIVENESS ============ */}
      <div className="glass panel mb-4">
        <Section
          title="Teacher Effectiveness"
          note="Average of the marks recorded for each teacher's assigned subjects"
        >
          {schoolLoading ? <div className="spinner" /> : !teachers.length ? (
            <div className="empty">No teacher assignments recorded yet.</div>
          ) : (
            <>
              <div className="viz-panel mb-3">
                <div className="viz-panel-title">Average score by teacher</div>
                <HorizontalBars
                  rows={teachers.filter(t => t.average != null).map(t => ({
                    key: t.adminId,
                    label: t.fullName,
                    value: t.average,
                    color: t.average < 55 ? C.fail : t.average < 70 ? C.amber : C.subject,
                    sublabel: `${t.subjectCount} subject(s) · ${t.studentCount} student(s) · homeroom pass ${n1(t.homeroomPassRate)}%`
                  }))}
                  max={100}
                />
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Teacher</th><th>Role</th><th>Subjects</th><th>Students</th><th>Average</th><th>Homeroom Average</th><th>Homeroom Pass %</th></tr>
                  </thead>
                  <tbody>
                    {teachers.map(t => (
                      <tr key={t.adminId}>
                        <td style={{ fontWeight: 600 }}>{t.fullName}</td>
                        <td className="text-muted" style={{ fontSize: 12 }}>{t.role}</td>
                        <td className="text-muted" style={{ fontSize: 12 }}>
                          {t.subjects.length ? t.subjects.map(s => s.name).join(', ') : '—'}
                        </td>
                        <td>{t.studentCount}</td>
                        <td style={{ fontWeight: 600 }}>{n1(t.average)}</td>
                        <td>{n1(t.homeroomAverage)}</td>
                        <td>{n1(t.homeroomPassRate)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Section>
      </div>

      {/* ============ 9. AI INSIGHTS ============ */}
      <div className="glass panel mb-4">
        <Section
          title="AI Insights & Recommendations"
          note={insights?.aiUsed ? 'Written summary from BnexusAI, plus rule-based findings' : 'Rule-based findings — BnexusAI is offline, so no written summary'}
        >
          {insightsLoading ? <div className="spinner" /> : insightsErr ? (
            <div className="empty">{insightsErr}</div>
          ) : !hasInsights ? (
            <div className="empty">
              Not enough recorded data to generate recommendations. Enter marks and attendance first.
            </div>
          ) : (
            <>
              {insights.narrative && (
                <div className="viz-panel mb-3">
                  <div className="viz-panel-title">BnexusAI summary</div>
                  {insights.narrative.summary && <p style={{ marginBottom: 10 }}>{insights.narrative.summary}</p>}
                  <div className="viz-split">
                    {insights.narrative.strengths && (
                      <div>
                        <div className="viz-panel-title" style={{ color: 'var(--accent)' }}>Strengths</div>
                        <div className="viz-insight-detail" style={{ whiteSpace: 'pre-line' }}>{insights.narrative.strengths}</div>
                      </div>
                    )}
                    {insights.narrative.concerns && (
                      <div>
                        <div className="viz-panel-title" style={{ color: C.fail }}>Concerns</div>
                        <div className="viz-insight-detail" style={{ whiteSpace: 'pre-line' }}>{insights.narrative.concerns}</div>
                      </div>
                    )}
                  </div>
                  {insights.narrative.recommendations && (
                    <div className="mt-3">
                      <div className="viz-panel-title">Recommendations</div>
                      <div className="viz-insight-detail" style={{ whiteSpace: 'pre-line' }}>{insights.narrative.recommendations}</div>
                    </div>
                  )}
                </div>
              )}

              {insights.categories.map(c => {
                const meta = CATEGORIES[c.category] || { label: c.category };
                return (
                  <div key={c.category} className="viz-panel mb-3">
                    <div className="viz-panel-title">
                      {meta.label} <span className="text-muted" style={{ fontWeight: 400 }}>({c.findings.length})</span>
                    </div>
                    <InsightList findings={c.findings} />
                  </div>
                );
              })}
            </>
          )}
        </Section>
      </div>

      {/* ============ 10. CLASS-LEVEL DETAIL ============ */}
      {isDirector && (
        <div className="glass panel mb-4">
          <Section title="Subject-Level Class Analytics" note="Semester split for one class">
            <div className="filters">
              <select value={grade} onChange={e => { setGrade(e.target.value); setClassData(null); }}>
                <option value="">Grade</option>
                {GRADES.map(g => <option key={g} value={g}>Grade {g}</option>)}
              </select>
              <select value={section} onChange={e => { setSection(e.target.value); setClassData(null); }}>
                <option value="">All sections</option>
                {SECTIONS.map(s => <option key={s} value={s}>Section {s}</option>)}
              </select>
              <button className="btn btn-primary btn-sm" onClick={loadClass} disabled={classLoading}>
                {classLoading ? 'Loading...' : 'Load Analytics'}
              </button>
            </div>
            {classMsg && <div className={classMsg.includes('Failed') ? 'error-text' : 'text-muted'}>{classMsg}</div>}
            {classData && (
              <>
                <div className="viz-panel mb-3">
                  <div className="viz-panel-title">Evaluated average by subject</div>
                  <HorizontalBars
                    rows={classData.subjects.filter(s => s.evaluatedAverage != null).map(s => ({
                      key: s.subjectId,
                      label: s.name + (s.isEes ? ' (EES)' : ''),
                      value: s.evaluatedAverage,
                      color: s.evaluatedAverage < 55 ? C.fail : s.evaluatedAverage < 70 ? C.amber : C.subject,
                      sublabel: `sem1 ${n1(s.sem1Average)} · sem2 ${n1(s.sem2Average)} · ${s.failingCount} failing`
                    }))}
                    max={100}
                  />
                </div>
                <div className="table-wrap">
                  <div className="text-muted mb-3" style={{ fontSize: 13 }}>
                    Year {classData.year} · Grade {classData.grade} {classData.section && `· Section ${classData.section}`} · {classData.studentCount} students · Pass mark {classData.passMark}
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr><th>Subject</th><th>Sem 1 Avg</th><th>Sem 2 Avg</th><th>Evaluated Avg</th><th>Failing</th><th>Pass Rate %</th></tr>
                    </thead>
                    <tbody>
                      {classData.subjects.map(sub => (
                        <tr key={sub.subjectId}>
                          <td style={{ fontWeight: 600 }}>{sub.name} {sub.isEes && <span className="tag tag-blue">EES</span>}</td>
                          <td>{n1(sub.sem1Average)}</td>
                          <td>{n1(sub.sem2Average)}</td>
                          <td style={{ fontWeight: 600 }}>{n1(sub.evaluatedAverage)}</td>
                          <td style={{ color: sub.failingCount > 0 ? C.fail : '', fontWeight: 600 }}>{sub.failingCount ?? 0}</td>
                          <td>{n1(sub.passingRate)}</td>
                        </tr>
                      ))}
                      {!classData.subjects.length && <tr><td colSpan={6} className="empty">No subject data for this class.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Section>
        </div>
      )}

      {/* ============ 11. FAILED STUDENTS ============ */}
      <div className="glass panel mb-4">
        <Section title="Failed Students Report" note="Every student below their grade pass mark">
          <div className="filters">
            <select value={failGrade} onChange={e => { setFailGrade(e.target.value); setFailPage(1); }}>
              <option value="">All Grades</option>
              {GRADES.map(g => <option key={g} value={g}>Grade {g}</option>)}
            </select>
            <span className="text-muted" style={{ fontSize: 13 }}>{failData ? `${failData.total} failing student(s)` : ''}</span>
          </div>
          {failMsg && <div className="error-text mb-3">{failMsg}</div>}
          {failLoading ? <div className="spinner" /> : failData && failData.students.length === 0 ? (
            <div className="empty">No failing students found.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Student</th><th>Grade</th><th>Section</th><th>Sex</th><th>Average</th><th>Pass Mark</th><th>Failed Subjects</th><th>Risk</th></tr>
                </thead>
                <tbody>
                  {(failData?.students || []).map(s => (
                    <tr key={s.studentId}>
                      <td>
                        <div className="flex items-center gap-2">
                          {s.profileImage ? <img className="avatar-sm" src={s.profileImage} alt="" /> : <div className="avatar-sm">{(s.fullName || '').split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase()}</div>}
                          <span style={{ fontWeight: 600 }}>{s.fullName} <span className="text-muted">({s.studentId})</span></span>
                        </div>
                      </td>
                      <td>{s.grade}</td>
                      <td>{s.section || '—'}</td>
                      <td style={{ color: s.sex === 'F' ? C.female : C.male }}>{s.sex === 'F' ? 'F' : 'M'}</td>
                      <td style={{ color: C.fail, fontWeight: 600 }}>{s.average}</td>
                      <td>{s.passMark}</td>
                      <td className="text-muted" style={{ fontSize: 12 }}>{(s.failedSubjectNames || []).join(', ') || '—'}</td>
                      <td><span className={`tag ${s.riskLevel === 'Safe' ? 'tag-green' : s.riskLevel === 'Watch' ? 'tag-amber' : 'tag-red'}`}>{s.riskLevel || 'Safe'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {failData && failData.total > FAIL_PER_PAGE && (
            <div className="flex items-center justify-between mt-3">
              <span className="text-muted" style={{ fontSize: 13 }}>Page {failPage} of {failTotal}</span>
              <div className="flex gap-2">
                <button className="btn btn-ghost btn-sm" disabled={failPage <= 1} onClick={() => setFailPage(p => p - 1)}>Prev</button>
                <button className="btn btn-ghost btn-sm" disabled={failPage >= failTotal} onClick={() => setFailPage(p => p + 1)}>Next</button>
              </div>
            </div>
          )}
        </Section>
      </div>

      {/* ============ 12. RISK & EVENTS ============ */}
      {!schoolLoading && school && (
        <div className="glass panel">
          <Section title="Behaviour Risk & School Activity" note="Risk bands and recent events">
            <div className="viz-split">
              <div className="viz-panel">
                <div className="viz-panel-title">Risk distribution</div>
                <Donut
                  slices={(school.risk || []).filter(r => r.count > 0).map((r, i) => ({
                    key: r.level,
                    label: r.level,
                    value: r.count,
                    color: [C.pass, C.amber, '#f97316', C.fail][i] || 'var(--primary)'
                  }))}
                  centerValue={school.totals.activeStudents}
                  centerLabel="students"
                  caption="Behaviour risk distribution"
                />
                <div className="mt-3">
                  {(school.risk || []).map(r => (
                    <div key={r.level} className="flex justify-between mb-2" style={{ fontSize: 13 }}>
                      <span className="text-muted">{r.level}</span>
                      <span>
                        <strong>{r.count}</strong>
                        {r.count > 0 && <span className="text-muted"> · {r.failedCount} failing · avg {n1(r.average)}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="viz-panel">
                <div className="viz-panel-title">Recent events</div>
                {(school.recentEvents || []).length ? school.recentEvents.map(ev => (
                  <div key={ev._id} className="mb-2">
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{ev.title}</div>
                    <div className="text-muted" style={{ fontSize: 12 }}>{fmtDate(ev.date)} · {ev.category}</div>
                  </div>
                )) : <div className="empty">No events recorded.</div>}
                <div className="flex gap-2 mt-3" style={{ flexWrap: 'wrap' }}>
                  <span className="stat-chip"><span>Teachers</span><strong>{school.teacherCount}</strong></span>
                  <span className="stat-chip"><span>EES Subjects</span><strong>{school.eesSubjectCount}</strong></span>
                  <span className="stat-chip"><span>Exams Run</span><strong>{school.examsRun}</strong></span>
                  <span className="stat-chip"><span>Attendance</span><strong>{n1(attendance.schoolRate)}%</strong></span>
                </div>
              </div>
            </div>
          </Section>
        </div>
      )}

      {report && (
        <FailureModal
          report={report}
          loading={reportLoading}
          error={reportErr}
          onClose={() => { setReport(null); setReportErr(''); }}
          onPage={loadReportPage}
        />
      )}
    </div>
  );
}

function FailureModal({ report, loading, error, onClose, onPage }) {
  const total = report.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / FAIL_PER_PAGE));
  return (
    <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={onClose}>
      <div className="report-modal" onClick={e => e.stopPropagation()}>
        <div className="report-modal-head">
          <div>
            <div className="page-title" style={{ marginBottom: 2, fontSize: 20 }}>Failed Students — {report.title || 'All Grades'}</div>
            <div className="text-muted" style={{ fontSize: 13 }}>
              {report.data?.year ? `Academic year ${report.data.year} · ` : ''}{total} student(s) below the pass mark
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
        </div>

        {error && <div className="error-text mb-3">{error}</div>}
        {loading && <div className="spinner" />}
        {!loading && !(report.data?.students || []).length && !error && (
          <div className="empty">No failing students in this grade.</div>
        )}

        {!loading && (report.data?.students || []).map(s => (
          <div className="failure-student" key={s.studentId}>
            {s.profileImage ? <img className="failure-avatar" src={s.profileImage} alt="" /> : <div className="failure-avatar">{(s.fullName || '').split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase()}</div>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 15 }}>{s.fullName}</strong>
                <span className="text-muted" style={{ fontSize: 12 }}>{s.studentId}</span>
                <span className="tag tag-blue">{s.sex === 'F' ? 'Female' : 'Male'}</span>
                <span className={`tag ${s.riskLevel === 'Safe' ? 'tag-green' : s.riskLevel === 'Watch' ? 'tag-amber' : 'tag-red'}`}>{s.riskLevel || 'Safe'}</span>
              </div>
              <div className="failure-meta">
                <span>Grade {s.grade}</span>
                <span>Section {s.section || '—'}</span>
                {s.stream && <span>Stream {s.stream}</span>}
                <span>Average <strong style={{ color: C.fail }}>{s.average ?? '—'}</strong></span>
                <span>Pass mark {s.passMark}</span>
              </div>
              <div style={{ fontSize: 12 }}>
                <span className="text-muted">Failed subjects ({s.failedSubjectCount || 0}): </span>
                {(s.failedSubjects || []).length ? (s.failedSubjects || []).map(f => (
                  <span key={f.subjectId || f.name} className="tag tag-red" style={{ marginRight: 6 }}>{f.name} {f.evaluated}</span>
                )) : <span className="text-muted">None individually — overall average below pass mark.</span>}
              </div>
            </div>
          </div>
        ))}

        {total > FAIL_PER_PAGE && (
          <div className="flex items-center justify-between mt-3">
            <span className="text-muted" style={{ fontSize: 13 }}>Page {report.page} of {pages}</span>
            <div className="flex gap-2">
              <button className="btn btn-ghost btn-sm" disabled={loading || report.page <= 1} onClick={() => onPage(report.page - 1)}>Prev</button>
              <button className="btn btn-ghost btn-sm" disabled={loading || report.page >= pages} onClick={() => onPage(report.page + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}