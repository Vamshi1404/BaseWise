import { AccountPage } from '../components/AccountPage';

interface LoginPageProps {
  onLoginSuccess: () => void;
  onSwitchToRegister: () => void;
}

export function LoginPage({ onLoginSuccess, onSwitchToRegister }: LoginPageProps) {
  return <AccountPage mode="login" onSuccess={onLoginSuccess} onSwitch={onSwitchToRegister} />;
}
