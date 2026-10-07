import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import '../pages.css';

export default function Export() {
  const { session } = useAuth();
  const [downloading, setDownloading] = useState(null);

  if (session?.role !== 'admin') {
    return (
      <div className="page fade-in">
        <h2 className="page-title">Export</h2>
        <div className="glass panel">
          <div className="empty">Only directors can access export features.</div>
        </div>
      </div>
    );
  }

  const download = async (url, filename) => {
    setDownloading(filename);
    try {
      const res = await api.get(url, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'text/csv' });
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch  {}
    setDownloading(null);
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Export Data</h2>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 20 }}>
        <div className="glass panel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <div style={{ fontSize: 40 }}>📄</div>
          <div className="panel-title" style={{ marginBottom: 0 }}>Export Students CSV</div>
          <p className="text-muted" style={{ fontSize: 14, textAlign: 'center' }}>Download a CSV file of all students in your school.</p>
          <button
            className="btn btn-primary"
            disabled={downloading === 'students.csv'}
            onClick={() => download('/admin/export/students', 'students.csv')}
          >
            {downloading === 'students.csv' ? 'Downloading...' : 'Download Students'}
          </button>
        </div>
        <div className="glass panel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <div style={{ fontSize: 40 }}>📊</div>
          <div className="panel-title" style={{ marginBottom: 0 }}>Export Marks CSV</div>
          <p className="text-muted" style={{ fontSize: 14, textAlign: 'center' }}>Download a CSV file of all recorded marks.</p>
          <button
            className="btn btn-primary"
            disabled={downloading === 'marks.csv'}
            onClick={() => download('/admin/export/marks', 'marks.csv')}
          >
            {downloading === 'marks.csv' ? 'Downloading...' : 'Download Marks'}
          </button>
        </div>
      </div>
    </div>
  );
}
