import React, { useState, useEffect } from 'react';
import api from '../../api';
import { CriteriaSummary } from '../../components/Rating';
import { useAuth } from '../../context/AuthContext';
import '../pages.css';

export default function MyRatings() {
  useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/ratings/my-summary')
      .then(res => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;
  if (!data) return <div className="glass panel empty">Could not load your ratings.</div>;

  return (
    <div className="page fade-in">
      <h2 className="page-title" style={{ marginBottom: 12 }}>My Ratings</h2>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
        Your ratings are private to you and the school admin. Students cannot see your averages or reviews.
      </p>

      <div className="glass panel mb-4">
        <div className="panel-title">My Teacher Rating</div>
        <div style={{ fontSize: 13, color: 'var(--text-soft)', marginBottom: 8 }}>{data.teacher?.name}</div>
        <CriteriaSummary
          criteria={data.teacherRating?.criteria || []}
          overall={data.teacherRating?.overall || 0}
          count={data.teacherRating?.ratingCount || 0}
          showAggregate={true} showReviews={true} reviews={data.teacherRating?.reviews || []} />
      </div>

      <div className="glass panel">
        <div className="panel-title">My Exams' Ratings</div>
        {(!data.exams || data.exams.length === 0) ? (
          <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>No exams created by you yet.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(360px,1fr))', gap: 14 }}>
            {data.exams.map(ex => (
              <div key={ex.targetId} className="glass" style={{ padding: 12, borderRadius: 10 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{ex.name}
                  {ex.gradeLevel && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}> • Grade {ex.gradeLevel}{ex.subject ? ' • ' + ex.subject : ''}</span>}
                </div>
                <CriteriaSummary criteria={ex.criteria || []} overall={ex.overall || 0} count={ex.ratingCount || 0}
                  showAggregate={true} showReviews={true} reviews={ex.reviews || []} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
