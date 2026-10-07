import React, { useState } from 'react';

// Interactive single star row.
export function RatingStars({ value = 0, onChange, size = 20, readOnly = false, showValue = true, label }) {
  const [hover, setHover] = useState(0);
  const renderStar = (i) => {
    const filled = (hover || value) >= i;
    return (
      <span key={i}
        style={{
          cursor: readOnly ? 'default' : 'pointer',
          fontSize: size,
          color: filled ? '#f59e0b' : 'rgba(255,255,255,.2)',
          userSelect: 'none',
          transition: 'transform .1s',
        }}
        onMouseEnter={readOnly ? undefined : () => setHover(i)}
        onMouseLeave={readOnly ? undefined : () => setHover(0)}
        onClick={readOnly || !onChange ? undefined : () => onChange(i)}
      >&#9733;</span>
    );
  };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {label && <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 80 }}>{label}</span>}
      <span style={{ display: 'inline-flex', gap: 2 }}>{[1,2,3,4,5].map(renderStar)}</span>
      {showValue && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{value ? value.toFixed(1) : '—'}</span>}
    </span>
  );
}

// Per-criterion vote form.
export function CriteriaInput({ criteriaNames, myCriteria = [], review: existingReview, onSubmit, submitting, blocked, blockedMsg }) {
  const map = {};
  myCriteria.forEach(c => { map[c.name] = c.score; });
  const [scores, setScores] = useState(() => {
    const init = {};
    criteriaNames.forEach(n => { init[n] = map[n] || 0; });
    return init;
  });
  const [review, setReview] = useState(existingReview || '');

  const set = (name, s) => setScores(prev => ({ ...prev, [name]: s }));

  const handleSubmit = () => {
    const criteria = criteriaNames.map(name => ({ name, score: scores[name] || 0 })).filter(c => c.score >= 1);
    if (!criteria.length) return;
    onSubmit(criteria, review);
  };

  const hasChanges = criteriaNames.some(n => (scores[n] || 0) !== (map[n] || 0)) || review !== (existingReview || '');

  return (
    <div style={{ marginTop: 10, borderTop: '1px solid rgba(255,255,255,.08)', paddingTop: 10 }}>
      {blocked && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 6 }}>{blockedMsg || 'Your class is not allowed to rate teachers.'}</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {criteriaNames.map(name => (
          <div key={name} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, minWidth: 120, color: 'var(--text-muted)' }}>{name}</span>
            <RatingStars value={scores[name] || 0} size={16} showValue={false}
              readOnly={blocked} onChange={blocked ? undefined : (s) => set(name, s)} />
            {scores[name] > 0 && <span style={{ fontSize: 11, color: 'var(--accent)' }}>{scores[name]}★</span>}
          </div>
        ))}
      </div>
      <textarea value={review} placeholder="Optional review..." rows={2}
        style={{ marginTop: 8, width: '100%', fontSize: 13 }}
        disabled={blocked}
        onChange={e => setReview(e.target.value)} />
      <div style={{ marginTop: 6, display: 'flex', gap: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={submitting || blocked || !hasChanges}
          onClick={handleSubmit}>{submitting ? 'Saving...' : 'Save Rating'}</button>
      </div>
    </div>
  );
}

// Per-criterion aggregate display.
export function CriteriaSummary({ criteria: criteriaAgg = [], overall = 0, count = 0, myCriteria = [], review: myReview, showAggregate = true, showReviews = false, reviews = [] }) {
  if (!showAggregate && (!myCriteria || !myCriteria.length)) return <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Not rated by you yet.</div>;
  return (
    <div>
      {showAggregate && (
        <div>
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>{overall.toFixed(1)} <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>overall ({count} ratings)</span></div>
          {criteriaAgg.map(c => (
            <div key={c.name} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
              <span style={{ fontSize: 11, minWidth: 110, color: 'var(--text-muted)' }}>{c.name}</span>
              <RatingStars value={c.avg} size={14} readOnly showValue={false} />
              <span style={{ fontSize: 11, fontWeight: 600 }}>{c.avg.toFixed(1)}</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>({c.count})</span>
            </div>
          ))}
        </div>
      )}
      {myCriteria && myCriteria.length > 0 && (
        <div style={{ marginTop: showAggregate ? 8 : 0, paddingTop: showAggregate ? 8 : 0, borderTop: showAggregate ? '1px solid rgba(255,255,255,.08)' : 'none' }}>
          {!showAggregate && <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Your ratings:</div>}
          {myCriteria.map(c => (
            <div key={c.name} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 110 }}>{c.name}</span>
              <RatingStars value={c.score} size={13} readOnly showValue={false} />
              <span style={{ fontSize: 11, color: 'var(--accent)' }}>{c.score}★</span>
            </div>
          ))}
          {myReview && <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 4, fontStyle: 'italic' }}>"{myReview}"</div>}
        </div>
      )}
      {showReviews && reviews.length > 0 && (
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,.08)' }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Recent reviews:</div>
          {reviews.slice(0, 5).map((r, i) => (
            <div key={i} style={{ fontSize: 12, color: 'var(--text-soft)', marginBottom: 6, paddingBottom: 6, borderBottom: '1px solid rgba(255,255,255,.05)' }}>
              {r.criteria.map(c => <span key={c.name} style={{ marginRight: 8 }}>{c.name}: {c.score}★</span>)}
              {r.review && <div style={{ fontStyle: 'italic', marginTop: 2 }}>"{r.review}"</div>}
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{new Date(r.createdAt).toLocaleDateString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Legacy simple RatingSummary (backward-compatible with Learning.jsx).
export function RatingSummary({ avg, count, distribution, myScore, size = 20 }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <RatingStars value={avg} readOnly size={size} showValue={false} />
        <span style={{ fontWeight: 700 }}>{avg ? avg.toFixed(1) : '0.0'}</span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>({count || 0})</span>
      </div>
      {distribution && (
        <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
          {[5,4,3,2,1].map(s => {
            const n = distribution[s] || 0;
            const pct = count ? Math.round((n / count) * 100) : 0;
            return (
              <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ minWidth: 14, color: 'var(--text-muted)' }}>{s}★</span>
                <div style={{ flex: 1, height: 5, borderRadius: 4, background: 'rgba(255,255,255,.08)', overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: '#f59e0b' }} />
                </div>
                <span style={{ minWidth: 20, textAlign: 'right', color: 'var(--text-muted)' }}>{n}</span>
              </div>
            );
          })}
        </div>
      )}
      {myScore != null && <div style={{ fontSize: 11, color: 'var(--accent)', marginTop: 3 }}>Your rating: {myScore}★</div>}
    </div>
  );
}

export default RatingStars;
