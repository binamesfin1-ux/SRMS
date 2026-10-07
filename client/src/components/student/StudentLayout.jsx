import { Outlet } from 'react-router-dom';
import StudentNav from './StudentNav';
import CallSystem from '../CallSystem';

export default function StudentLayout() {
  return (
    <StudentNav>
      <CallSystem>
        <Outlet />
      </CallSystem>
    </StudentNav>
  );
}
