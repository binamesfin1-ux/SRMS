import { Link } from 'react-router-dom';
import BrandMark from '../components/BrandMark';
import './landing.css';

const skills = [
  { name: 'React.js', level: 90, color: '#61dafb' },
  { name: 'Node.js', level: 85, color: '#3c873a' },
  { name: 'MongoDB', level: 80, color: '#4db33d' },
  { name: 'JavaScript', level: 92, color: '#f7df1e' },
  { name: 'Express', level: 85, color: '#ffffff' }
];

const projects = [
  { title: 'EduOS — School Management', desc: 'A full-featured school result management system with online exams, AI moderation, chat, and realtime features.' },
  { title: 'BnexusAI Assistant', desc: 'A customized AI assistant powered by local Ollama models with memory and personalization.' },
  { title: 'Restaurant Website', desc: 'A responsive modern restaurant web application with menus and reservations.' }
];

const timeline = [
  { year: '2020', text: 'Began my programming journey with web fundamentals.' },
  { year: '2022', text: 'Built my first full-stack web applications.' },
  { year: '2026', text: 'Created EduOS and BnexusAI as a student at Nejo Ifa Boru.' }
];

export default function Developer() {
  return (
    <div className="landing">
      <nav className="landing-nav">
        <div className="container nav-inner">
          <span className="nav-brand"><BrandMark size={22} /><span className="brand-grad">EduOS</span></span>
          <div className="nav-cta">
            <Link to="/welcome" className="btn btn-outline">← Back</Link>
          </div>
        </div>
      </nav>

      <header className="hero">
        <div className="container hero-inner text-center">
          <div className="dev-avatar-ring">
            <div className="dev-avatar">BM</div>
          </div>
          <h1 className="hero-title">Biniam Mesfin</h1>
          <p className="hero-sub">Student & Web Developer at Nejo Ifa Boru · Creator of EduOS & BnexusAI</p>
          <div className="skill-badges">
            <span className="skill-badge">React</span>
            <span className="skill-badge">Node.js</span>
            <span className="skill-badge">MongoDB</span>
            <span className="skill-badge">JavaScript</span>
            <span className="skill-badge">Express</span>
          </div>
        </div>
      </header>

      <section className="container section">
        <h2 className="section-title">Stats</h2>
        <div className="stats-panel glass" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', textAlign: 'center', padding: '30px' }}>
          <div><div style={{ fontSize: 32, fontWeight: 700, color: 'var(--primary)' }}>3+</div><div className="text-muted">Years Experience</div></div>
          <div><div style={{ fontSize: 32, fontWeight: 700, color: 'var(--secondary)' }}>10+</div><div className="text-muted">Projects</div></div>
          <div><div style={{ fontSize: 32, fontWeight: 700, color: 'var(--accent)' }}>5k+</div><div className="text-muted">Lines of Code</div></div>
          <div><div style={{ fontSize: 32, fontWeight: 700, color: 'var(--amber)' }}>100%</div><div className="text-muted">Dedication</div></div>
        </div>
      </section>

      <section className="container section">
        <h2 className="section-title">Skills</h2>
        <div className="glass" style={{ padding: 30, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {skills.map(s => (
            <div key={s.name}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontWeight: 600 }}>{s.name}</span><span className="text-muted">{s.level}%</span>
              </div>
              <div style={{ background: 'rgba(255,255,255,.08)', height: 10, borderRadius: 5 }}>
                <div style={{ width: `${s.level}%`, height: '100%', background: s.color, borderRadius: 5 }}></div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="container section">
        <h2 className="section-title">Featured Projects</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 18 }}>
          {projects.map(p => (
            <div className="glass" key={p.title} style={{ padding: 24 }}>
              <h3 style={{ fontSize: 18, marginBottom: 8 }}>{p.title}</h3>
              <p className="text-muted" style={{ fontSize: 14, lineHeight: 1.6 }}>{p.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="container section">
        <h2 className="section-title">Journey</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 600, margin: '0 auto' }}>
          {timeline.map(t => (
            <div className="glass" key={t.year} style={{ padding: 18, display: 'flex', gap: 16, alignItems: 'center' }}>
              <span className="tag tag-blue" style={{ fontSize: 15, fontWeight: 700 }}>{t.year}</span>
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      </section>

      <footer className="landing-footer">
        <div className="container footer-inner">
          <span className="text-muted">© {new Date().getFullYear()} Biniam Mesfin</span>
          <span><Link to="/welcome">← Back to EduOS</Link></span>
        </div>
      </footer>
    </div>
  );
}
