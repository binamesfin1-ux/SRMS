import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import BrandMark from '../components/BrandMark';
import './landing.css';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Counts up once the number scrolls into view, so the stats land with a beat
// instead of sitting there already finished.
function CountUp({ to, suffix = '' }) {
  const [value, setValue] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    if (prefersReducedMotion()) { setValue(to); return; }
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const run = () => {
      const startedAt = performance.now();
      const duration = 1100;
      const tick = (now) => {
        const progress = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        setValue(Math.round(to * eased));
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) { run(); obs.unobserve(entry.target); }
      });
    }, { threshold: 0.4 });
    obs.observe(el);
    return () => { obs.disconnect(); cancelAnimationFrame(frame); };
  }, [to]);

  return <span ref={ref}>{value}{suffix}</span>;
}

const problems = [
  {
    icon: '📉',
    title: 'Marks that stop matching reality',
    body: 'A mark typed into one register, corrected in a spreadsheet, then recounted by hand at the end of term. By the time the report card is printed, nobody can say which number is the real one.'
  },
  {
    icon: '🗂️',
    title: 'Paper that gets lost',
    body: 'Exam scripts, attendance sheets and result tallies live in cupboards. A fire, a flood or a lost bag erases a term of work, and there is no backup to restore it from.'
  },
  {
    icon: '🔁',
    title: 'The same work done twice',
    body: 'A teacher enters marks, the academic office re-enters them into an annual report, and the director asks for them again in a different format. Nobody is adding value, everyone is retyping.'
  },
  {
    icon: '🤷',
    title: 'A struggling student found out too late',
    body: 'By the time a parent is told their child is failing, the term is almost over. Without a running record of performance there is no early warning to act on.'
  },
  {
    icon: '📞',
    title: 'Parents calling for results',
    body: 'Every result query is a phone call or a walk to the office. Staff spend hours answering questions that a student portal answers in seconds.'
  },
  {
    icon: '🔍',
    title: 'No record of who changed what',
    body: 'If a mark is disputed there is no history to check. Nothing shows which staff member entered a score, when, or what the value was before.'
  }
];

const capabilities = [
  {
    icon: '🎓',
    title: 'Academics & Curriculum',
    body: 'The academic coordinator owns the structure of the school: subjects per grade and stream, EES weighting for grades 11–12, pass marks, grade scales, academic years, terms and semesters.',
    points: ['Subject catalogue per grade and stream', 'Pass rules and grade scales', 'Curriculum coverage per class', 'Academic years, terms and semesters']
  },
  {
    icon: '📊',
    title: 'Assessment & Marks',
    body: 'Enter a whole class in one screen. Every stored mark records whether it was typed by a teacher or calculated from an exam, and the underlying exam result is never thrown away.',
    points: ['Excel-style whole-class grid', 'Manual entry that overrides exam results', 'Exam score kept as a visible fallback', 'Per-subject recalculation on demand', 'Semester and annual report cards']
  },
  {
    icon: '📝',
    title: 'Online Exam Engine',
    body: 'Teachers author timed multiple-choice papers. Students sit them in the browser, answers are graded the moment they submit, and the resulting score feeds straight into the mark.',
    points: ['Timed MCQ papers with auto-grading', 'Tab-switch and cheat-event tracking', 'Live session monitoring for staff', 'Per-exam weighting of the final mark']
  },
  {
    icon: '🤝',
    title: 'Families & Communication',
    body: 'Parents follow their own children only. Teachers and families talk in monitored rooms, and announcements reach the right grade or the whole school.',
    points: ['Family portal scoped to own children', 'Monitored chat between school and family', 'Grade-targeted announcements', 'Attachments on any notice']
  },
  {
    icon: '🛡️',
    title: 'Safety & Behaviour',
    body: 'Chat is scanned continuously and risky messages are escalated to staff before they spread. Attendance, absence requests and behaviour warnings all land in the same record.',
    points: ['Automated chat risk classification', 'Behaviour warnings with severity levels', 'Attendance and absence approvals', 'Supervisor review of monitored chat']
  },
  {
    icon: '📈',
    title: 'Insight & Administration',
    body: 'Directors see the whole school at a glance: who is passing and which subjects are dragging a class down. Staff accounts, roles and every change are logged.',
    points: ['Pass ratios and per-grade averages', 'Class and school-wide rankings', 'At-risk student reporting', 'Staff accounts with separate workspaces', 'A full audit log']
  }
];

const workflow = [
  { title: 'Register the school', body: 'A director account is created and the school profile, streams and grade levels are set up once.' },
  { title: 'Build the curriculum', body: 'The academic coordinator adds the subjects for each grade, marks EES subjects, and sets pass marks.' },
  { title: 'Enroll students', body: 'The registrar creates student accounts with their ID, class and photo, and links each one to a family account.' },
  { title: 'Assign staff', body: 'Teachers are given subject assignments and homeroom classes, which is what scopes what they can see and edit.' },
  { title: 'Teach and assess', body: 'Papers are set, students sit them, and results are graded automatically or entered by hand on the marks grid.' },
  { title: 'Report and follow up', body: 'Report cards are generated, rankings and risk flags update, and the people responsible are notified automatically.' }
];

// The routing promise of the platform, spelled out per account type.
const roles = [
  {
    icon: '👑',
    title: 'Platform Owner',
    workspace: 'Platform console',
    body: 'Runs EduOS itself. Signs in without a school and manages every school and director on the platform.',
    hint: 'Platform owner username'
  },
  {
    icon: '🎯',
    title: 'Director',
    workspace: 'School administration',
    body: 'Owns one school: staff accounts, enrollment oversight, discipline and school-wide settings. Can read the academic and admissions workspaces but cannot edit them.',
    hint: 'Director username'
  },
  {
    icon: '📚',
    title: 'Academic Coordinator',
    workspace: 'Academics',
    body: 'Owns curriculum, academic structure, exam authoring and the marks policy, and is the only role that can change the subject catalogue or pass rules.',
    hint: 'Academics username'
  },
  {
    icon: '🗃️',
    title: 'Registrar',
    workspace: 'Admissions',
    body: 'Handles enrollment and student records: creating accounts, correcting names, IDs and photos. Cannot see academic records or touch marks.',
    hint: 'Registrar username'
  },
  {
    icon: '🧑‍🏫',
    title: 'Teachers',
    workspace: 'Teaching',
    body: 'See their assigned subjects and their own homeroom class. Enter marks for what they teach, take attendance, and message families.',
    hint: 'Teacher username'
  },
  {
    icon: '🎓',
    title: 'Students',
    workspace: 'Learning',
    body: 'Sit exams, see results and report cards, use study resources, and follow their own behaviour record.',
    hint: 'Student ID'
  },
  {
    icon: '👨‍👩‍👧',
    title: 'Parents & Guardians',
    workspace: 'Family',
    body: 'Follow their own children: attendance, marks, absence requests and report cards, in a private family thread.',
    hint: 'Parent username'
  }
];

const advantages = [
  { icon: '✅', title: 'One number, one source of truth', body: 'A mark is entered once. Because every mark records its origin — typed or calculated — the value a report card prints is the value everyone sees.' },
  { icon: '⏱️', title: 'Hours returned to staff', body: 'Bulk entry, automatic exam grading and generated report cards remove the retyping that used to fill a whole afternoon.' },
  { icon: '🔔', title: 'The right person is told, automatically', body: 'When a mark changes, the teacher who owns the subject and the homeroom teacher of that class are notified with the old and new value, so nothing is discovered by accident.' },
  { icon: '🚨', title: 'Problems surface early', body: 'Running averages, subject-level weakness and risk flags mean a student in trouble is identified while there is still time to act.' },
  { icon: '🔒', title: 'Separation without confusion', body: 'Separate workspaces per role mean a registrar cannot reach academic records and a director cannot quietly edit results. Access is enforced on the server, not just hidden in the menu.' },
  { icon: '📱', title: 'Works from any device', body: 'The browser is the whole application. Staff enter marks from a laptop in the office; students and parents read results from a phone.' },
  { icon: '🗂️', title: 'Nothing is trapped in a cupboard', body: 'Every record is stored and backed up centrally, with an audit log of who changed what and when.' },
  { icon: '👪', title: 'Families stop being a blind spot', body: 'Parents see their own children without asking, which removes the endless stream of result queries that used to land on office staff.' }
];

// The concrete example of the notification routing, drawn as a flow.
const notifyFlow = [
  { label: 'Academic coordinator', detail: 'corrects a mark on the grid' },
  { label: 'Subject teacher', detail: 'owns that subject, sees old → new' },
  { label: 'Homeroom teacher', detail: 'owns that class, sees old → new' }
];

const stats = [
  { value: 7, suffix: '', label: 'Separate workspaces', note: 'Each role lands in its own place' },
  { value: 2, suffix: '', label: 'Teachers notified per mark change', note: 'Subject owner plus homeroom owner' },
  { value: 100, suffix: '%', label: 'Of marks record their source', note: 'Typed by a teacher, or calculated' },
  { value: 24, suffix: '/7', label: 'Monitoring and access', note: 'Any device, any time' }
];

export default function Welcome() {
  // Navbar gains a background once the page is scrolled.
  useEffect(() => {
    const navbar = document.querySelector('.landing-nav');
    if (!navbar) return;
    const handleScroll = () => navbar.classList.toggle('scrolled', window.scrollY > 50);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Sections fade up as they enter the viewport.
  useEffect(() => {
    const els = document.querySelectorAll('[data-reveal]');
    if (!els.length) return;
    if (prefersReducedMotion()) {
      els.forEach(el => el.classList.add('revealed'));
      return;
    }
    const obs = new IntersectionObserver((entries) => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('revealed'); obs.unobserve(e.target); } });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    els.forEach(el => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  return (
    <div className="landing">
      <nav className="landing-nav">
        <div className="container nav-inner">
          <span className="nav-brand"><BrandMark size={22} /><span className="brand-grad">EduOS</span></span>
          <div className="nav-links">
            <a href="#problem">The Problem</a>
            <a href="#platform">The Platform</a>
            <a href="#workflow">How It Works</a>
            <a href="#roles">Workspaces</a>
            <a href="#benefits">Benefits</a>
          </div>
          <div className="nav-cta">
            <Link to="/login" className="btn btn-primary">Get Started</Link>
          </div>
        </div>
      </nav>

      <div className="landing-bg">
        <div className="orb orb-indigo"></div>
        <div className="orb orb-violet"></div>
        <div className="orb orb-emerald"></div>
        <div className="orb orb-amber"></div>
      </div>

      <header className="hero">
        <div className="container hero-inner fade-up delay-1">
          <span className="hero-badge">🎓 One platform for the whole school</span>
          <h1 className="hero-title">The Smarter Way to <span className="grad-hl">Manage Student Results</span></h1>
          <p className="hero-sub">
            EduOS is a school management system built around the academic year. It runs
            the subject catalogue, the exam room, the marks grid, the report card and the
            conversation with families — and it keeps a record of where every number came
            from, so a disputed mark can be answered with evidence instead of an argument.
          </p>
          <p className="hero-sub hero-sub-2">
            Each kind of staff member gets a workspace built for their job, and nobody sees
            more than they are meant to. Exams are graded the moment they are submitted,
            marks entered by hand are tagged as such, and the teacher who owns a subject
            and the homeroom teacher of a class are told automatically when a mark moves.
          </p>
          <div className="hero-stats">
            <span className="stat-item">100% of records stored centrally</span>
            <span className="stat-sep">·</span>
            <span className="stat-item">Live exam monitoring</span>
            <span className="stat-sep">·</span>
            <span className="stat-item">AI-assisted chat safety</span>
            <span className="stat-sep">·</span>
            <span className="stat-item">Works on any device</span>
          </div>
        </div>
      </header>

      {/* The numbers only make sense after the explanation above, so they follow it. */}
      <section className="container section-stats">
        <div className="stat-grid">
          {stats.map((s, i) => (
            <div className="stat-card glass fade-up" key={s.label} style={{ animationDelay: `${i * 0.1}s` }}>
              <div className="stat-number"><CountUp to={s.value} suffix={s.suffix} /></div>
              <div className="stat-label">{s.label}</div>
              <div className="stat-note">{s.note}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="problem" className="container section">
        <h2 className="section-title fade-up">The Problem It Solves</h2>
        <p className="section-lede fade-up">
          Most schools are not short of effort — they are short of a reliable record. These
          are the failures that show up every term, and what causes each of them.
        </p>
        <div className="problem-grid">
          {problems.map((p, i) => (
            <div className="problem-card glass fade-up" key={p.title} data-reveal style={{ transitionDelay: `${(i % 3) * 0.08}s` }}>
              <div className="problem-icon">{p.icon}</div>
              <h3>{p.title}</h3>
              <p className="text-muted">{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="platform" className="container section">
        <h2 className="section-title fade-up">What the Platform Actually Does</h2>
        <p className="section-lede fade-up">
          Six areas, each one owning a part of the school year end to end. Nothing here is
          a summary screen — it is the work itself, done on the system instead of on paper.
        </p>
        <div className="capability-grid">
          {capabilities.map((c, i) => (
            <div className="capability-card glass fade-up" key={c.title} data-reveal style={{ transitionDelay: `${(i % 2) * 0.1}s` }}>
              <div className="capability-head">
                <div className="capability-icon">{c.icon}</div>
                <h3>{c.title}</h3>
              </div>
              <p className="text-muted">{c.body}</p>
              <ul className="capability-points">
                {c.points.map((pt) => (
                  <li key={pt}><span className="tick">✓</span>{pt}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="container section">
        <div className="notify-panel glass fade-up" data-reveal>
          <div className="notify-copy">
            <span className="eyebrow">Notification routing</span>
            <h2 className="notify-title">A changed mark reaches the two people who own it</h2>
            <p className="text-muted">
              When the academic coordinator corrects a mark, the platform looks up who teaches
              that subject and who holds the homeroom for that class, then tells both of them
              what moved and why it matters. Nobody has to notice the change themselves, and
              one teacher holding both roles is not messaged twice.
            </p>
          </div>
          <div className="notify-flow" aria-hidden="true">
            <div className="flow-rail"><span className="flow-dot d1"></span><span className="flow-dot d2"></span><span className="flow-dot d3"></span></div>
            <div className="flow-steps">
              {notifyFlow.map((f, i) => (
                <div className="flow-step" key={f.label}>
                  <div className="flow-step-top">
                    <span className="flow-index">{i + 1}</span>
                    <span className="live-dot"></span>
                  </div>
                  <b>{f.label}</b>
                  <span className="text-muted">{f.detail}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="workflow" className="container section">
        <h2 className="section-title fade-up">How It Works</h2>
        <p className="section-lede fade-up">
          From an empty school to a published report card, the same order every time.
        </p>
        <div className="steps-grid">
          {workflow.map((s, i) => (
            <div className="step-card glass fade-up" key={s.title} data-reveal style={{ transitionDelay: `${(i % 3) * 0.08}s` }}>
              <div className="step-num">{i + 1}</div>
              <h4>{s.title}</h4>
              <p className="text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="roles" className="container section">
        <h2 className="section-title fade-up">One Platform, Separate Workspaces</h2>
        <p className="section-lede fade-up">
          Everyone signs in on the same page with the identifier their school gave them. What
          they see afterwards is decided by their role, and that boundary is enforced by the
          server rather than hidden in the menu.
        </p>
        <div className="role-grid">
          {roles.map((r, i) => (
            <div className="role-card glass fade-up" key={r.title} data-reveal style={{ transitionDelay: `${(i % 4) * 0.06}s` }}>
              <div className="role-icon">{r.icon}</div>
              <h4>{r.title}</h4>
              <span className="role-workspace">{r.workspace}</span>
              <p className="text-muted">{r.body}</p>
              <div className="role-hint">Sign in with your {r.hint}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="benefits" className="container section">
        <h2 className="section-title fade-up">Advantages</h2>
        <p className="section-lede fade-up">
          What a school actually gets out of running the year on EduOS.
        </p>
        <div className="advantage-grid">
          {advantages.map((a, i) => (
            <div className="advantage-card glass fade-up" key={a.title} data-reveal style={{ transitionDelay: `${(i % 2) * 0.08}s` }}>
              <div className="advantage-icon">{a.icon}</div>
              <div>
                <h4>{a.title}</h4>
                <p className="text-muted">{a.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="container section">
        <div className="cta-box fade-up" data-reveal>
          <span className="eyebrow">Ready when you are</span>
          <h2 className="cta-title">Run your next term on EduOS</h2>
          <p className="text-muted">
            Sign in with the username or student ID your school gave you, and you will land
            in the workspace built for your role.
          </p>
          <div className="cta-buttons">
            <Link to="/login" className="btn btn-primary btn-lg">Get Started</Link>
          </div>
          <div className="cta-note">Starting a new school instead? <Link to="/register">Register your school</Link></div>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="container footer-inner">
          <span className="nav-brand"><BrandMark size={22} /><span className="brand-grad">EduOS</span></span>
          <span className="text-muted">© {new Date().getFullYear()} Student Result Management System. All rights reserved.</span>
          <span><Link to="/developer">Created by Biniam Mesfin</Link></span>
        </div>
      </footer>
    </div>
  );
}
