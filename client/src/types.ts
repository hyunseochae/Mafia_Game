export type Role = 'citizen' | 'mafia' | 'police' | 'doctor';
export type Phase =
  | 'lobby' | 'roles' | 'night' | 'morning' | 'day'
  | 'nominate' | 'defense' | 'final' | 'execution' | 'over';
export type Channel = 'all' | 'mafia' | 'ghost' | 'system' | 'private';

export interface Settings {
  dayTime: number; nightTime: number; voteTime: number; defenseTime: number; finalTime: number;
  reveal: 'none' | 'mafia' | 'role';
  doctorSelfHeal: boolean; doctorNoRepeat: boolean; specialsKnow: boolean;
  mafiaCount: number; policeCount: number; doctorCount: number;
}

export interface PlayerView {
  id: string; nick: string; alive: boolean; connected: boolean; host: boolean;
  role?: Role | null; isMafia?: boolean;
}

export interface GameState {
  now: number; code: string; me: string; hostId: string;
  phase: Phase; phaseEndsAt: number; day: number;
  settings: Settings; players: PlayerView[];
  myRole: Role | null; alive: boolean;
  myTarget: string | null; mafiaPicks: Record<string, string> | null; lastHealed: string | null;
  nominee: string | null; nomVotes: Record<string, string | null> | null; myNom?: string;
  finalVoted: string[]; myFinal: boolean | null;
  skipCount: number; extendCount: number; mySkip: boolean; myExtend: boolean; aliveCount: number;
  writable: Channel[]; winner: 'citizen' | 'mafia' | null;
  nightResult: 'killed' | 'saved' | 'quiet' | null;
  minPlayers: number; maxPlayers: number;
  plan: { mafia: number; police: number; doctor: number };
}

export interface Msg {
  id: number; ts: number; channel: Channel;
  from?: string; fromId?: string; text: string;
  kind?: 'info' | 'death' | 'good' | 'warn' | 'private';
}

export const ROLE_KO: Record<Role, string> = { citizen: '시민', mafia: '마피아', police: '경찰', doctor: '의사' };
export const ROLE_ICON: Record<Role, string> = { citizen: '👤', mafia: '🔪', police: '🔍', doctor: '💉' };
export const ROLE_DESC: Record<Role, string> = {
  citizen: '특수 능력은 없습니다. 토론과 투표로 마피아를 찾아내세요.',
  mafia: '밤마다 동료와 상의해 한 명을 제거하세요. 마피아 수가 시민 팀 수 이상이 되면 승리합니다.',
  police: '밤마다 한 명을 조사해 마피아인지 아닌지 확인할 수 있습니다.',
  doctor: '밤마다 한 명을 마피아의 공격으로부터 보호할 수 있습니다.',
};
export const PHASE_KO: Record<Phase, string> = {
  lobby: '대기실', roles: '직업 확인', night: '밤', morning: '아침 결과', day: '낮 토론',
  nominate: '지목 투표', defense: '최후의 변론', final: '찬반 투표', execution: '처형 결과', over: '게임 종료',
};
