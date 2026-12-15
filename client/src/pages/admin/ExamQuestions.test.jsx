// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import ExamQuestions from './ExamQuestions';
import api from '../../api';

vi.mock('../../api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
}));

vi.mock('react-router-dom', () => ({
  useParams: () => ({ examId: 'exam-1' })
}));

vi.mock('../../utils/portal', () => ({
  useRoleFlags: () => ({ canAuthorExams: () => true })
}));

vi.mock('../../components/ModelSelector', () => ({ default: () => null }));

const exam = {
  _id: 'exam-1',
  title: 'Biology Paper',
  subjectId: 'subject-1',
  gradeLevel: 11
};

const subjects = {
  subjects: [{ _id: 'subject-1', name: 'Biology', gradeLevel: 11 }]
};

let generationStatus;
let aiServiceStatus;

function mockApi({ post } = {}) {
  api.get.mockImplementation((url) => {
    if (url === '/admin/exams/exam-1/questions') {
      return Promise.resolve({ data: { exam, questions: [] } });
    }
    if (url === '/admin/my-subjects') return Promise.resolve({ data: subjects });
    if (url === '/exams/exam-1/generation-status') {
      return Promise.resolve({ data: generationStatus });
    }
    if (url === '/exams/ai-status') {
      return Promise.resolve({ data: aiServiceStatus });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  api.post.mockImplementation((url, body) => {
    if (post) return post(url, body);
    return Promise.reject(new Error(`Unexpected POST ${url}`));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  generationStatus = { aiGenerating: { generating: false }, totalQuestions: 0 };
  aiServiceStatus = {
    online: true,
    hasModel: true,
    provider: 'ollama',
    model: 'qwen3.5:4b',
    message: ''
  };
});

afterEach(() => {
  cleanup();
});

describe('ExamQuestions generation controls', () => {
  it('re-attaches to a running job after a refresh and only offers Stop', async () => {
    generationStatus = {
      aiGenerating: { generating: true, count: 5, startedAt: new Date().toISOString() },
      totalQuestions: 2
    };
    mockApi();

    render(<ExamQuestions />);

    await screen.findByText(/Writing 5 questions with BnexusAI/i);
    // The progress card itself can stop the job from any tab.
    const cardStop = screen.getByRole('button', { name: /stop generation/i });
    expect(cardStop).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^AI Generate$/ })).toHaveLength(0);

    // Inside the AI tab the same control is the generate button, now red.
    fireEvent.click(screen.getByRole('button', { name: /AI Generate — working/i }));
    const formStop = await screen.findByRole('button', { name: /stop generation/i });
    expect(formStop.className).toMatch(/btn-danger/);
    expect(screen.queryByRole('button', { name: /^AI Generate$/ })).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^AI Generate$/ })).toHaveLength(0);
  });

  it('marks a stopped job as stopped and never treats it as a success', async () => {
    generationStatus = {
      aiGenerating: { generating: true, count: 3, startedAt: new Date().toISOString() },
      totalQuestions: 0
    };
    mockApi({
      post: async (url) => {
        if (url === '/exams/exam-1/generation-stop') {
          generationStatus = {
            aiGenerating: { generating: false, cancelled: true, generated: 0 },
            totalQuestions: 0
          };
          return { data: { stopped: true } };
        }
        throw new Error(`Unexpected POST ${url}`);
      }
    });

    render(<ExamQuestions />);

    const stop = await screen.findByRole('button', { name: /stop generation/i });
    fireEvent.click(stop);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/exams/exam-1/generation-stop');
    });
    await screen.findByText(/Generation stopped\. No questions were saved\./i, {}, { timeout: 4000 });
    expect(screen.queryByRole('button', { name: /stop generation/i })).toBeNull();
    expect(screen.getByRole('button', { name: /^AI Generate$/ })).toBeTruthy();
  });

  it('offers the generate button only once the idle status is confirmed', async () => {
    mockApi();
    render(<ExamQuestions />);

    await waitFor(() => {
      expect(screen.queryByText(/Checking generation status/i)).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'AI Generate' }));

    const submit = screen.getAllByRole('button', { name: /^AI Generate$/ })
      .find((button) => button.getAttribute('type') === 'submit');
    expect(submit).toBeTruthy();
    expect(submit.disabled).toBe(false);
  });

  it('shows the BnexusAI connection before generating', async () => {
    mockApi();
    render(<ExamQuestions />);

    fireEvent.click(await screen.findByRole('button', { name: 'AI Generate' }));
    await screen.findByText(/BnexusAI · Connected/i);
    expect(screen.getByText(/qwen3\.5:4b · ollama ready/i)).toBeTruthy();

    // A successful check keeps the generate action available.
    const formSubmit = screen.getAllByRole('button', { name: /^AI Generate$/ })
      .find((button) => button.getAttribute('type') === 'submit');
    expect(formSubmit).toBeTruthy();
    expect(formSubmit.disabled).toBe(false);
  });

  it('blocks generation and says why while BnexusAI is unreachable', async () => {
    aiServiceStatus = {
      online: false,
      hasModel: false,
      provider: 'ollama',
      model: 'qwen3.5:4b',
      message: 'The BnexusAI service could not be reached.'
    };
    mockApi();
    render(<ExamQuestions />);

    fireEvent.click(await screen.findByRole('button', { name: 'AI Generate' }));
    await screen.findByText(/BnexusAI · Temporarily unavailable/i);

    const submit = await screen.findByRole('button', { name: /BnexusAI unavailable/i });
    expect(submit.disabled).toBe(true);
  });
});
