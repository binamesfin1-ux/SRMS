import Icon from '../Icon';
import ModelSelector from '../ModelSelector';
import { MODES, TONE_VAR } from './studioUtils';

// Studio header: identity, live BnexusAI availability and the controls that
// apply to the whole workspace (mode, subject, model, history, library).
export default function StudioHeader({
  status, checking, onRetryStatus, mode, onMode,
  subjects, subject, onSubject, onModel,
  onToggleHistory, historyOpen, savedCount, onToggleLibrary, libraryOpen, onNewChat
}) {
  const tone = TONE_VAR[status.tone] || 'var(--text-muted)';

  return (
    <header className="studio-header">
      <div className="studio-header-main">
        <span className="studio-logo" aria-hidden="true">N</span>
        <div className="studio-header-text">
          <h1>BnexusAI Learning Studio</h1>
          <p>Your personal study space — tutoring, tools and saved material in one place.</p>
        </div>
      </div>

      <div className="studio-header-right">
        <button
          type="button"
          className={`studio-status studio-status-${status.tone}`}
          onClick={onRetryStatus}
          title={`${status.label} — ${status.detail} Click to check again.`}
          aria-live="polite"
        >
          <span className="studio-status-dot" style={{ background: tone }} />
          <span className="studio-status-text">
            <strong>{status.label}</strong>
            <small>{status.detail}</small>
          </span>
          <Icon name="refresh" size={13} className={checking ? 'studio-spin' : ''} />
        </button>

        <div className="studio-mode" role="tablist" aria-label="Studio mode">
          {MODES.map(m => (
            <button
              key={m.value}
              type="button"
              role="tab"
              aria-selected={mode === m.value}
              className={mode === m.value ? 'is-active' : ''}
              onClick={() => onMode(m.value)}
              title={m.hint}
            >
              <Icon name={m.value === 'tutor' ? 'bookOpen' : 'bot'} size={15} /> {m.label}
            </button>
          ))}
        </div>

        <button type="button" className={`studio-icon-btn studio-history-toggle${historyOpen ? ' is-active' : ''}`} onClick={onToggleHistory} title="Conversations" aria-label="Conversations">
          <Icon name="history" size={17} />
        </button>

        <button type="button" className={`btn btn-outline btn-sm${libraryOpen ? ' is-active' : ''}`} onClick={onToggleLibrary}>
          <Icon name="star" size={14} /> Library{savedCount ? ` (${savedCount})` : ''}
        </button>

        {subjects.length ? (
          <select
            className="studio-subject-select"
            value={subject}
            onChange={e => onSubject(e.target.value)}
            aria-label="Subject"
            title="Subject"
          >
            <option value="">All subjects</option>
            {subjects.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select>
        ) : (
          <input
            className="studio-subject-select"
            value={subject}
            onChange={e => onSubject(e.target.value)}
            placeholder="Subject"
            aria-label="Subject"
          />
        )}

        <div className="studio-model"><ModelSelector onChange={onModel} label="Model" /></div>

        <button type="button" className="btn btn-primary btn-sm" onClick={onNewChat}>
          <Icon name="plus" size={14} /> New
        </button>
      </div>
    </header>
  );
}
