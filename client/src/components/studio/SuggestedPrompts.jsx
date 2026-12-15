import Icon from '../Icon';

// Empty-state learning workspace. Cards either prefill the composer (nothing is
// sent until the student submits) or open the matching learning tool.
export default function SuggestedPrompts({ subject, onPrompt, onTool }) {
  const s = subject || 'a topic';
  const cards = [
    { key: 'explain', icon: 'bookOpen', title: 'Explain a Difficult Topic', body: `Break down ${s} into something you can actually understand.`, prompt: `Explain ${subject || 'a topic I find difficult'} in a way I can understand.` },
    { key: 'solve', icon: 'activity', title: 'Solve a Problem Step by Step', body: 'Work through a problem together, one step at a time.', prompt: `Help me solve a ${subject || 'maths'} problem step by step.` },
    { key: 'quiz', icon: 'clipboardList', title: 'Create a Practice Quiz', body: 'Test yourself with questions generated for your level.', tool: 'quiz' },
    { key: 'exam', icon: 'calendar', title: 'Prepare for an Exam', body: 'Build a focused revision plan around your exam.', tool: 'exam_plan' },
    { key: 'summarize', icon: 'fileText', title: 'Summarize a Chapter', body: 'Turn long notes into clear revision points.', tool: 'summarize' },
    { key: 'translate', icon: 'globe', title: 'Translate a Note', body: 'Move a passage into Amharic, Afaan Oromoo, English and more.', tool: 'translate' },
    { key: 'mistakes', icon: 'alertCircle', title: 'Find My Mistakes', body: 'Understand why an answer went wrong and fix it.', tool: 'explain_mistake' }
  ];

  return (
    <div className="studio-suggest">
      {cards.map(c => (
        <button
          key={c.key}
          type="button"
          className="studio-suggest-card"
          onClick={() => (c.tool ? onTool(c.tool) : onPrompt(c.prompt))}
        >
          <span className="studio-suggest-icon"><Icon name={c.icon} size={18} /></span>
          <span className="studio-suggest-title">{c.title}</span>
          <span className="studio-suggest-body">{c.body}</span>
        </button>
      ))}
    </div>
  );
}
