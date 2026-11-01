import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { staffLanding } from '../RootRedirect';
import AppShell from '../shell/AppShell';

// Link groups are absolute so the shell can resolve the active item and the
// section label the same way in every portal.
const directorGroups = [
  {
    label: 'Overview',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { to: '/admin/analytics-report', label: 'Analytics Report', icon: 'trend' },
      { to: '/admin/activity', label: 'Activity Log', icon: 'history' },
      { to: '/admin/export', label: 'Export', icon: 'export' }
    ]
  },
  {
    label: 'People',
    items: [
      { to: '/admin/students', label: 'Students', icon: 'users' },
      { to: '/admin/transfers', label: 'Transfers', icon: 'refresh' },
      { to: '/admin/teachers', label: 'School Workers', icon: 'grad' },
      { to: '/admin/staff-categories', label: 'Staff Categories', icon: 'tag' },
      { to: '/admin/absence', label: 'Leave & Absence', icon: 'calendarOff' }
    ]
  },
  {
    label: 'Academics',
    items: [
      { to: '/admin/subjects', label: 'Subjects', icon: 'book' },
      { to: '/admin/timetable', label: 'Timetable', icon: 'clock' },
      { to: '/admin/attendance', label: 'Attendance', icon: 'listChecks' },
      { to: '/admin/exams', label: 'Exams', icon: 'presentation' },
      { to: '/admin/report-cards', label: 'Report Cards', icon: 'scrollText' },
      { to: '/admin/learning-resources', label: 'Learning Resources', icon: 'bookOpen' },
      { to: '/admin/ai-tools', label: 'AI Tools', icon: 'bot' }
    ]
  },
  {
    label: 'Campus',
    items: [
      { to: '/admin/events', label: 'Events', icon: 'calendar' },
      { to: '/admin/chat-monitor', label: 'Chat Monitor', icon: 'monitor' },
      { to: '/admin/discussion-moderation', label: 'Discussion Moderation', icon: 'comment' },
      { to: '/admin/family-portal', label: 'Family Portal', icon: 'usersRound' },
      { to: '/admin/polls', label: 'Polls', icon: 'poll' },
    ]
  },
  {
    label: 'Finance',
    items: [
      { to: '/admin/ads', label: 'Ads', icon: 'megaphone' }
    ]
  },
  {
    label: 'Account',
    items: [
      { to: '/admin/settings', label: 'Settings', icon: 'settings' },
      { to: '/admin/profile', label: 'Me', icon: 'user', avatar: true }
    ]
  }
];

// The director also has oversight links into the two standalone staff
// workspaces. Those accounts get their own sidebars; this is only the director's
// way in to check on them.
//
// Cafeteria is deliberately NOT listed. Meal service is the cafeteria manager's
// own duty (server/src/auth/permissions.js keeps meals.* off the director role),
// so there is no read-only director path into /cafeteria. If that policy ever
// changes, add MEALS_VIEW to DIRECTOR_PERMISSIONS and a read-only branch in
// CafeteriaLayout together -- not the link alone.
const directorWorkspaces = {
  label: 'Workspaces',
  items: [
    { to: '/academics/dashboard', label: 'Academics Workspace', icon: 'layers', external: true },
    { to: '/registrar/dashboard', label: 'Registrar Workspace', icon: 'clipboardList', external: true }
  ]
};

const homeroomGroups = [
  {
    label: 'Overview',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', icon: 'dashboard' }
    ]
  },
  {
    label: 'My class',
    items: [
      { to: '/admin/class-list', label: 'Class List', icon: 'clipboard' },
      { to: '/admin/marks-entry', label: 'Marks Entry', icon: 'clipboardList' },
      { to: '/admin/report-cards', label: 'Report Cards', icon: 'scrollText' },
      { to: '/admin/attendance', label: 'Attendance', icon: 'listChecks' },
      { to: '/admin/absence', label: 'Leave & Absence', icon: 'calendarOff' }
    ]
  },
  {
    label: 'Teaching',
    items: [
      { to: '/admin/my-schedule', label: 'My Schedule', icon: 'clock' },
      { to: '/admin/exams', label: 'My Exams', icon: 'presentation' },
      { to: '/admin/practice-quizzes', label: 'Practice Quizzes', icon: 'helpCircle' },
      { to: '/admin/learning-resources', label: 'Learning Resources', icon: 'bookOpen' },
      { to: '/admin/ai-tools', label: 'AI Tools', icon: 'bot' }
    ]
  },
  {
    label: 'Communication',
    items: [
      { to: '/admin/chat', label: 'Messages', icon: 'chat' },
      { to: '/admin/family-portal', label: 'Family Portal', icon: 'usersRound' },
    ]
  },
  {
    label: 'Account',
    items: [{ to: '/admin/profile', label: 'Me', icon: 'user', avatar: true }]
  }
];

// Subject teachers reach question authoring from My Exams → Questions, so the
// old bare "exam-questions" entry (which had no :examId and rendered a blank
// page) is gone.
const subjectGroups = [
  {
    label: 'Overview',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', icon: 'dashboard' }
    ]
  },
  {
    label: 'Teaching',
    items: [
      { to: '/admin/my-schedule', label: 'My Schedule', icon: 'clock' },
      { to: '/admin/marks-entry', label: 'Marks Entry', icon: 'clipboardList' },
      { to: '/admin/exams', label: 'My Exams', icon: 'presentation' },
      { to: '/admin/practice-quizzes', label: 'Practice Quizzes', icon: 'helpCircle' },
      { to: '/admin/learning-resources', label: 'Learning Resources', icon: 'bookOpen' },
      { to: '/admin/ai-tools', label: 'AI Tools', icon: 'bot' }
    ]
  },
  {
    label: 'Communication',
    items: [
      { to: '/admin/chat', label: 'Messages', icon: 'chat' },
      { to: '/admin/family-portal', label: 'Family Portal', icon: 'usersRound' },
    ]
  },
  {
    label: 'Account',
    items: [{ to: '/admin/profile', label: 'Me', icon: 'user', avatar: true }]
  }
];

export default function AdminLayout() {
  const { session } = useAuth();
  if (!session || session.portal !== 'admin') return <Navigate to="/" replace />;

  const role = session.role;
  // Academics, the registrar and the cafeteria manager have their own workspaces,
  // so they never land in the director's sidebar at all.
  if (role === 'academics' || role === 'registrar' || role === 'cafeteria_manager') {
    return <Navigate to={staffLanding(session)} replace />;
  }

  const isDirector = role === 'admin' || role === 'director';
  // The director always gets both workspace links: which of their pages are open
  // to the director is decided inside each workspace by the academics and
  // registrar roles (see utils/oversight.js), not hidden from here.
  const groups = isDirector
    ? [...directorGroups, directorWorkspaces]
    : role === 'homeroom_teacher' ? homeroomGroups : subjectGroups;

  const workspace = isDirector ? "Director's office" : role === 'homeroom_teacher' ? 'Homeroom' : 'Teaching';

  return (
    <AppShell
      workspace={workspace}
      groups={groups}
      logo={session.school_logo}
      notification={{
        endpoint: '/notifications/admin',
        markEndpoint: '/notifications/admin/mark_read',
        to: '/admin/notifications',
        linkBase: '/admin'
      }}
    />
  );
}
