import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../../api';
import Icon from '../Icon';
import Modal from '../ui/Modal';
import {
  DEFAULT_REASONS, fileSize, formatDate, initialsOf, placementOf, todayISO, tomorrowISO
} from './transferUtils';

const STEPS = [
  { key: 'student', label: 'Student' },
  { key: 'destination', label: 'Destination' },
  { key: 'details', label: 'Details' },
  { key: 'review', label: 'Review' }
];

const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'doc', 'docx'];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_NOTES = 500;

function makeKey() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch { /* older browser */ }
  return `tr-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function validateFile(file) {
  const extension = String(file.name || '').split('.').pop().toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    return `“${file.name}” is not a supported file type. Use PDF, JPG, PNG, WEBP, DOC or DOCX.`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return `“${file.name}” is larger than 10 MB.`;
  }
  return '';
}

function SummaryRow({ label, value }) {
  return (
    <div className="tf-review-row">
      <span>{label}</span>
      <strong>{value || '—'}</strong>
    </div>
  );
}

export default function TransferRequestDrawer({
  open, onClose, onCreated, destinations = [], reasons = [], isDirector = false, defaultAction = ''
}) {
  const [step, setStep] = useState(0);
  const [studentQuery, setStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [destinationQuery, setDestinationQuery] = useState('');
  const [selectedSchool, setSelectedSchool] = useState(null);
  const [reasonCode, setReasonCode] = useState('');
  const [reasonDetail, setReasonDetail] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(tomorrowISO());
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState([]);
  const [stepError, setStepError] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [clientKey, setClientKey] = useState(makeKey());
  const fileInputRef = useRef(null);
  const searchTimer = useRef(null);

  const reasonOptions = reasons?.length ? reasons : DEFAULT_REASONS;

  const reset = useCallback(() => {
    setStep(0);
    setStudentQuery('');
    setStudentResults([]);
    setStudentsError('');
    setSelectedStudent(null);
    setDestinationQuery('');
    setSelectedSchool(null);
    setReasonCode('');
    setReasonDetail('');
    setEffectiveDate(tomorrowISO());
    setNotes('');
    setFiles([]);
    setStepError('');
    setError('');
    setClientKey(makeKey());
  }, []);

  useEffect(() => {
    if (!open) return;
    reset();
  }, [open, reset]);

  // Search is debounced. The first page loads without a query so an
  // administrator immediately sees who is enrolled and why anyone is blocked.
  useEffect(() => {
    if (!open || step !== 0) return undefined;
    let cancelled = false;
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    setStudentsLoading(true);
    setStudentsError('');
    searchTimer.current = window.setTimeout(() => {
      api.get('/transfer/students', { params: { search: studentQuery.trim(), limit: 20 } })
        .then((response) => {
          if (cancelled) return;
          setStudentResults(response.data.students || []);
        })
        .catch((err) => {
          if (cancelled) return;
          setStudentsError(err.response?.data?.error || 'Students could not be loaded.');
          setStudentResults([]);
        })
        .finally(() => { if (!cancelled) setStudentsLoading(false); });
    }, studentQuery ? 280 : 0);
    return () => {
      cancelled = true;
      if (searchTimer.current) window.clearTimeout(searchTimer.current);
    };
  }, [open, step, studentQuery]);

  const filteredDestinations = useMemo(() => {
    const query = destinationQuery.trim().toLowerCase();
    if (!query) return destinations;
    return destinations.filter((school) => (
      String(school.name || '').toLowerCase().includes(query)
      || String(school.code || '').toLowerCase().includes(query)
      || String(school.region || '').toLowerCase().includes(query)
      || String(school.location || '').toLowerCase().includes(query)
    ));
  }, [destinationQuery, destinations]);

  const selectedReason = reasonOptions.find((reason) => reason.value === reasonCode);

  const validateStep = (target = step) => {
    if (target === 0) {
      if (!selectedStudent) return 'Choose the student who is transferring.';
      if (selectedStudent.eligibility && selectedStudent.eligibility.eligible === false) {
        return selectedStudent.eligibility.reason || 'This student cannot be transferred right now.';
      }
    }
    if (target === 1 && !selectedSchool) return 'Choose a receiving school.';
    if (target === 2) {
      if (!reasonCode) return 'Choose a transfer reason.';
      if (reasonCode === 'other' && !reasonDetail.trim()) return 'Describe the reason when you choose “Other”.';
      if (!effectiveDate) return 'Choose an effective date.';
      if (effectiveDate < todayISO()) return 'The effective date cannot be in the past.';
    }
    return '';
  };

  const goNext = () => {
    const message = validateStep();
    if (message) {
      setStepError(message);
      return;
    }
    setStepError('');
    setStep((current) => Math.min(STEPS.length - 1, current + 1));
  };

  const goBack = () => {
    setStepError('');
    setStep((current) => Math.max(0, current - 1));
  };

  const addFiles = (event) => {
    const incoming = Array.from(event.target.files || []);
    if (!incoming.length) return;
    const next = [...files];
    const problems = [];
    for (const file of incoming) {
      if (next.length >= MAX_FILES) {
        problems.push(`You can attach at most ${MAX_FILES} documents.`);
        break;
      }
      const problem = validateFile(file);
      if (problem) problems.push(problem);
      else next.push(file);
    }
    setFiles(next);
    setStepError(problems[0] || '');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeFile = (index) => {
    setFiles((current) => current.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    for (let index = 0; index < STEPS.length; index += 1) {
      const message = validateStep(index);
      if (message) {
        setStep(index);
        setStepError(message);
        return;
      }
    }
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const response = await api.post('/transfer', {
        studentId: selectedStudent.studentId,
        destinationSchoolId: selectedSchool._id,
        reasonCode,
        reason: selectedReason?.label || 'Other',
        reasonDetail: reasonCode === 'other' ? reasonDetail.trim() : '',
        notes: notes.trim(),
        effectiveDate,
        clientRequestId: clientKey
      });
      const transfer = response.data?.transfer;
      let uploadFailures = 0;
      if (transfer && files.length && !response.data?.duplicate) {
        for (const file of files) {
          const form = new FormData();
          form.append('category', 'supporting');
          form.append('file', file);
          try {
            await api.post(`/transfer/${transfer._id}/documents`, form, {
              headers: { 'Content-Type': 'multipart/form-data' }
            });
          } catch {
            uploadFailures += 1;
          }
        }
      }
      onCreated?.({ transfer, uploadFailures, duplicate: !!response.data?.duplicate });
    } catch (err) {
      const status = err.response?.status;
      const message = err.response?.data?.error || 'The transfer request could not be submitted.';
      if (status === 409 && err.response?.data?.code === 'existing_transfer') {
        setError(`${message} Open the existing transfer from the register instead of creating a duplicate.`);
      } else {
        setError(message);
      }
      // A retry must not create two requests: keep the same client key.
    } finally {
      setSubmitting(false);
    }
  };

  const footer = (
    <div className="tf-wizard-footer">
      <div className="tf-wizard-footer-left">
        {step > 0 && (
          <button type="button" className="btn btn-ghost" onClick={goBack} disabled={submitting}>
            <Icon name="chevronLeft" size={15} /> Back
          </button>
        )}
      </div>
      <div className="tf-wizard-footer-right">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>Cancel</button>
        {step < STEPS.length - 1 ? (
          <button type="button" className="btn btn-primary" onClick={goNext}>
            Continue <Icon name="chevronRight" size={15} />
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>
            {submitting
              ? 'Submitting…'
              : isDirector ? 'Review and Release Student' : 'Submit for Director Review'}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={() => { if (!submitting) onClose?.(); }}
      title={defaultAction || 'New Transfer'}
      placement="right"
      maxWidth={720}
      footer={footer}
      label="Create a student transfer"
    >
      <div className="tf-wizard">
        <ol className="tf-wizard-steps" aria-label="Transfer request steps">
          {STEPS.map((item, index) => (
            <li
              key={item.key}
              className={`tf-wizard-step${index === step ? ' tf-wizard-step-current' : ''}${index < step ? ' tf-wizard-step-done' : ''}`}
              aria-current={index === step ? 'step' : undefined}
            >
              <span className="tf-wizard-step-number">{index < step ? <Icon name="check" size={12} /> : index + 1}</span>
              <span>{item.label}</span>
            </li>
          ))}
        </ol>

        {stepError && <div className="tf-inline-error" role="alert">{stepError}</div>}
        {error && <div className="tf-inline-error" role="alert">{error}</div>}

        {step === 0 && (
          <section className="tf-wizard-panel" aria-labelledby="tf-step-student">
            <h3 id="tf-step-student">Select student</h3>
            <p className="tf-muted">
              Search by name or student ID. Students who cannot be transferred stay visible with the reason.
            </p>
            <label className="tf-search">
              <Icon name="search" size={16} />
              <span className="tf-sr-only">Search students</span>
              <input
                type="search"
                value={studentQuery}
                onChange={(event) => setStudentQuery(event.target.value)}
                placeholder="Name or student ID…"
                autoComplete="off"
              />
            </label>

            {studentsError && <div className="tf-inline-error" role="alert">{studentsError}</div>}
            {studentsLoading && (
              <div className="tf-student-list" aria-busy="true">
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="tf-student-skeleton"><span className="tf-skel tf-skel-avatar" /><span className="tf-skel tf-skel-line" /></div>
                ))}
              </div>
            )}
            {!studentsLoading && !studentsError && (
              <div className="tf-student-list" role="listbox" aria-label="Student results">
                {studentResults.length === 0 ? (
                  <p className="tf-empty-inline">
                    {studentQuery ? 'No students match that search.' : 'No students are available in this school.'}
                  </p>
                ) : studentResults.map((student) => {
                  const eligibility = student.eligibility || { eligible: true };
                  const active = selectedStudent?.studentId === student.studentId;
                  return (
                    <button
                      key={student._id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`tf-student-option${active ? ' tf-student-option-active' : ''}${eligibility.eligible === false ? ' tf-student-option-blocked' : ''}`}
                      onClick={() => {
                        setSelectedStudent(student);
                        setStepError('');
                      }}
                    >
                      <span className="tf-avatar-sm">{initialsOf(student.name || `${student.firstName} ${student.lastName}`)}</span>
                      <span className="tf-student-option-copy">
                        <span className="tf-student-option-name">
                          {student.name || `${student.firstName} ${student.lastName}`}
                        </span>
                        <span className="tf-student-option-meta">
                          {student.studentId} · {placementOf(student)}
                          {student.stream ? ` · ${student.stream}` : ''}
                          {student.status !== 'active' ? ` · ${student.status}` : ''}
                        </span>
                        {eligibility.eligible === false && (
                          <span className="tf-student-option-blocked-text">
                            <Icon name="alertTriangle" size={12} /> {eligibility.reason}
                          </span>
                        )}
                      </span>
                      {active && <Icon name="checkCircle" size={17} />}
                    </button>
                  );
                })}
              </div>
            )}

            {selectedStudent && (
              <div className="tf-selected-card">
                <div className="tf-selected-head">
                  <span className="tf-avatar">{initialsOf(selectedStudent.name)}</span>
                  <div>
                    <strong>{selectedStudent.name}</strong>
                    <div className="tf-muted">{selectedStudent.studentId}</div>
                  </div>
                  <span className={`tf-eligibility ${selectedStudent.eligibility?.eligible === false ? 'tf-eligibility-blocked' : 'tf-eligibility-ok'}`}>
                    <Icon name={selectedStudent.eligibility?.eligible === false ? 'alertTriangle' : 'checkCircle'} size={12} />
                    {selectedStudent.eligibility?.eligible === false ? 'Not eligible' : 'Eligible'}
                  </span>
                </div>
                <div className="tf-selected-grid">
                  <div><span>Current placement</span><strong>{placementOf(selectedStudent)}</strong></div>
                  <div><span>Stream</span><strong>{selectedStudent.stream || '—'}</strong></div>
                  <div><span>Enrollment status</span><strong>{selectedStudent.status || 'active'}</strong></div>
                </div>
                {selectedStudent.eligibility?.eligible === false && (
                  <p className="tf-inline-warning">{selectedStudent.eligibility.reason}</p>
                )}
              </div>
            )}
          </section>
        )}

        {step === 1 && (
          <section className="tf-wizard-panel" aria-labelledby="tf-step-destination">
            <h3 id="tf-step-destination">Destination school</h3>
            <p className="tf-muted">
              Only active schools on the platform can receive a transfer. The destination must be different from your school.
            </p>
            <label className="tf-search">
              <Icon name="search" size={16} />
              <span className="tf-sr-only">Search destination schools</span>
              <input
                type="search"
                value={destinationQuery}
                onChange={(event) => setDestinationQuery(event.target.value)}
                placeholder="School name, code or region…"
                autoComplete="off"
              />
            </label>
            <div className="tf-school-list" role="listbox" aria-label="Destination schools">
              {filteredDestinations.length === 0 ? (
                <p className="tf-empty-inline">No active destination schools match that search.</p>
              ) : filteredDestinations.map((school) => {
                const active = String(selectedSchool?._id) === String(school._id);
                return (
                  <button
                    key={school._id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`tf-school-option${active ? ' tf-school-option-active' : ''}`}
                    onClick={() => { setSelectedSchool(school); setStepError(''); }}
                  >
                    <span className="tf-school-mark"><Icon name="building" size={17} /></span>
                    <span className="tf-school-option-copy">
                      <span className="tf-school-option-name">{school.name}</span>
                      <span className="tf-muted">
                        {school.code ? `${school.code}` : 'No school code'}
                        {school.location ? ` · ${school.location}` : ''}
                      </span>
                    </span>
                    {active && <Icon name="checkCircle" size={17} />}
                  </button>
                );
              })}
            </div>

            {selectedSchool && (
              <div className="tf-selected-card">
                <div className="tf-selected-head">
                  <span className="tf-avatar tf-avatar-school"><Icon name="building" size={19} /></span>
                  <div>
                    <strong>{selectedSchool.name}</strong>
                    <div className="tf-muted">{selectedSchool.code || 'No school code'}</div>
                  </div>
                  <span className="tf-eligibility tf-eligibility-ok"><Icon name="checkCircle" size={12} /> Eligible</span>
                </div>
                <div className="tf-selected-grid">
                  <div><span>Location</span><strong>{selectedSchool.location || selectedSchool.region || '—'}</strong></div>
                  <div><span>School status</span><strong>Active</strong></div>
                  <div><span>Receiving transfers</span><strong>Yes</strong></div>
                </div>
              </div>
            )}
          </section>
        )}

        {step === 2 && (
          <section className="tf-wizard-panel" aria-labelledby="tf-step-details">
            <h3 id="tf-step-details">Transfer details</h3>
            <div className="tf-field">
              <label htmlFor="tf-reason">Transfer reason <span aria-hidden="true">*</span></label>
              <select id="tf-reason" value={reasonCode} onChange={(event) => { setReasonCode(event.target.value); setStepError(''); }}>
                <option value="">Choose a reason…</option>
                {reasonOptions.map((reason) => (
                  <option key={reason.value} value={reason.value}>{reason.label}</option>
                ))}
              </select>
            </div>
            {reasonCode === 'other' && (
              <div className="tf-field">
                <label htmlFor="tf-reason-detail">Explain the reason <span aria-hidden="true">*</span></label>
                <input
                  id="tf-reason-detail"
                  value={reasonDetail}
                  maxLength={300}
                  onChange={(event) => setReasonDetail(event.target.value)}
                  placeholder="Describe the policy or situation behind this transfer."
                />
                <span className="tf-field-hint">{reasonDetail.length}/300 characters</span>
              </div>
            )}
            <div className="tf-field">
              <label htmlFor="tf-effective">Effective date <span aria-hidden="true">*</span></label>
              <input
                id="tf-effective"
                type="date"
                min={todayISO()}
                value={effectiveDate}
                onChange={(event) => setEffectiveDate(event.target.value)}
              />
              <span className="tf-field-hint">
                The intended move date. It does not bypass the director’s release or the receiving school’s decision.
              </span>
            </div>
            <div className="tf-field">
              <label htmlFor="tf-notes">Administrative notes</label>
              <textarea
                id="tf-notes"
                rows={3}
                maxLength={MAX_NOTES}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Optional context for the director and receiving school."
              />
              <span className="tf-field-hint">{notes.length}/{MAX_NOTES} characters</span>
            </div>
            <div className="tf-field">
              <label htmlFor="tf-files">Supporting documents</label>
              <input
                id="tf-files"
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                onChange={addFiles}
              />
              <span className="tf-field-hint">
                Optional. PDF, JPG, PNG, WEBP, DOC or DOCX · up to 10 MB each · {MAX_FILES} files maximum.
              </span>
              {files.length > 0 && (
                <ul className="tf-file-list">
                  {files.map((file, index) => (
                    <li key={`${file.name}-${index}`}>
                      <Icon name="file" size={14} />
                      <span>{file.name}</span>
                      <span className="tf-muted">{fileSize(file.size)}</span>
                      <button type="button" className="tf-icon-btn" onClick={() => removeFile(index)} aria-label={`Remove ${file.name}`}>
                        <Icon name="x" size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {step === 3 && (
          <section className="tf-wizard-panel" aria-labelledby="tf-step-review">
            <h3 id="tf-step-review">Review and submit</h3>
            <div className="tf-review-card">
              <SummaryRow label="Student" value={`${selectedStudent?.name} (${selectedStudent?.studentId})`} />
              <SummaryRow label="Current placement" value={`${placementOf(selectedStudent)}${selectedStudent?.stream ? ` · ${selectedStudent.stream}` : ''}`} />
              <SummaryRow label="Origin school" value="Your school" />
              <SummaryRow label="Destination school" value={`${selectedSchool?.name}${selectedSchool?.code ? ` (${selectedSchool.code})` : ''}`} />
              <SummaryRow label="Reason" value={selectedReason?.label} />
              {reasonCode === 'other' && <SummaryRow label="Reason detail" value={reasonDetail} />}
              <SummaryRow label="Effective date" value={formatDate(effectiveDate)} />
              <SummaryRow label="Initiating user" value={isDirector ? 'Director' : 'Registrar'} />
              <SummaryRow label="Current workflow stage" value={isDirector ? 'Released to receiving school' : 'Awaiting director release'} />
              <SummaryRow label="Supporting documents" value={files.length ? `${files.length} attached` : 'None'} />
              {notes && <SummaryRow label="Notes" value={notes} />}
            </div>
            <div className={`tf-consequence ${isDirector ? 'tf-consequence-warn' : 'tf-consequence-info'}`}>
              <Icon name={isDirector ? 'alertTriangle' : 'info'} size={17} />
              <div>
                <strong>{isDirector ? 'Submitting releases the student immediately.' : 'Submitting does not release the student.'}</strong>
                <p>
                  {isDirector
                    ? 'The receiving school must still accept. The student is not enrolled at the destination until that acceptance and the enrollment update succeed.'
                    : 'Your director must review and release this request. After release, the receiving school must accept before the student moves.'}
                </p>
              </div>
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}
