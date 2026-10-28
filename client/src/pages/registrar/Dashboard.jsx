import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import DirectorAccessSettings from '../../components/DirectorAccessSettings';
import { EmptyState, Spinner } from '../../components/ui/States';
import '../../components/portal.css';
import '../pages.css';

function Stat({ label, value, hint, tone }) {
  return (
    <div className="glass panel portal-stat">
      <span className="portal-stat-label">{label}</span>
      <span className="portal-stat-value" style={tone ? { color: tone } : undefined}>{value}</span>
      {hint && <span className="portal-stat-hint">{hint}</span>}
    </div>
  );
}

const fmtDate = (d) => new Date(d).toLocaleDateString();

export default function RegistrarDashboard() {
  const { canEditAdmissions } = useRoleFlags();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/registrar/overview')
      .then((res) => setData(res.data))
      .catch((e) => setError(e.response?.data?.error || 'Could not load the admissions overview.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><Spinner /></div>;
  if (error) {
    return (
      <div className="page fade-in">
        <div className="glass panel portal-alert"><div className="error-text">{error}</div></div>
      </div>
    );
  }

  const { counts, paymentMode, paymentRequired, recent } = data;

  return (
    <div className="page fade-in">
      <div className="portal-page-head">
        <div>
          <div className="portal-kicker">Registrar Workspace</div>
          <h2 className="page-title" style={{ marginBottom: 4 }}>Admissions Overview</h2>
          <div className="text-muted" style={{ fontSize: 13 }}>
            Payment on registration: <strong>{paymentMode}</strong>
            {paymentRequired ? ' — a receipt must be verified before approval.' : ' — approval does not require payment.'}
          </div>
        </div>
        <Link to="/registrar/admissions" className="btn btn-primary">
          {canEditAdmissions ? 'Open Admissions Queue' : 'View Admissions Queue'}
        </Link>
      </div>

      <div className="portal-stat-grid">
        <Stat
          label="Awaiting Review"
          value={counts.pending}
          hint={counts.awaitingPayment ? `${counts.awaitingPayment} still need payment verified` : 'All payments verified'}
          tone={counts.pending ? 'var(--amber)' : undefined}
        />
        <Stat label="Drafts Incomplete" value={counts.incomplete} hint="Applicants who have not submitted" />
        <Stat label="Approved" value={counts.approved} tone="var(--accent)" />
        <Stat label="Rejected" value={counts.rejected} />
        <Stat label="Enrolled Students" value={counts.students} />
      </div>

      <div className="glass panel">
        <div className="panel-title">Latest Applications</div>
        {!recent?.length ? (
          <EmptyState icon="inbox" title="No registrations yet" hint="New applications will appear here when students register." />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Applicant</th><th>Grade</th><th>Section</th><th>Submitted</th><th>Payment</th><th>Status</th></tr></thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r._id}>
                    <td style={{ fontWeight: 600 }}>{r.studentInfo?.fullName || '—'}</td>
                    <td>{r.grade ?? '—'}</td>
                    <td>{r.section || '—'}</td>
                    <td>{fmtDate(r.createdAt)}</td>
                    <td>
                      {r.payment?.required && !r.payment?.verified
                        ? <span className="tag tag-amber">Unverified</span>
                        : <span className="tag tag-green">Verified</span>}
                    </td>
                    <td><span className={`tag ${r.status === 'approved' ? 'tag-green' : r.status === 'rejected' ? 'tag-red' : 'tag-blue'}`}>{r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DirectorAccessSettings workspace="registrar" />
    </div>
  );
}