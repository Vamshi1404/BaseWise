import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export type Theme = 'light' | 'dark' | 'system';
export type TextSize = 'standard' | 'large' | 'extra-large';

export interface Preferences {
  theme: Theme;
  textSize: TextSize;
}

interface WorkspaceSettingsProps {
  preferences: Preferences;
  onChange: (preferences: Preferences) => void;
  onClose: () => void;
}

export function WorkspaceSettings({ preferences, onChange, onClose }: WorkspaceSettingsProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog ref={ref} className="connection-dialog settings-dialog" aria-labelledby="settings-title" onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="connection-actions">
        <button type="button" aria-label="Close settings" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </div>
      <h2 className="connection-title" id="settings-title">Settings</h2>
      <div className="connection-form settings-fields">
        <label>Theme
          <select value={preferences.theme} onChange={event => onChange({ ...preferences, theme: event.target.value as Theme })}>
            <option value="light">Olive &amp; Clay</option>
            <option value="dark">Dark</option>
            <option value="system">Follow system</option>
          </select>
        </label>
        <label>Text size
          <select value={preferences.textSize} onChange={event => onChange({ ...preferences, textSize: event.target.value as TextSize })}>
            <option value="standard">Standard</option>
            <option value="large">Large</option>
            <option value="extra-large">Extra large</option>
          </select>
        </label>
      </div>
    </dialog>
  );
}
