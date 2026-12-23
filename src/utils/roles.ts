import type { AppRoute, UserRole } from '../types';

/** The first screen after login for each kind of account. */
export function homeRouteFor(role: UserRole | undefined): AppRoute {
  if (role === 'admin') return '/admin';
  if (role === 'buyer') return '/buyer';
  return '/dashboard';
}
