import { isAxiosError } from 'axios';

export const engines = {
  postgres: { name: 'PostgreSQL', protocol: 'postgresql', port: 5432 },
  mysql: { name: 'MySQL', protocol: 'mysql', port: 3306 },
  oracle: { name: 'Oracle Database', protocol: 'oracle', port: 1521 },
} as const;
export type Engine = keyof typeof engines;

export function connectionError(err: unknown) {
  if (isAxiosError(err) && typeof err.response?.data?.detail === 'string') return err.response.data.detail;
  if (err instanceof Error && !isAxiosError(err)) return err.message;
  return 'Could not reach BaseWise. Try again.';
}
