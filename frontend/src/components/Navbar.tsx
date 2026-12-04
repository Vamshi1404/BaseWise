import { ChevronLeft, Settings } from 'lucide-react';
import type { User, LinkedDatabase } from '../types';

interface NavbarProps {
  user: User;
  activeDb: LinkedDatabase | null;
  onSettings: () => void;
  onLogout: () => void;
  onSelectDbClick: () => void;
}

export function Navbar({ user, activeDb, onSettings, onLogout, onSelectDbClick }: NavbarProps) {
  return (
    <nav className="app-nav" aria-label="Workspace navigation">
      {activeDb ? (
        <div className="nav-workspace">
          <button type="button" className="nav-db" onClick={onSelectDbClick}><ChevronLeft size={15} aria-hidden="true" />Databases</button>
          <div className="nav-database">
            <span className="brand-mark" aria-hidden="true" />
            <span className="nav-database-name" title={activeDb.display_name}>{activeDb.display_name}</span>
            <span className="nav-database-type">{activeDb.db_type === 'postgres' ? 'PostgreSQL' : activeDb.db_type}</span>
          </div>
        </div>
      ) : <span className="brand"><span className="brand-mark" aria-hidden="true" />BaseWise</span>}
      <div className="nav-account">
        <span title={user.email}>{user.email}</span>
        <button type="button" className="secondary-button" aria-label="Settings" title="Settings" onClick={onSettings}><Settings size={18} aria-hidden="true" /></button>
        <button type="button" className="secondary-button" onClick={onLogout}>Sign out</button>
      </div>
    </nav>
  );
}
