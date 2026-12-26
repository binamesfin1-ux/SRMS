// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ApplicantPortal from './Portal';
import api from '../../api';

vi.mock('../../api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  assetUrl: (path) => path || ''
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    session: { portal: 'applicant', school_logo: '' },
    logout: vi.fn()
  })
}));

function application(overrides = {}) {
  return {
    id: 'reg-1',
    applicationNumber: 'APP-1001',
    username: 'ApplicantMeron',
    status: 'pending',
    academicYear: '2026/2027',
    grade: 9,
    section: 'A',
    stream: '',
    submittedAt: '2026-12-26T08:00:00.000Z',
    createdAt: '2026-12-26T07:00:00.000Z',
    student: { fullName: 'Meron Test', email: 'meron@example.com', phone: '', age: 15, photoPath: '' },
    parent: { fullName: 'Abebe Test', email: 'abebe@example.com', phone: '' },
    payment: { required: false, paid: false, verified: false, hasReceipt: false },
    reportCard: {
      id: 'doc-1',
      originalFilename: 'previous-report.pdf',
      fileType: 'application/pdf',
      fileSize: 2048,
      uploadedAt: '2026-12-26T08:00:00.000Z',
      reviewStatus: 'pending'
    },
    message: '',
    messages: [],
    outstandingRequirements: [],
    rejectionReason: '',
    email: null,
    studentId: '',
    ...overrides
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Applicant pending portal', () => {
  it('stays pending, shows registrar messages, and offers no way to message the registrar', async () => {
    const pending = application({
      messages: [
        {
          id: 'm1', kind: 'message', body: 'Your application is in the admissions queue.',
          items: [], senderName: 'Test Registrar', createdAt: '2026-12-26T09:00:00.000Z'
        },
        {
          id: 'm2', kind: 'request_info', body: 'Please confirm the guardian phone number.',
          items: ['Confirm guardian phone'], senderName: 'Test Registrar', createdAt: '2026-12-26T10:00:00.000Z'
        }
      ]
    });
    api.get.mockResolvedValueOnce({ data: { application: pending } });

    render(
      <MemoryRouter initialEntries={['/applicant']}>
        <ApplicantPortal />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Messages from the registrar' })).toBeTruthy();
    expect(screen.getByText('Submitted — waiting for review')).toBeTruthy();
    expect(screen.getByText('Your application is in the admissions queue.')).toBeTruthy();
    expect(screen.getByText('Please confirm the guardian phone number.')).toBeTruthy();
    expect(screen.getByText('Confirm guardian phone')).toBeTruthy();
    expect(screen.getByText(/You cannot start a message thread while your application is pending/i)).toBeTruthy();

    // Read-only inbox: no composer, no send button, no message text field.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /send/i })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('refreshes messages from the registrar while the applicant waits on the page', async () => {
    const empty = application();
    const updated = application({
      messages: [{
        id: 'm1', kind: 'message', body: 'Admissions has started reviewing your file.',
        items: [], senderName: 'Registrar Office', createdAt: '2026-12-26T11:00:00.000Z'
      }]
    });
    api.get
      .mockResolvedValueOnce({ data: { application: empty } })
      .mockResolvedValueOnce({ data: { application: updated } });

    render(
      <MemoryRouter initialEntries={['/applicant']}>
        <ApplicantPortal />
      </MemoryRouter>
    );

    expect(await screen.findByText(/No messages from the registrar yet/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));

    await waitFor(() => {
      expect(screen.getByText('Admissions has started reviewing your file.')).toBeTruthy();
    });
    expect(api.get).toHaveBeenCalledWith('/applicant/application');
    expect(api.post).not.toHaveBeenCalled();
  });
});
