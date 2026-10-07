import { useAuth } from '../../context/AuthContext';
import BnexusChat from '../../components/BnexusChat';

export default function AdminBnexus() {
  const { session } = useAuth();
  return (
    <div className="page" style={{ padding: 0 }}>
      <BnexusChat
        userType="admin"
        keyPrefix={`${session?.school_id}_admin_${session?.admin_id}`}
      />
    </div>
  );
}
