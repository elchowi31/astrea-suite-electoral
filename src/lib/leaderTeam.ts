import type { Leader } from '../types';

export const LEADER_TEAM_ROLES = ['Líder', 'Coordinador'] as const;
export type LeaderTeamRole = typeof LEADER_TEAM_ROLES[number];

/** Las fichas anteriores no tienen rol: se tratan como líderes. */
export const leaderTeamRole = (leader: Pick<Leader, 'teamRole'>): LeaderTeamRole => leader.teamRole === 'Coordinador' ? 'Coordinador' : 'Líder';
export const isCoordinator = (leader: Pick<Leader, 'teamRole'>) => leaderTeamRole(leader) === 'Coordinador';

/** Coordinadores primero (por nombre) y luego líderes agrupados por su coordinador. */
export function sortLeaderTeam<T extends Leader>(rows: T[]): T[] {
  const coordinatorName = new Map(rows.filter(isCoordinator).map(row => [row.id, row.fullName]));
  const group = (row: T) => isCoordinator(row) ? 0 : coordinatorName.has(row.coordinatorId || '') ? 1 : 2;
  const compare = (a: string, b: string) => a.localeCompare(b, 'es');
  return [...rows].sort((a, b) => group(a) - group(b)
    || compare(isCoordinator(a) ? '' : coordinatorName.get(a.coordinatorId || '') || '', isCoordinator(b) ? '' : coordinatorName.get(b.coordinatorId || '') || '')
    || compare(a.fullName, b.fullName));
}

/** Líderes a cargo de cada coordinador, solo entre las fichas visibles. */
export function leadersByCoordinator(rows: Leader[]): Map<string, Leader[]> {
  const coordinators = new Set(rows.filter(isCoordinator).map(row => row.id));
  const result = new Map<string, Leader[]>();
  for (const row of rows) if (!isCoordinator(row) && row.coordinatorId && coordinators.has(row.coordinatorId)) result.set(row.coordinatorId, [...(result.get(row.coordinatorId) || []), row]);
  return result;
}

/** Un coordinador no puede depender de otro ni de sí mismo; un líder solo depende de un coordinador existente. */
export function validateLeaderTeam(leader: Pick<Leader, 'id' | 'teamRole' | 'coordinatorId'>, rows: Leader[]): string | null {
  if (!leader.coordinatorId) return null;
  if (isCoordinator(leader)) return 'Un coordinador no tiene coordinador a cargo. Deje ese campo vacío.';
  if (leader.coordinatorId === leader.id) return 'Una ficha no puede ser su propio coordinador.';
  const coordinator = rows.find(row => row.id === leader.coordinatorId);
  if (!coordinator || !isCoordinator(coordinator)) return 'Seleccione un coordinador registrado como «Coordinador».';
  return null;
}
