import { useAuth } from '../../context/AuthContext';
import DirectorDashboard from './DirectorDashboard';
import TeacherDashboard from './TeacherDashboard';

// The /admin tree is shared by the director and teaching staff. The director
// gets the school-wide command centre; the existing teacher dashboard is kept
// untouched so a teaching account never inherits director-only data or actions.
export default function AdminDashboard() {
  const { session } = useAuth();
  const isDirector = session?.role === 'admin' || session?.role === 'director';
  return isDirector ? <DirectorDashboard /> : <TeacherDashboard />;
}
