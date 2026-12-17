/** Combinaciones admitidas por el receptor y por las dos vistas de sorteos. */
export const drawPurposes = {
  employee_wellbeing_free: 'employee_reward_draw',
  community_free: 'community_reward_draw',
} as const;
export type DrawKind = keyof typeof drawPurposes;
export const isDrawKind = (value:unknown):value is DrawKind =>
  value === 'employee_wellbeing_free' || value === 'community_free';

export type Award = {
  prizeKey:string; entryKey:string; prize:string; position:number;
};
export type DrawResults = {
  revision:number;
  status:'confirmed' | 'cancelled';
  occurredAt:string;
  winners:Award[];
};
