import Icon from '../Icon';
import { DIFFICULTIES, STYLES } from './studioUtils';

const TOOLS = [
  { key: 'quiz', icon: 'clipboardList', label: 'Quiz Generator' },
  { key: 'explain_mistake', icon: 'alertCircle', label: 'Explain My Mistake' },
  { key: 'summarize', icon: 'fileText', label: 'Summarize' },
  { key: 'flashcards', icon: 'layers', label: 'Flashcards' },
  { key: 'exam_plan', icon: 'calendar', label: 'Exam Coach' },
  { key: 'study_session', icon: 'activity', label: 'Study Coach' }
];

const KIND_ICON = {
  flashcards: 'layers', quiz: 'clipboardList', summary: 'fileText',
  plan: 'calendar', explanation: 'alertCircle', note: 'fileText', translation: 'globe'
};

function Section({ title, action, children }) {
  return (
    <section className="studio-panel-section">
      <div className="studio-panel-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

// Right-hand panel: the learning context that shapes requests, the tool
// launcher, the saved library and insights drawn from real activity.
export default function ContextPanel({
  open, context, subject, onSubject, grade, onGrade, topic, onTopic,
  difficulty, onDifficulty, style, onStyle, onTool,
  saved, onOpenSaved, onDeleteSaved, insights, onClose
}) {
  const subjects = context?.subjects || [];
  const student = context?.student;

  return (
    <aside className={`studio-panel${open ? ' is-open' : ''}`} aria-label="Learning context">
      <div className="studio-panel-head">
        <h3>Learning Context</h3>
        <button type="button" className="studio-icon-btn" onClick={onClose} aria-label="Hide panel"><Icon name="x" size={16} /></button>
      </div>

      {student && (
        <div className="studio-identity">
          <Icon name="user" size={16} />
          <span>{student.firstName} {student.lastName}{student.grade ? ` · Grade ${student.grade}` : ''}{student.stream ? ` · ${student.stream}` : ''}</span>
        </div>
      )}

      <Section title="Study focus">
        <label className="studio-field">
          <span>Subject</span>
          {subjects.length ? (
            <select value={subject} onChange={e => onSubject(e.target.value)}>
              <option value="">Choose a subject</option>
              {subjects.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          ) : (
            <input value={subject} onChange={e => onSubject(e.target.value)} placeholder="e.g. Mathematics" />
          )}
        </label>
        <label className="studio-field">
          <span>Topic</span>
          <input value={topic} onChange={e => onTopic(e.target.value)} placeholder="e.g. Fractions" />
        </label>
        <div className="studio-field-row">
          <label className="studio-field">
            <span>Grade</span>
            <input value={grade} onChange={e => onGrade(e.target.value)} inputMode="numeric" placeholder="—" />
          </label>
          <label className="studio-field">
            <span>Difficulty</span>
            <select value={difficulty} onChange={e => onDifficulty(e.target.value)}>
              {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
        <label className="studio-field">
          <span>Explanation style</span>
          <select value={style} onChange={e => onStyle(e.target.value)}>
            {STYLES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
      </Section>

      <Section title="Learning tools">
        <div className="studio-tools">
          {TOOLS.map(t => (
            <button key={t.key} type="button" className="studio-tool-tile" onClick={() => onTool(t.key)}>
              <Icon name={t.icon} size={17} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title={`Saved library${saved.length ? ` (${saved.length})` : ''}`}>
        {saved.length === 0
          ? <p className="text-muted studio-panel-empty">Answers, summaries, flashcards and plans you save will appear here.</p>
          : (
            <ul className="studio-saved">
              {saved.map(item => (
                <li key={item._id} className="studio-saved-item">
                  <button type="button" className="studio-saved-open" onClick={() => onOpenSaved(item)}>
                    <Icon name={KIND_ICON[item.kind] || 'fileText'} size={15} />
                    <span>
                      <strong>{item.title}</strong>
                      <small>{[item.subject, item.topic].filter(Boolean).join(' · ') || item.kind}</small>
                    </span>
                  </button>
                  <button type="button" className="studio-icon-btn studio-danger" onClick={() => onDeleteSaved(item._id)} aria-label="Remove"><Icon name="trash" size={14} /></button>
                </li>
              ))}
            </ul>
          )}
      </Section>

      <Section title="Study insights">
        <div className="studio-insights">
          <div className="studio-insight"><strong>{insights.subjectsStudied}</strong><span>subjects touched</span></div>
          <div className="studio-insight"><strong>{insights.savedCount}</strong><span>saved items</span></div>
          <div className="studio-insight"><strong>{insights.quizzes}</strong><span>practice quizzes</span></div>
          <div className="studio-insight"><strong>{insights.messages}</strong><span>questions asked</span></div>
        </div>
        {insights.topSubject && <p className="studio-insight-note">Most active: <strong>{insights.topSubject}</strong></p>}
      </Section>

      <p className="studio-panel-disclaimer">
        <Icon name="lock" size={12} /> Everything here stays in your own account. Practice results never change your official marks.
      </p>
    </aside>
  );
}
