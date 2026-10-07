import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';

import Welcome from './pages/Welcome';
import Developer from './pages/Developer';
import UnifiedLogin from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
const SuperAdminChangePassword = lazy(() => import('./pages/superadmin/ChangePassword'));
import Register from './pages/public/Register';

import RootRedirect, { staffLanding } from './components/RootRedirect';
const StudentDashboard = lazy(() => import('./pages/student/Dashboard'));
const StudentChat = lazy(() => import('./pages/student/Chat'));
const StudentChangePassword = lazy(() => import('./pages/student/ChangePassword'));
const StudentExams = lazy(() => import('./pages/student/Exams'));
const StudentExamSession = lazy(() => import('./pages/student/ExamSession'));
const StudentExamResult = lazy(() => import('./pages/student/ExamResult'));
const StudentLearning = lazy(() => import('./pages/student/Learning'));
const StudentStudyPlanner = lazy(() => import('./pages/student/StudyPlanner'));
const StudentPracticeQuiz = lazy(() => import('./pages/student/PracticeQuiz'));
const StudentDiscussion = lazy(() => import('./pages/student/Discussion'));
const StudentRatings = lazy(() => import('./pages/student/Ratings'));
const StudentBehavior = lazy(() => import('./pages/student/Behavior'));
const StudentProfile = lazy(() => import('./pages/student/Profile'));
const StudentReportCard = lazy(() => import('./pages/student/ReportCard'));
const StudentAttendance = lazy(() => import('./pages/student/Attendance'));
const StudentTimetable = lazy(() => import('./pages/student/Timetable'));
const StudentAssignments = lazy(() => import('./pages/student/Assignments'));
const StudentCalendar = lazy(() => import('./pages/student/Calendar'));
const StudentAnalytics = lazy(() => import('./pages/student/Analytics'));
const StudentSubjectAnalytics = lazy(() => import('./pages/student/SubjectAnalytics'));
const StudentNewLeave = lazy(() => import('./pages/student/NewLeave'));
const StudentBnexus = lazy(() => import('./pages/student/Bnexus'));
const StudentMyFees = lazy(() => import('./pages/student/MyFees'));
const StudentCommunityPolicy = lazy(() => import('./pages/student/CommunityPolicy'));
const StudentSuspended = lazy(() => import('./pages/student/Suspended'));
import StudentLayout from './components/student/StudentLayout';

import AdminLayout from './components/admin/AdminLayout';
const AdminDashboard = lazy(() => import('./pages/admin/Dashboard'));
const AdminStudents = lazy(() => import('./pages/admin/Students'));
const AdminStudentAdd = lazy(() => import('./pages/admin/StudentAdd'));
const AdminStudentEdit = lazy(() => import('./pages/admin/StudentEdit'));
const AdminStudentMarks = lazy(() => import('./pages/admin/StudentMarks'));
const AdminClassList = lazy(() => import('./pages/admin/ClassList'));
const AdminMarksEntry = lazy(() => import('./pages/admin/MarksEntry'));
const AdminTeachers = lazy(() => import('./pages/admin/Teachers'));
const AdminTeacherAdd = lazy(() => import('./pages/admin/TeacherAdd'));
const AdminTeacherEdit = lazy(() => import('./pages/admin/TeacherEdit'));
const AdminSubjects = lazy(() => import('./pages/admin/Subjects'));
const AdminExams = lazy(() => import('./pages/admin/Exams'));
const AdminPracticeQuizzes = lazy(() => import('./pages/admin/PracticeQuizzes'));
const AdminExamQuestions = lazy(() => import('./pages/admin/ExamQuestions'));
const AdminExamResults = lazy(() => import('./pages/admin/ExamResults'));
const AdminExamLive = lazy(() => import('./pages/admin/ExamLive'));
const AdminExamAnalytics = lazy(() => import('./pages/admin/ExamAnalytics'));
const StudentExamHistory = lazy(() => import('./pages/student/ExamHistory'));
const AdminBehavior = lazy(() => import('./pages/admin/Behavior'));
const AdminPrintClassResults = lazy(() => import('./pages/admin/PrintClassResults'));
const AdminAttendance = lazy(() => import('./pages/admin/Attendance'));
const AdminTimetable = lazy(() => import('./pages/admin/Timetable'));
const AdminAssignments = lazy(() => import('./pages/admin/Assignments'));
const AdminEvents = lazy(() => import('./pages/admin/Events'));
const AdminSendWarning = lazy(() => import('./pages/admin/SendWarning'));
const AdminChatMonitor = lazy(() => import('./pages/admin/ChatMonitor'));
const StaffChat = lazy(() => import('./pages/admin/Chat'));
const AdminLearningResources = lazy(() => import('./pages/admin/LearningResources'));
const AdminDiscussionModeration = lazy(() => import('./pages/admin/DiscussionModeration'));
const AdminRatingCriteria = lazy(() => import('./pages/admin/RatingCriteria'));
const AdminMyRatings = lazy(() => import('./pages/admin/MyRatings'));
const AdminSettings = lazy(() => import('./pages/admin/Settings'));
const AdminExport = lazy(() => import('./pages/admin/Export'));
const AdminActivityLog = lazy(() => import('./pages/admin/ActivityLog'));
const MealStation = lazy(() => import('./pages/admin/MealStation'));
const IdCards = lazy(() => import('./pages/admin/IdCards'));
const AdminAds = lazy(() => import('./pages/admin/Ads'));
const AdminPremium = lazy(() => import('./pages/admin/Premium'));
const AdminBnexus = lazy(() => import('./pages/admin/Bnexus'));
const AdminBilling = lazy(() => import('./pages/admin/Billing'));
const AdminAnalyticsReport = lazy(() => import('./pages/admin/AnalyticsReport'));
const AdminPolls = lazy(() => import('./pages/admin/Polls'));
const AdminFamilyPortal = lazy(() => import('./pages/admin/FamilyPortal'));
const AdminAbsence = lazy(() => import('./pages/admin/AbsenceManage'));
import AcademicsLayout from './components/academics/AcademicsLayout';
const AcademicsDashboard = lazy(() => import('./pages/academics/Dashboard'));
const AcademicStructure = lazy(() => import('./pages/academics/Structure'));
const AcademicsCoverage = lazy(() => import('./pages/academics/Coverage'));
const ExamSchedule = lazy(() => import('./pages/academics/ExamSchedule'));
import RegistrarLayout from './components/registrar/RegistrarLayout';
const RegistrarDashboard = lazy(() => import('./pages/registrar/Dashboard'));
const RegistrarAdmissions = lazy(() => import('./pages/registrar/Admissions'));
const RegistrarPaymentSettings = lazy(() => import('./pages/registrar/PaymentSettings'));
import CafeteriaLayout from './components/cafeteria/CafeteriaLayout';
const AdminFees = lazy(() => import('./pages/admin/Fees'));

import ParentLayout from './components/parent/ParentLayout';
const ParentDashboard = lazy(() => import('./pages/parent/Dashboard'));
const ParentMessages = lazy(() => import('./pages/parent/Messages'));
const ParentAnalytics = lazy(() => import('./pages/parent/Analytics'));
const ParentReports = lazy(() => import('./pages/parent/Reports'));
const ParentAbsence = lazy(() => import('./pages/parent/Absence'));
const ParentChangePassword = lazy(() => import('./pages/parent/ChangePassword'));
const ParentFees = lazy(() => import('./pages/parent/Fees'));

const StudentPolls = lazy(() => import('./pages/student/Polls'));

const SuperAdminDashboard = lazy(() => import('./pages/superadmin/Dashboard'));
const SuperAdminPayments = lazy(() => import('./pages/superadmin/Payments'));
const SuperAdminActivity = lazy(() => import('./pages/superadmin/Activity'));
import ErrorBoundary from './components/ErrorBoundary';
import NotificationCenter from './components/NotificationCenter';

function Protected({ children, allowed }) {
  const { session, loading } = useAuth();
  if (loading) return <div className="container mt-5 text-center text-muted">Loading...</div>;
  if (!session) return <Navigate to="/" replace />;
  if (allowed && !allowed.includes(session.portal)) return <Navigate to="/" replace />;
  return children;
}

// Guards a staff workspace by job role, not just by portal. The server still
// enforces the same rule, so this only avoids showing a page the user cannot use.
function RoleRoute({ children, roles }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/" replace />;
  if (roles && !roles.includes(session.role)) return <Navigate to={staffLanding(session)} replace />;
  return children;
}

// Portal pages are loaded on demand: each portal's bundle is only fetched once
// someone actually signs in to it. This keeps the initial download small.
function RouteFallback() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
      <div className="spinner" aria-label="Loading" />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
      <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/welcome" element={<Welcome />} />
      <Route path="/developer" element={<Developer />} />
      <Route path="/login" element={<UnifiedLogin />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* One login page for every role. The old per-role entry points are kept
          as redirects so bookmarks and the landing page CTAs still work, but
          there is no longer a choice of "student vs admin vs owner". */}
      <Route path="/student/login" element={<Navigate to="/login" replace />} />
      <Route path="/admin/login" element={<Navigate to="/login" replace />} />
      <Route path="/superadmin" element={<Navigate to="/login" replace />} />
      <Route path="/superadmin/change-password" element={<Protected allowed={['superadmin']}><SuperAdminChangePassword /></Protected>} />

      {/* Student pages */}
      <Route path="/student" element={<Protected allowed={['student']}><StudentLayout /></Protected>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<StudentDashboard />} />
        <Route path="chat" element={<StudentChat />} />
        <Route path="exams" element={<StudentExams />} />
        <Route path="learning" element={<StudentLearning />} />
        <Route path="study-planner" element={<StudentStudyPlanner />} />
        <Route path="practice-quiz" element={<StudentPracticeQuiz />} />
        <Route path="discussion" element={<StudentDiscussion />} />
        <Route path="ratings" element={<StudentRatings />} />
        <Route path="behavior" element={<StudentBehavior />} />
        <Route path="profile" element={<StudentProfile />} />
        <Route path="change-password" element={<StudentChangePassword />} />
        <Route path="report-card" element={<StudentReportCard />} />
        <Route path="attendance" element={<StudentAttendance />} />
        <Route path="timetable" element={<StudentTimetable />} />
        <Route path="assignments" element={<StudentAssignments />} />
        <Route path="calendar" element={<StudentCalendar />} />
        <Route path="analytics" element={<StudentAnalytics />} />
        <Route path="subject-analytics" element={<StudentSubjectAnalytics />} />
        <Route path="leave" element={<StudentNewLeave />} />
        <Route path="fees" element={<StudentMyFees />} />
        <Route path="polls" element={<StudentPolls />} />
        <Route path="bnexus" element={<StudentBnexus />} />
        <Route path="community-policy" element={<StudentCommunityPolicy />} />
        <Route path="notifications" element={<NotificationCenter />} />
      </Route>
      <Route path="/student/exam-session/:examId" element={<Protected allowed={['student']}><StudentExamSession /></Protected>} />
      <Route path="/student/exam-result/:sessionId" element={<Protected allowed={['student']}><StudentExamResult /></Protected>} />
        <Route path="/student/exam-history" element={<Protected allowed={['student']}><StudentExamHistory /></Protected>} />
      <Route path="/student/suspended" element={<StudentSuspended />} />

      {/* Admin pages */}
      <Route path="/admin" element={<Protected allowed={['admin']}><AdminLayout /></Protected>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        {/* Each staff workspace belongs to one role; typing the URL does not
            move somebody into another role's area. */}
        <Route path="dashboard" element={<RoleRoute roles={['admin', 'homeroom_teacher', 'subject_teacher']}><AdminDashboard /></RoleRoute>} />
        <Route path="students" element={<AdminStudents />} />
        <Route path="student-add" element={<AdminStudentAdd />} />
        <Route path="student-edit/:id" element={<AdminStudentEdit />} />
        <Route path="student-marks/:id" element={<AdminStudentMarks />} />
        <Route path="class-list" element={<AdminClassList />} />
        <Route path="marks-entry" element={<AdminMarksEntry />} />
        <Route path="teachers" element={<AdminTeachers />} />
        <Route path="teacher-add" element={<AdminTeacherAdd />} />
<Route path="teacher-edit/:id" element={<AdminTeacherEdit />} />
        <Route path="subjects" element={<AdminSubjects />} />
        <Route path="exams" element={<AdminExams />} />
        <Route path="practice-quizzes" element={<AdminPracticeQuizzes />} />
        <Route path="exam-questions/:examId" element={<AdminExamQuestions />} />
        <Route path="exam-results/:examId" element={<AdminExamResults />} />
        <Route path="exam-live/:examId" element={<AdminExamLive />} />
        <Route path="exam-analytics/:examId" element={<AdminExamAnalytics />} />
        <Route path="print-class-results" element={<AdminPrintClassResults />} />
        <Route path="behavior" element={<AdminBehavior />} />
        <Route path="send-warning" element={<AdminSendWarning />} />
        <Route path="attendance" element={<AdminAttendance />} />
        <Route path="timetable" element={<AdminTimetable />} />
        <Route path="assignments" element={<AdminAssignments />} />
        <Route path="events" element={<AdminEvents />} />
        <Route path="chat" element={<StaffChat />} />
        <Route path="chat-monitor" element={<AdminChatMonitor />} />
        <Route path="learning-resources" element={<AdminLearningResources />} />
        <Route path="discussion-moderation" element={<AdminDiscussionModeration />} />
        <Route path="rating-criteria" element={<AdminRatingCriteria />} />
        <Route path="my-ratings" element={<AdminMyRatings />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="export" element={<AdminExport />} />
<Route path="activity" element={<AdminActivityLog />} />
        <Route path="ads" element={<AdminAds />} />
        <Route path="premium" element={<AdminPremium />} />
        <Route path="billing" element={<AdminBilling />} />
        <Route path="bnexus" element={<AdminBnexus />} />
{/* Old in-tree paths kept working; both moved to standalone workspaces. */}
        <Route path="registrar" element={<Navigate to="/registrar/dashboard" replace />} />
        <Route path="analytics-report" element={<AdminAnalyticsReport />} />
        <Route path="polls" element={<AdminPolls />} />
        <Route path="family-portal" element={<AdminFamilyPortal />} />
        <Route path="absence" element={<AdminAbsence />} />
        <Route path="academics" element={<Navigate to="/academics/dashboard" replace />} />
        <Route path="fees" element={<AdminFees />} />
        <Route path="notifications" element={<NotificationCenter isAdmin />} />
      </Route>

      {/* Academics workspace — the academic coordinator's own area. It reuses the
          shared staff pages but lives outside /admin so it can never be mistaken
          for the director's tree. */}
      <Route path="/academics" element={<Protected allowed={['admin']}><AcademicsLayout /></Protected>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<AcademicsDashboard />} />
        <Route path="structure" element={<AcademicStructure />} />
        <Route path="coverage" element={<AcademicsCoverage />} />
        <Route path="exam-schedule" element={<ExamSchedule />} />
        <Route path="subjects" element={<AdminSubjects />} />
        <Route path="students" element={<AdminStudents />} />
        <Route path="student-marks/:id" element={<AdminStudentMarks />} />
        <Route path="class-list" element={<AdminClassList />} />
        <Route path="marks-entry" element={<AdminMarksEntry />} />
        <Route path="exams" element={<AdminExams />} />
        <Route path="practice-quizzes" element={<AdminPracticeQuizzes />} />
        <Route path="exam-questions/:examId" element={<AdminExamQuestions />} />
        <Route path="exam-results/:examId" element={<AdminExamResults />} />
        <Route path="exam-live/:examId" element={<AdminExamLive />} />
        <Route path="exam-analytics/:examId" element={<AdminExamAnalytics />} />
        <Route path="analytics" element={<AdminAnalyticsReport />} />
        <Route path="absence" element={<AdminAbsence />} />
        <Route path="learning-resources" element={<AdminLearningResources />} />
        <Route path="chat" element={<StaffChat />} />
        <Route path="family-portal" element={<AdminFamilyPortal />} />
        <Route path="bnexus" element={<AdminBnexus />} />
        <Route path="notifications" element={<NotificationCenter isAdmin />} />
      </Route>

      {/* Registrar workspace — admissions only. No curriculum, no marks. */}
      <Route path="/registrar" element={<Protected allowed={['admin']}><RegistrarLayout /></Protected>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<RegistrarDashboard />} />
        <Route path="admissions" element={<RegistrarAdmissions />} />
        <Route path="payment-settings" element={<RegistrarPaymentSettings />} />
        <Route path="students" element={<AdminStudents />} />
        <Route path="student-add" element={<AdminStudentAdd />} />
        <Route path="student-edit/:id" element={<AdminStudentEdit />} />
        <Route path="id-cards" element={<IdCards />} />
        <Route path="chat" element={<StaffChat />} />
        <Route path="family-portal" element={<AdminFamilyPortal />} />
        <Route path="learning-resources" element={<AdminLearningResources />} />
        <Route path="polls" element={<AdminPolls />} />
        <Route path="absence" element={<AdminAbsence />} />
        <Route path="my-ratings" element={<AdminMyRatings />} />
        <Route path="bnexus" element={<AdminBnexus />} />
        <Route path="notifications" element={<NotificationCenter isAdmin />} />
      </Route>

      {/* Cafeteria workspace — the meal station. The cafeteria manager owns it;
          the director does not, so there is no oversight banner here. */}
      <Route path="/cafeteria" element={<Protected allowed={['admin']}><CafeteriaLayout /></Protected>}>
        <Route index element={<Navigate to="meal-station" replace />} />
        <Route path="meal-station" element={<MealStation />} />
        <Route path="notifications" element={<NotificationCenter isAdmin />} />
      </Route>

      {/* Family / Parent pages */}
      <Route path="/parent" element={<Protected allowed={['parent']}><ParentLayout /></Protected>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<ParentDashboard />} />
        <Route path="messages" element={<ParentMessages />} />
        <Route path="analytics" element={<ParentAnalytics />} />
        <Route path="reports" element={<ParentReports />} />
        <Route path="absence" element={<ParentAbsence />} />
        <Route path="fees" element={<ParentFees />} />
        <Route path="change-password" element={<ParentChangePassword />} />
      </Route>

      {/* Superadmin */}
      <Route path="/superadmin/dashboard" element={<Protected allowed={['superadmin']}><SuperAdminDashboard /></Protected>} />
      <Route path="/superadmin/payments" element={<Protected allowed={['superadmin']}><SuperAdminPayments /></Protected>} />
<Route path="/superadmin/activity" element={<Protected allowed={['superadmin']}><SuperAdminActivity /></Protected>} />

<Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
