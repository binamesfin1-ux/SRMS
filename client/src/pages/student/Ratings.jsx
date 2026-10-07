import React, { useState, useEffect } from 'react';
import api from '../../api';
import { CriteriaInput, CriteriaSummary } from '../../components/Rating';
import '../pages.css';

const TABS = [
  { key: 'teachers', label: 'Teachers' },
  { key: 'subjects', label: 'Subjects' },
  { key: 'exams', label: 'Exams' },
  { key: 'services', label: 'School Services' },
];

export default function Ratings() {
  const [tab, setTab] = useState('teachers');
  const [teachers, setTeachers] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [exams, setExams] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [voting, setVoting] = useState(null);
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState(null); // { targetId, targetType }

  const load = async () => {
    try {
      const [t, s, e, sv] = await Promise.all([
        api.get('/ratings/teacher-targets'),
        api.get('/ratings/subject-targets'),
        api.get('/ratings/exam-targets'),
        api.get('/ratings/service-targets'),
      ]);
      setTeachers(t.data.teachers || []);
      setSubjects(s.data.subjects || []);
      setExams(e.data.exams || []);
      setServices(sv.data.services || []);
    } catch  {}
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const submit = async (targetType, targetId, criteria, review) => {
    setVoting(`${targetType}:${targetId}`);
    setMsg('');
    try {
      const res = await api.post('/ratings', { targetType, targetId, criteria, review });
      const setData = { teacher: setTeachers, subject: setSubjects, exam: setExams, service: setServices }[targetType];
      const myScore = res.data.myCriteria || [];
      const reviewText = res.data.review || '';
      const summary = res.data.summary || {};
      if (setData) setData(prev => prev.map(item => {
        if (item.targetId !== targetId) return item;
        return {
          ...item,
          myCriteria: myScore,
          review: reviewText,
          // `criteria` holds the criterion *names* the form needs; the averages
          // live in `criteriaStats`. Never overwrite the names with the summary,
          // or the star rows disappear once a rating is saved.
          ...(summary.restricted ? {} : {
            avg: summary.avg || 0,
            count: summary.count || 0,
            overall: summary.overall || 0,
            criteriaStats: (summary.criteria || []).map(c => ({ name: c.name, avg: c.avg || 0, count: c.count || 0 }))
          }),
        };
      }));
      setMsg('Rating saved!');
      setEditing(null);
      setTimeout(() => setMsg(''), 3000);
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to rate.');
    } finally {
      setVoting(null);
    }
  };

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <h2 className="page-title">Voting &amp; Ratings</h2>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
        Rate teachers on each criterion, rate exams, subjects, and school services. Your vote is anonymous. Teacher averages are private.
      </p>
      {msg && <div className="glass panel mb-4" style={{ borderColor: 'var(--accent)' }}><div className="success-text">{msg}</div></div>}

      <div className="filters" style={{ marginBottom: 14 }}>
        {TABS.map(t => (
          <button key={t.key}
            className={`btn btn-sm ${tab === t.key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => { setTab(t.key); setEditing(null); }}>{t.label}</button>
        ))}
      </div>

      {tab === 'teachers' && (
        teachers.length === 0 ? <div className="glass panel empty">No teachers to rate.</div> :
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(340px,1fr))', gap: 14 }}>
          {teachers.map(t => (
            <TeacherCard key={t.targetId} t={t} editing={editing} setEditing={setEditing}
              submitting={voting === `teacher:${t.targetId}`} onSubmit={submit} />
          ))}
        </div>
      )}

      {tab === 'subjects' && (
        subjects.length === 0 ? <div className="glass panel empty">No subjects to rate.</div> :
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(340px,1fr))', gap: 14 }}>
          {subjects.map(s => (
            <TargetCard key={s.targetId} item={s} targetType="subject" editing={editing} setEditing={setEditing}
              submitting={voting === `subject:${s.targetId}`} onSubmit={submit}
              subtitle={`Grade ${s.gradeLevel}${s.isEes ? ' • EES' : ''}`} />
          ))}
        </div>
      )}

      {tab === 'exams' && (
        exams.length === 0 ? <div className="glass panel empty">No exams to rate.</div> :
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(340px,1fr))', gap: 14 }}>
          {exams.map(e => (
            <TargetCard key={e.targetId} item={e} targetType="exam" editing={editing} setEditing={setEditing}
              submitting={voting === `exam:${e.targetId}`} onSubmit={submit}
              subtitle={`Grade ${e.gradeLevel}${e.subject ? ' • ' + e.subject : ''}`} />
          ))}
        </div>
      )}

      {tab === 'services' && (
        services.length === 0 ? <div className="glass panel empty">No services configured.</div> :
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(340px,1fr))', gap: 14 }}>
          {services.map(sv => (
            <TargetCard key={sv.targetId} item={sv} targetType="service" editing={editing} setEditing={setEditing}
              submitting={voting === `service:${sv.targetId}`} onSubmit={submit}
              subtitle="" />
          ))}
        </div>
      )}
    </div>
  );
}

function TeacherCard({ t, editing, setEditing, submitting, onSubmit }) {
  const isOpen = editing && editing.targetId === t.targetId;
  return (
    <div className="glass panel">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>👤</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600 }}>{t.name}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{(t.role || '').replace(/_/g, ' ')}</div>
        </div>
        {t.blocked && <span style={{ fontSize: 10, color: 'var(--danger)', background: 'rgba(239,68,68,.15)', padding: '2px 8px', borderRadius: 8 }}>Blocked</span>}
      </div>
      <CriteriaSummary criteria={[]} overall={0} count={0}
        myCriteria={t.myCriteria || []} review={t.review} showAggregate={false} />
      {!isOpen && !t.blocked && (
        <button className="btn btn-sm btn-ghost" style={{ marginTop: 6 }} onClick={() => setEditing({ targetId: t.targetId, targetType: 'teacher' })}>
          {t.myCriteria && t.myCriteria.length > 0 ? '✏️ Edit Rating' : 'Rate this teacher'}
        </button>
      )}
      {isOpen && (
        <CriteriaInput criteriaNames={t.criteria || []} myCriteria={t.myCriteria || []}
          review={t.review} onSubmit={(c, r) => onSubmit('teacher', t.targetId, c, r)}
          submitting={submitting} blocked={t.blocked} />
      )}
    </div>
  );
}

function TargetCard({ item, targetType, editing, setEditing, submitting, onSubmit, subtitle }) {
  const isOpen = editing && editing.targetId === item.targetId;
  // Before anything is rated there are no averages yet, so fall back to the
  // criterion names with a zero score — the parent still shows what is rated.
  const agg = (item.criteriaStats && item.criteriaStats.length)
    ? item.criteriaStats
    : (item.criteria || []).map(c => ({ name: typeof c === 'string' ? c : c.name, avg: 0, count: 0 }));
  return (
    <div className="glass panel">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <span style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>★</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600 }}>{item.name}</div>
          {subtitle && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{subtitle}</div>}
        </div>
      </div>
      <CriteriaSummary
        criteria={agg}
        overall={item.overall || 0} count={item.count || 0}
        myCriteria={item.myCriteria || []} review={item.review}
        showAggregate={true} />
      {!isOpen && (
        <button className="btn btn-sm btn-ghost" style={{ marginTop: 6 }} onClick={() => setEditing({ targetId: item.targetId, targetType })}>
          {item.myCriteria && item.myCriteria.length > 0 ? '✏️ Edit' : 'Rate'}
        </button>
      )}
      {isOpen && (
        (item.criteria || []).length
          ? <CriteriaInput criteriaNames={item.criteria || []} myCriteria={item.myCriteria || []}
              review={item.review} onSubmit={(c, r) => onSubmit(targetType, item.targetId, c, r)}
              submitting={submitting} blocked={item.blocked} />
          : <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
              No criteria are configured for {targetType} ratings yet. Ask an admin to add them under Ratings Configuration.
            </div>
      )}
    </div>
  );
}
