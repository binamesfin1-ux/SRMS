import React from 'react';
import { useAuth } from '../../context/AuthContext';
import BnexusChat from '../../components/BnexusChat';
import '../pages.css';

function BnexusContent() {
  const { session } = useAuth();
  return (
    <div className="page fade-in" style={{ padding: 0 }}>
      <BnexusChat userType="student" keyPrefix={`${session?.school_id}_student_${session?.student_id}`} />
    </div>
  );
}

export default function Bnexus() {
  return (
  <BnexusContent />
);
}
