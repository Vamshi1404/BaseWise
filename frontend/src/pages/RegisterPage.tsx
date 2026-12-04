import { AccountPage } from '../components/AccountPage';

interface RegisterPageProps {
  onRegisterSuccess: () => void;
  onSwitchToLogin: () => void;
}

export function RegisterPage({ onRegisterSuccess, onSwitchToLogin }: RegisterPageProps) {
  return <AccountPage mode="register" onSuccess={onRegisterSuccess} onSwitch={onSwitchToLogin} />;
}
