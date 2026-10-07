import { Link } from 'react-router-dom';
import '../../pages/pages.css';

export default function CommunityPolicy() {
  return (
    <div className="page">
      <h1 className="page-title">Community Guidelines</h1>
      <div className="glass panel" style={{ maxWidth: 720 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section>
            <h3 style={{ fontSize: 16, fontWeight: 700, fontFamily: 'Outfit', marginBottom: 8 }}>
              🌐 English Only
            </h3>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
              All chat communication within EduOS must be conducted <strong style={{ color: 'var(--text-main)' }}>in English only</strong>.
              Messages in other languages will not be processed by the AI system and may be flagged for review.
            </p>
          </section>

          <section>
            <h3 style={{ fontSize: 16, fontWeight: 700, fontFamily: 'Outfit', marginBottom: 8 }}>
              🤖 AI Moderation
            </h3>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
              EduOS uses automated AI moderation to maintain a safe and respectful learning environment.
              All messages are monitored for compliance with community standards. The AI system may automatically
              flag or restrict content that violates these guidelines.
            </p>
          </section>

          <section>
            <h3 style={{ fontSize: 16, fontWeight: 700, fontFamily: 'Outfit', marginBottom: 8 }}>
              ✅ Expected Behavior
            </h3>
            <ul style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 2, paddingLeft: 20 }}>
              <li>Treat all students, teachers, and staff with respect</li>
              <li>Keep conversations relevant to learning and school activities</li>
              <li>Do not share personal contact information or addresses</li>
              <li>Report any inappropriate behavior to a teacher or administrator</li>
              <li>Use appropriate language at all times</li>
            </ul>
          </section>

          <section>
            <h3 style={{ fontSize: 16, fontWeight: 700, fontFamily: 'Outfit', marginBottom: 8 }}>
              🚫 Prohibited Content
            </h3>
            <ul style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 2, paddingLeft: 20 }}>
              <li>Bullying, harassment, or threats of any kind</li>
              <li>Hate speech or discriminatory language</li>
              <li>Sharing exam answers or encouraging academic dishonesty</li>
              <li>Inappropriate, violent, or explicit material</li>
              <li>Spam, phishing, or misleading content</li>
            </ul>
          </section>

          <section>
            <h3 style={{ fontSize: 16, fontWeight: 700, fontFamily: 'Outfit', marginBottom: 8 }}>
              ⚠️ Consequences
            </h3>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
              Violations of these community guidelines may result in temporary restrictions, account suspension,
              or permanent removal from the platform, depending on severity and frequency of offenses.
            </p>
          </section>

          <div style={{ paddingTop: 12, borderTop: '1px solid var(--card-border)' }}>
            <Link to="/student/chat" className="btn btn-primary">
              ← Back to Communication Center
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
