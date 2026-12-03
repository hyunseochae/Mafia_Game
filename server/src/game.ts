import { Server, Socket } from 'socket.io';
import { randomUUID, randomInt } from 'crypto';

export type Role = 'citizen' | 'mafia' | 'police' | 'doctor' | 'medium' | 'lover' | 'politician';
export type Phase =
  | 'lobby' | 'roles' | 'night' | 'morning' | 'day'
  | 'nominate' | 'defense' | 'final' | 'execution' | 'over';
type NightStep = 'mafia' | 'doctor' | 'police' | 'medium';
type Channel = 'all' | 'mafia' | 'ghost' | 'lover' | 'seance' | 'system' | 'private';

interface Settings {
  dayTime: number; nightTime: number; voteTime: number; defenseTime: number; finalTime: number;
  reveal: 'none' | 'mafia' | 'role';
  doctorSelfHeal: boolean;
  doctorNoRepeat: boolean;
  specialsKnow: boolean;
  mafiaCount: number;  // -1 = 자동
  policeCount: number;
  doctorCount: number;
  mediumCount: number;      // -1 = 자동, 0 = 없음, 1 = 있음
  politicianCount: number;
  loverCount: number;       // 커플 쌍 수 (1쌍 = 2명)
}

interface Player {
  id: string;            // 공개 ID
  token: string;         // 비공개 세션 토큰
  nick: string;
  socketId: string | null;
  connected: boolean;
  lastSeen: number;
  alive: boolean;
  role: Role | null;
  revealed: 'role' | 'mafia' | null;
  lastHealed: string | null;
  checked: Record<string, boolean>;   // 경찰 전용: 내가 조사한 사람 → 마피아 여부
  lastChat: number;
}

interface Msg {
  id: number; ts: number; channel: Channel;
  from?: string; fromId?: string; text: string;
  kind?: 'info' | 'death' | 'good' | 'warn' | 'private';
  to?: string;
}

interface Room {
  code: string;
  hostId: string;
  players: Player[];
  settings: Settings;
  phase: Phase;
  phaseEndsAt: number;
  timer: NodeJS.Timeout | null;
  day: number;
  chat: Msg[];
  seq: number;
  mafiaVotes: Map<string, string>;
  policeTargets: Map<string, string>;
  doctorTargets: Map<string, string>;
  seance: Map<string, string>;   // 영매 id → 이번 밤에 부른 유령 id
  nomVotes: Map<string, string | null>;
  nominee: string | null;
  finalVotes: Map<string, boolean>;
  skipVotes: Set<string>;
  extendVotes: Set<string>;
  extensions: number;
  winner: 'citizen' | 'mafia' | null;
  nightResult: 'killed' | 'saved' | 'quiet' | null;
  nightStep: NightStep | null;   // 밤에 지금 눈을 뜬 직업
  nightQueue: NightStep[];       // 아직 차례가 오지 않은 직업
  nightReady: Set<string>;       // 이번 차례에서 "다 골랐어요"를 누른 사람
  createdAt: number;
}

const MIN_PLAYERS = Number(process.env.MIN_PLAYERS) || 5;
const MAX_PLAYERS = 40;
const AFK_MS = 90_000;
const LOBBY_AFK_MS = 60_000;
const ROLE_KO: Record<Role, string> = {
  citizen: '시민', mafia: '마피아', police: '경찰', doctor: '의사', medium: '영매', lover: '커플', politician: '정치인',
};

const DEFAULTS: Settings = {
  dayTime: 120, nightTime: 30, voteTime: 30, defenseTime: 15, finalTime: 15,
  reveal: 'none', doctorSelfHeal: true, doctorNoRepeat: false, specialsKnow: false,
  mafiaCount: -1, policeCount: -1, doctorCount: -1,
  mediumCount: -1, politicianCount: -1, loverCount: -1,
};

export function autoCounts(n: number) {
  const mafia = n <= 5 ? 1 : n <= 8 ? 2 : n <= 12 ? 3 : n <= 16 ? 4 : n <= 22 ? 5 : n <= 26 ? 6 : n <= 30 ? 7 : n <= 35 ? 8 : 9;
  const special = n <= 14 ? 1 : n <= 24 ? 2 : n <= 30 ? 3 : 4;
  return { mafia, police: special, doctor: special, medium: n >= 8 ? 1 : 0, politician: n >= 10 ? 1 : 0, lover: n >= 12 ? 1 : 0 };
}

function plan(room: Room) {
  const n = room.players.length;
  const a = autoCounts(n);
  const s = room.settings;
  return {
    mafia: s.mafiaCount >= 1 ? s.mafiaCount : a.mafia,
    police: s.policeCount >= 0 ? s.policeCount : a.police,
    doctor: s.doctorCount >= 0 ? s.doctorCount : a.doctor,
    medium: s.mediumCount >= 0 ? s.mediumCount : a.medium,
    politician: s.politicianCount >= 0 ? s.politicianCount : a.politician,
    lover: s.loverCount >= 0 ? s.loverCount : a.lover,
  };
}

type Plan = ReturnType<typeof plan>;
function planTotal(pl: Plan) {
  return pl.mafia + pl.police + pl.doctor + pl.medium + pl.politician + pl.lover * 2;
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function registerGame(io: Server) {
  const rooms = new Map<string, Room>();
  const sessions = new Map<string, { code: string; pid: string }>();

  // ───────────────────────── 유틸 ─────────────────────────
  const findP = (room: Room, id: string | null | undefined) => room.players.find((p) => p.id === id);
  const aliveP = (room: Room) => room.players.filter((p) => p.alive);
  const sockOf = (p: Player) => (p.socketId ? io.sockets.sockets.get(p.socketId) : undefined);

  function genCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += chars[randomInt(chars.length)];
      if (!rooms.has(c)) return c;
    }
  }

  function cleanNick(v: unknown): string {
    return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 12);
  }

  // ───────────────────────── 채팅 ─────────────────────────
  function visible(p: Player, m: Msg): boolean {
    switch (m.channel) {
      case 'system': case 'all': return true;
      case 'mafia': return p.role === 'mafia';
      case 'ghost': return !p.alive;
      case 'seance': return m.to === p.id || m.fromId === p.id;
      case 'lover': return p.role === 'lover';
      case 'private': return m.to === p.id;
    }
  }

  function deliver(room: Room, m: Msg) {
    const c = room.code;
    if (m.channel === 'system' || m.channel === 'all') io.to(c).emit('chat', m);
    else if (m.channel === 'mafia') io.to(`${c}:mafia`).emit('chat', m);
    else if (m.channel === 'ghost') io.to(`${c}:ghost`).emit('chat', m);
    else if (m.channel === 'lover') io.to(`${c}:lover`).emit('chat', m);
    else {
      const ids = m.channel === 'seance' ? [m.to, m.fromId] : [m.to];
      for (const id of ids) {
        const p = findP(room, id);
        if (p?.socketId) io.to(p.socketId).emit('chat', m);
      }
    }
  }

  function addMsg(room: Room, m: Omit<Msg, 'id' | 'ts'>) {
    const msg: Msg = { ...m, id: ++room.seq, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 500) room.chat.shift();
    deliver(room, msg);
  }
  const sys = (room: Room, text: string, kind: Msg['kind'] = 'info') =>
    addMsg(room, { channel: 'system', text, kind });

  // 대기실 ↔ 게임을 오갈 때 전체 채팅은 이어 간다. 비밀 채널(마피아·연인·유령·교신·개인 통보)만 지운다.
  function keepPublicChat(room: Room) {
    room.chat = room.chat.filter((m) => m.channel === 'all' || m.channel === 'system');
  }

  function emitHistory(room: Room, p: Player) {
    if (p.socketId) io.to(p.socketId).emit('chat:history', room.chat.filter((m) => visible(p, m)));
  }

  function syncRooms(room: Room, p: Player) {
    const s = sockOf(p);
    if (!s) return;
    s.join(room.code);
    const inGame = room.phase !== 'lobby';
    const wantMafia = inGame && p.role === 'mafia';
    const wantGhost = inGame && !p.alive;
    const wantLover = inGame && p.role === 'lover';
    if (wantMafia) s.join(`${room.code}:mafia`); else s.leave(`${room.code}:mafia`);
    if (wantGhost) s.join(`${room.code}:ghost`); else s.leave(`${room.code}:ghost`);
    if (wantLover) s.join(`${room.code}:lover`); else s.leave(`${room.code}:lover`);
  }

  // 영매 교신 상대: 영매에게는 부른 유령, 유령에게는 자신을 부른 영매. 밤에만 이어진다.
  function seancePeer(room: Room, p: Player): Player | undefined {
    if (room.phase !== 'night' || room.nightStep !== 'medium') return undefined;
    if (p.alive) {
      if (p.role !== 'medium') return undefined;
      const g = findP(room, room.seance.get(p.id));
      return g && !g.alive ? g : undefined;
    }
    for (const [mid, gid] of room.seance) {
      const m = findP(room, mid);
      if (gid === p.id && m?.alive && m.role === 'medium') return m;
    }
    return undefined;
  }

  function writable(room: Room, p: Player): Channel[] {
    if (room.phase === 'lobby' || room.phase === 'over') return ['all'];
    if (!p.alive) return seancePeer(room, p) ? ['ghost', 'seance'] : ['ghost'];
    switch (room.phase) {
      case 'roles': return [];
      case 'night':
        return p.role === 'mafia' ? (room.nightStep === 'mafia' ? ['mafia'] : []) : p.role === 'lover' ? ['lover'] : seancePeer(room, p) ? ['seance'] : [];
      case 'defense': return room.nominee === p.id ? ['all'] : [];
      default: return ['all'];
    }
  }

  // ───────────────────────── 상태 뷰 (플레이어별) ─────────────────────────
  function canSeeRole(room: Room, p: Player, q: Player): boolean {
    if (!p.role || !q.role) return false;
    if (p.role === 'mafia' && q.role === 'mafia') return true;
    if (p.role === 'lover' && q.role === 'lover') return true;
    return room.settings.specialsKnow && p.role === q.role && (p.role === 'police' || p.role === 'doctor');
  }

  function view(room: Room, p: Player) {
    const over = room.phase === 'over';
    const players = room.players.map((q) => {
      const o: Record<string, unknown> = {
        id: q.id, nick: q.nick, alive: q.alive, connected: q.connected, host: q.id === room.hostId,
      };
      if (over || q.id === p.id || canSeeRole(room, p, q)) o.role = q.role;
      else if (q.revealed === 'role') o.role = q.role;
      else if (q.revealed === 'mafia') o.isMafia = q.role === 'mafia';
      if (!over && p.role === 'police' && q.id in p.checked) o.checked = p.checked[q.id];
      return o;
    });
    const night = room.phase === 'night' && p.alive;
    let myTarget: string | null = null;
    if (night) {
      if (p.role === 'mafia') myTarget = room.mafiaVotes.get(p.id) ?? null;
      else if (p.role === 'police') myTarget = room.policeTargets.get(p.id) ?? null;
      else if (p.role === 'doctor') myTarget = room.doctorTargets.get(p.id) ?? null;
      else if (p.role === 'medium') myTarget = seancePeer(room, p)?.id ?? null;
    }
    const aliveIds = new Set(aliveP(room).map((x) => x.id));
    const count = (s: Set<string>) => [...s].filter((id) => aliveIds.has(id)).length;
    return {
      now: Date.now(),
      code: room.code,
      me: p.id,
      hostId: room.hostId,
      phase: room.phase,
      phaseEndsAt: room.phaseEndsAt,
      day: room.day,
      settings: room.settings,
      players,
      myRole: p.role,
      alive: p.alive,
      myTarget,
      mafiaPicks: night && p.role === 'mafia' ? Object.fromEntries(room.mafiaVotes) : null,
      lastHealed: p.role === 'doctor' ? p.lastHealed : null,
      nominee: room.nominee,
      nomVotes: room.phase === 'nominate' ? Object.fromEntries(room.nomVotes) : null,
      myNom: room.nomVotes.has(p.id) ? (room.nomVotes.get(p.id) ?? '') : undefined,
      finalVoted: room.phase === 'final' ? [...room.finalVotes.keys()] : [],
      myFinal: room.finalVotes.get(p.id) ?? null,
      skipCount: count(room.skipVotes),
      extendCount: count(room.extendVotes),
      mySkip: room.skipVotes.has(p.id),
      myExtend: room.extendVotes.has(p.id),
      aliveCount: aliveIds.size,
      writable: writable(room, p),
      seanceWith: seancePeer(room, p)?.id ?? null,
      nightStep: room.phase === 'night' ? room.nightStep : null,
      nightSteps: nightSteps(room),
      nightReady: room.nightReady.has(p.id),
      nightReadyCount: night && p.role === room.nightStep ? [stepActors(room).filter((x) => room.nightReady.has(x.id)).length, stepActors(room).length] : null,
      winner: room.winner,
      nightResult: room.phase === 'morning' ? room.nightResult : null,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      plan: plan(room),
    };
  }

  const sendState = (room: Room, p: Player) => {
    if (p.socketId) io.to(p.socketId).emit('state', view(room, p));
  };
  const broadcast = (room: Room) => room.players.forEach((p) => sendState(room, p));

  // ───────────────────────── 타이머 / 페이즈 ─────────────────────────
  function clearTimer(room: Room) {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
  }

  function startPhase(room: Room, phase: Phase, secs: number) {
    clearTimer(room);
    room.phase = phase;
    room.phaseEndsAt = Date.now() + secs * 1000;
    room.timer = setTimeout(() => onPhaseEnd(room), secs * 1000);
    room.players.forEach((p) => syncRooms(room, p));
    broadcast(room);
  }

  function onPhaseEnd(room: Room) {
    room.timer = null;
    switch (room.phase) {
      case 'roles': return beginNight(room);
      case 'night': return nextNightStep(room);
      case 'morning': return beginDay(room);
      case 'day': return beginNominate(room);
      case 'nominate': return tallyNomination(room);
      case 'defense': return beginFinal(room);
      case 'final': return tallyFinal(room);
      case 'execution': return beginNight(room);
    }
  }

  function checkWin(room: Room): 'citizen' | 'mafia' | null {
    const alive = aliveP(room);
    const mafia = alive.filter((p) => p.role === 'mafia').length;
    const town = alive.length - mafia;
    if (mafia === 0) return 'citizen';
    if (mafia >= town) return 'mafia';
    return null;
  }

  function endGame(room: Room, winner: 'citizen' | 'mafia') {
    clearTimer(room);
    room.winner = winner;
    room.phase = 'over';
    room.phaseEndsAt = 0;
    sys(room, winner === 'citizen' ? '🎉 시민 팀의 승리입니다! 모든 마피아가 제거되었습니다.' : '😈 마피아 팀의 승리입니다!', 'good');
    room.players.forEach((p) => syncRooms(room, p));
    broadcast(room);
  }

  function revealText(room: Room, p: Player): string {
    const r = room.settings.reveal;
    if (r === 'role') return ` (직업: ${ROLE_KO[p.role ?? 'citizen']})`;
    if (r === 'mafia') return p.role === 'mafia' ? ' (마피아였습니다)' : ' (마피아가 아니었습니다)';
    return '';
  }

  function kill(room: Room, p: Player) {
    p.alive = false;
    p.revealed = room.settings.reveal === 'none' ? null : room.settings.reveal;
    syncRooms(room, p);
    emitHistory(room, p);
  }

  // ── 게임 시작
  function startGame(room: Room) {
    const n = room.players.length;
    const pl = plan(room);
    const roles: Role[] = [
      ...Array(pl.mafia).fill('mafia'),
      ...Array(pl.police).fill('police'),
      ...Array(pl.doctor).fill('doctor'),
      ...Array(pl.medium).fill('medium'),
      ...Array(pl.politician).fill('politician'),
      ...Array(pl.lover * 2).fill('lover'),
    ];
    while (roles.length < n) roles.push('citizen');
    const shuffled = shuffle(roles);
    room.players.forEach((p, i) => {
      p.role = shuffled[i];
      p.alive = true;
      p.revealed = null;
      p.lastHealed = null;
      p.checked = {};
    });
    room.day = 0;
    room.winner = null;
    room.nominee = null;
    keepPublicChat(room);
    room.players.forEach((p) => { syncRooms(room, p); emitHistory(room, p); });
    sys(room, '게임이 시작되었습니다. 자신의 직업을 확인하세요.', 'info');
    startPhase(room, 'roles', 15);
  }

  // ── 밤
  function beginNight(room: Room) {
    room.day += 1;
    room.mafiaVotes.clear();
    room.policeTargets.clear();
    room.doctorTargets.clear();
    room.seance.clear();
    room.nomVotes.clear();
    room.finalVotes.clear();
    room.nominee = null;
    room.nightResult = null;
    sys(room, `🌙 ${room.day}번째 밤이 되었습니다. 모두 눈을 감으세요.`, 'info');
    room.nightStep = null;
    room.nightQueue = nightSteps(room);
    nextNightStep(room);
  }

  // 밤은 직업별로 한 차례씩 진행한다. 해당 직업이 죽었어도 차례는 똑같이 흘러가 정체가 드러나지 않는다.
  // (영매 차례만 예외: 죽은 사람이 없다는 건 모두가 아는 사실이라 건너뛴다)
  function nightSteps(room: Room): NightStep[] {
    const pl = plan(room);
    const steps: NightStep[] = ['mafia'];
    if (pl.doctor > 0) steps.push('doctor');
    if (pl.police > 0) steps.push('police');
    if (pl.medium > 0 && room.players.some((p) => !p.alive)) steps.push('medium');
    return steps;
  }
  const STEP_KO: Record<NightStep, string> = { mafia: '마피아', doctor: '의사', police: '경찰', medium: '영매' };
  const STEP_DO: Record<NightStep, string> = {
    mafia: '🔪 마피아는 눈을 뜨세요. 제거할 사람을 고르세요.',
    doctor: '💉 의사는 눈을 뜨세요. 살릴 사람을 고르세요.',
    police: '🔍 경찰은 눈을 뜨세요. 조사할 사람을 고르세요.',
    medium: '🔮 영매는 눈을 뜨세요. 대화할 영혼을 부르세요.',
  };
  // 지금 차례인 직업의 살아 있는 사람들
  const stepActors = (room: Room) => room.players.filter((p) => p.alive && p.connected && p.role === room.nightStep);

  function nextNightStep(room: Room) {
    const prev = room.nightStep;
    room.nightReady.clear();
    const next = room.nightQueue.shift();
    if (!next) { room.nightStep = null; return resolveNight(room); }
    room.nightStep = next;
    sys(room, `${prev ? `${STEP_KO[prev]}는 눈을 감으세요. ` : ''}${STEP_DO[next]}`.replace('경찰는', '경찰은'), 'info');
    const t = room.settings.nightTime;
    // 마피아(상의)와 영매(대화)는 밤 시간 전체, 의사·경찰은 고르기만 하면 되니 절반
    let secs = next === 'mafia' || next === 'medium' ? t : Math.max(10, Math.round(t / 2));
    // 그 직업이 아무도 없으면(사망·이탈) 누군가 고르고 넘긴 것처럼 5~10초 뒤에 끝낸다.
    // 끝까지 기다리게 두면 "넘기는 사람이 없다 = 죽었다"가 들통난다.
    if (!stepActors(room).length) secs = Math.min(secs, 5 + randomInt(6));
    startPhase(room, 'night', secs);
  }

  function resolveNight(room: Room) {
    // 마피아 타겟 (다수결, 동률 시 랜덤)
    const tally = new Map<string, number>();
    for (const [voter, target] of room.mafiaVotes) {
      const v = findP(room, voter), t = findP(room, target);
      if (v?.alive && v.role === 'mafia' && t?.alive) tally.set(target, (tally.get(target) ?? 0) + 1);
    }
    let victim: Player | undefined;
    if (tally.size) {
      const max = Math.max(...tally.values());
      const top = [...tally.entries()].filter(([, c]) => c === max).map(([id]) => id);
      victim = findP(room, top[randomInt(top.length)]);
    }
    // 의사 보호
    const saved = new Set<string>();
    for (const [docId, target] of room.doctorTargets) {
      const d = findP(room, docId);
      if (d?.alive && d.role === 'doctor') { saved.add(target); d.lastHealed = target; }
    }
    // 경찰 조사 (개별 통보)
    for (const [polId, target] of room.policeTargets) {
      const pol = findP(room, polId), t = findP(room, target);
      if (!pol?.alive || pol.role !== 'police' || !t) continue;
      const isMafia = t.role === 'mafia';
      pol.checked[t.id] = isMafia;
      addMsg(room, {
        channel: 'private', to: pol.id, kind: 'private',
        text: `🔍 조사 결과: ${t.nick}님은 마피아가 ${isMafia ? '맞습니다.' : '아닙니다.'}`,
      });
    }
    // 사망 판정
    sys(room, '☀️ 아침이 밝았습니다.', 'info');
    // 커플: 한 명이 습격당하면 살아 있는 연인이 대신 죽는다
    const partner = victim?.role === 'lover'
      ? room.players.find((q) => q.role === 'lover' && q.id !== victim!.id && q.alive) : undefined;
    const dying = partner ?? victim;
    if (victim && dying && !saved.has(victim.id) && !saved.has(dying.id)) {
      room.nightResult = 'killed';
      kill(room, dying);
      sys(room, partner
        ? `밤사이 ${dying.nick}님이 연인을 대신해 마피아의 습격으로 사망했습니다.${revealText(room, dying)}`
        : `밤사이 ${dying.nick}님이 마피아의 습격으로 사망했습니다.${revealText(room, dying)}`, 'death');
    } else if (victim) {
      room.nightResult = 'saved';
      sys(room, '밤사이 의사의 활약으로 아무도 사망하지 않았습니다.', 'good');
    } else {
      room.nightResult = 'quiet';
      sys(room, '밤사이 아무 일도 일어나지 않았습니다.', 'info');
    }
    const w = checkWin(room);
    if (w) return endGame(room, w);
    startPhase(room, 'morning', 8);
  }

  // ── 낮
  function beginDay(room: Room) {
    room.skipVotes.clear();
    room.extendVotes.clear();
    room.extensions = 0;
    sys(room, '💬 낮 토론이 시작되었습니다. 마피아로 의심되는 사람에 대해 이야기하세요.', 'info');
    startPhase(room, 'day', room.settings.dayTime);
  }

  function beginNominate(room: Room) {
    room.nomVotes.clear();
    sys(room, '🗳️ 지목 투표가 시작되었습니다. 마피아로 의심되는 사람을 지목하세요.', 'info');
    startPhase(room, 'nominate', room.settings.voteTime);
  }

  const voteWeight = (p: Player) => (p.role === 'politician' ? 2 : 1);  // 정치인은 2표

  function tallyNomination(room: Room) {
    const tally = new Map<string, number>();
    for (const [voter, target] of room.nomVotes) {
      const v = findP(room, voter), t = target ? findP(room, target) : undefined;
      if (v?.alive && t?.alive) tally.set(t.id, (tally.get(t.id) ?? 0) + voteWeight(v));
    }
    if (!tally.size) {
      sys(room, '지목된 사람이 없어 처형 없이 밤이 됩니다.', 'info');
      return startPhase(room, 'execution', 4);
    }
    const max = Math.max(...tally.values());
    const top = [...tally.entries()].filter(([, c]) => c === max);
    if (top.length > 1) {
      sys(room, '동률이라 처형 없이 밤이 됩니다.', 'info');
      return startPhase(room, 'execution', 4);
    }
    room.nominee = top[0][0];
    const nominee = findP(room, room.nominee)!;
    sys(room, `⚖️ ${nominee.nick}님이 최다 득표(${max}표)로 재판대에 올랐습니다. 최후의 변론을 들어봅시다.`, 'warn');
    startPhase(room, 'defense', room.settings.defenseTime);
  }

  function beginFinal(room: Room) {
    room.finalVotes.clear();
    const nominee = findP(room, room.nominee);
    sys(room, `${nominee?.nick ?? ''}님의 처형 찬반 투표를 시작합니다.`, 'info');
    startPhase(room, 'final', room.settings.finalTime);
  }

  function tallyFinal(room: Room) {
    const nominee = findP(room, room.nominee);
    let agree = 0, disagree = 0;
    for (const [voter, v] of room.finalVotes) {
      const vp = findP(room, voter);
      if (!vp?.alive || vp.id === room.nominee) continue;
      if (v) agree += voteWeight(vp); else disagree += voteWeight(vp);
    }
    if (nominee?.alive && agree > disagree && nominee.role === 'politician') {
      nominee.revealed = 'role';
      sys(room, `찬성 ${agree} : 반대 ${disagree} — 하지만 ${nominee.nick}님은 정치인입니다! 정치인은 투표로 처형되지 않습니다.`, 'warn');
      room.nominee = null;
    } else if (nominee?.alive && agree > disagree) {
      kill(room, nominee);
      sys(room, `찬성 ${agree} : 반대 ${disagree} — ${nominee.nick}님이 처형되었습니다.${revealText(room, nominee)}`, 'death');
      const w = checkWin(room);
      room.nominee = null;
      if (w) return endGame(room, w);
    } else {
      sys(room, `찬성 ${agree} : 반대 ${disagree} — 처형이 부결되었습니다.`, 'info');
      room.nominee = null;
    }
    startPhase(room, 'execution', 5);
  }

  // 모두 투표했으면 시간 앞당기기
  function checkEarly(room: Room) {
    if (room.phase === 'nominate') {
      if (aliveP(room).every((p) => room.nomVotes.has(p.id))) { clearTimer(room); onPhaseEnd(room); }
    } else if (room.phase === 'final') {
      const voters = aliveP(room).filter((p) => p.id !== room.nominee);
      if (voters.every((p) => room.finalVotes.has(p.id))) { clearTimer(room); onPhaseEnd(room); }
    }
  }

  // 이탈 사망 후 처리
  function afterDeaths(room: Room) {
    if (room.phase === 'lobby' || room.phase === 'over') return;
    const w = checkWin(room);
    if (w) return endGame(room, w);
    if ((room.phase === 'defense' || room.phase === 'final') && !findP(room, room.nominee)?.alive) {
      room.nominee = null;
      sys(room, '재판대의 플레이어가 사라져 처형 없이 밤이 됩니다.', 'info');
      return startPhase(room, 'execution', 4);
    }
    broadcast(room);
    checkEarly(room);
  }

  function removePlayer(room: Room, p: Player) {
    room.players = room.players.filter((x) => x.id !== p.id);
    sessions.delete(p.token);
    const s = sockOf(p);
    if (s) {
      s.leave(room.code); s.leave(`${room.code}:mafia`); s.leave(`${room.code}:ghost`); s.leave(`${room.code}:lover`);
      s.data = {};
    }
    if (room.hostId === p.id) {
      const nh = room.players.find((x) => x.connected) ?? room.players[0];
      if (nh) room.hostId = nh.id;
    }
  }

  function destroyRoom(room: Room) {
    clearTimer(room);
    room.players.forEach((p) => sessions.delete(p.token));
    rooms.delete(room.code);
  }

  function resetToLobby(room: Room) {
    clearTimer(room);
    room.players.filter((p) => !p.connected).forEach((p) => removePlayer(room, p));
    room.players.forEach((p) => {
      p.alive = true; p.role = null; p.revealed = null; p.lastHealed = null; p.checked = {};
    });
    room.phase = 'lobby';
    room.phaseEndsAt = 0;
    room.day = 0;
    room.winner = null;
    room.nominee = null;
    keepPublicChat(room);
    room.players.forEach((p) => { syncRooms(room, p); emitHistory(room, p); });
    broadcast(room);
  }

  // ───────────────────────── 소켓 ─────────────────────────
  function attach(room: Room, p: Player, socket: Socket) {
    const old = p.socketId && p.socketId !== socket.id ? sockOf(p) : undefined;
    p.socketId = socket.id;
    p.connected = true;
    p.lastSeen = Date.now();
    socket.data = { code: room.code, pid: p.id };
    if (old) { old.data = {}; old.emit('session:replaced'); old.disconnect(true); }
    syncRooms(room, p);
    emitHistory(room, p);
    broadcast(room);
  }

  function ctx(socket: Socket): { room: Room; p: Player } | null {
    const { code, pid } = socket.data ?? {};
    const room = code ? rooms.get(code) : undefined;
    const p = room && findP(room, pid);
    return room && p ? { room, p } : null;
  }

  type Ack = (res: { ok: boolean; error?: string; token?: string; code?: string }) => void;
  const done = (cb: unknown, res: Parameters<Ack>[0]) => { if (typeof cb === 'function') (cb as Ack)(res); };

  function newPlayer(nick: string): Player {
    return {
      id: randomUUID().slice(0, 8), token: randomUUID(), nick, socketId: null,
      connected: false, lastSeen: Date.now(), alive: true, role: null,
      revealed: null, lastHealed: null, checked: {}, lastChat: 0,
    };
  }

  io.on('connection', (socket) => {
    socket.data = {};

    socket.on('room:create', (data: { nick?: string }, cb) => {
      if (ctx(socket)) return done(cb, { ok: false, error: '이미 방에 참가 중입니다.' });
      const nick = cleanNick(data?.nick);
      if (!nick) return done(cb, { ok: false, error: '닉네임을 입력하세요.' });
      const p = newPlayer(nick);
      const room: Room = {
        code: genCode(), hostId: p.id, players: [p], settings: { ...DEFAULTS },
        phase: 'lobby', phaseEndsAt: 0, timer: null, day: 0, chat: [], seq: 0,
        mafiaVotes: new Map(), policeTargets: new Map(), doctorTargets: new Map(), seance: new Map(),
        nomVotes: new Map(), nominee: null, finalVotes: new Map(),
        skipVotes: new Set(), extendVotes: new Set(), extensions: 0,
        winner: null, nightResult: null, nightStep: null, nightQueue: [], nightReady: new Set(), createdAt: Date.now(),
      };
      rooms.set(room.code, room);
      sessions.set(p.token, { code: room.code, pid: p.id });
      attach(room, p, socket);
      done(cb, { ok: true, token: p.token, code: room.code });
    });

    socket.on('room:join', (data: { nick?: string; code?: string }, cb) => {
      if (ctx(socket)) return done(cb, { ok: false, error: '이미 방에 참가 중입니다.' });
      const nick = cleanNick(data?.nick);
      const code = String(data?.code ?? '').trim().toUpperCase();
      if (!nick) return done(cb, { ok: false, error: '닉네임을 입력하세요.' });
      const room = rooms.get(code);
      if (!room) return done(cb, { ok: false, error: '존재하지 않는 방 코드입니다.' });
      if (room.phase !== 'lobby') return done(cb, { ok: false, error: '이미 게임이 진행 중인 방입니다.' });
      if (room.players.length >= MAX_PLAYERS) return done(cb, { ok: false, error: '방이 가득 찼습니다.' });
      if (room.players.some((x) => x.nick === nick)) return done(cb, { ok: false, error: '이미 사용 중인 닉네임입니다.' });
      const p = newPlayer(nick);
      room.players.push(p);
      sessions.set(p.token, { code: room.code, pid: p.id });
      attach(room, p, socket);
      sys(room, `${nick}님이 입장했습니다.`, 'info');
      done(cb, { ok: true, token: p.token, code: room.code });
    });

    socket.on('session:resume', (data: { token?: string }, cb) => {
      const s = sessions.get(String(data?.token ?? ''));
      const room = s && rooms.get(s.code);
      const p = room && findP(room, s!.pid);
      if (!room || !p) return done(cb, { ok: false, error: '세션이 만료되었습니다.' });
      attach(room, p, socket);
      done(cb, { ok: true, token: p.token, code: room.code });
    });

    socket.on('room:leave', () => {
      const c = ctx(socket);
      if (!c) return;
      const { room, p } = c;
      if (room.phase === 'lobby' || room.phase === 'over') {
        const nick = p.nick;
        removePlayer(room, p);
        if (!room.players.length) return destroyRoom(room);
        if (room.phase === 'lobby') sys(room, `${nick}님이 퇴장했습니다.`, 'info');
        broadcast(room);
      } else {
        if (p.alive) {
          kill(room, p);
          sys(room, `${p.nick}님이 게임을 떠나 사망 처리되었습니다.${revealText(room, p)}`, 'death');
        }
        p.connected = false;
        p.lastSeen = 0;
        sessions.delete(p.token);
        socket.data = {};
        afterDeaths(room);
      }
    });

    socket.on('room:settings', (data: Partial<Settings>, cb) => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'lobby' || c.room.hostId !== c.p.id) return done(cb, { ok: false, error: '권한이 없습니다.' });
      const s = c.room.settings;
      const d = data ?? {};
      s.dayTime = clamp(d.dayTime, 10, 300, s.dayTime);
      s.nightTime = clamp(d.nightTime, 10, 120, s.nightTime);
      s.voteTime = clamp(d.voteTime, 10, 120, s.voteTime);
      s.defenseTime = clamp(d.defenseTime, 5, 60, s.defenseTime);
      s.finalTime = clamp(d.finalTime, 5, 60, s.finalTime);
      s.reveal = d.reveal === 'mafia' || d.reveal === 'role' || d.reveal === 'none' ? d.reveal : s.reveal;
      s.doctorSelfHeal = typeof d.doctorSelfHeal === 'boolean' ? d.doctorSelfHeal : s.doctorSelfHeal;
      s.doctorNoRepeat = typeof d.doctorNoRepeat === 'boolean' ? d.doctorNoRepeat : s.doctorNoRepeat;
      s.specialsKnow = typeof d.specialsKnow === 'boolean' ? d.specialsKnow : s.specialsKnow;
      s.mafiaCount = clamp(d.mafiaCount, -1, 14, s.mafiaCount);
      s.policeCount = clamp(d.policeCount, -1, 10, s.policeCount);
      s.doctorCount = clamp(d.doctorCount, -1, 10, s.doctorCount);
      s.mediumCount = clamp(d.mediumCount, -1, 1, s.mediumCount);
      s.politicianCount = clamp(d.politicianCount, -1, 1, s.politicianCount);
      s.loverCount = clamp(d.loverCount, -1, 1, s.loverCount);
      broadcast(c.room);
      done(cb, { ok: true });
    });

    socket.on('game:start', (_d, cb) => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'lobby' || c.room.hostId !== c.p.id) return done(cb, { ok: false, error: '권한이 없습니다.' });
      const { room } = c;
      const n = room.players.length;
      if (n < MIN_PLAYERS) return done(cb, { ok: false, error: `최소 ${MIN_PLAYERS}명이 필요합니다.` });
      const pl = plan(room);
      if (planTotal(pl) > n) return done(cb, { ok: false, error: '직업 수가 참가 인원보다 많습니다.' });
      if (pl.mafia * 2 >= n) return done(cb, { ok: false, error: '마피아 수는 전체 인원의 절반 미만이어야 합니다.' });
      startGame(room);
      done(cb, { ok: true });
    });

    socket.on('game:lobby', () => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'over' || c.room.hostId !== c.p.id) return;
      resetToLobby(c.room);
    });

    socket.on('night:action', (data: { target?: string | null }, cb) => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'night' || !c.p.alive) return done(cb, { ok: false });
      const { room, p } = c;
      if (p.role !== room.nightStep) return done(cb, { ok: false, error: '아직 당신의 차례가 아닙니다.' });
      room.nightReady.delete(p.id);   // 대상을 바꾸면 "넘기기"는 다시 눌러야 한다
      if (p.role === 'medium') {
        // 영매: 죽은 사람 한 명을 불러 둘이서만 대화한다
        const prev = findP(room, room.seance.get(p.id));
        const t = data?.target == null ? undefined : findP(room, String(data.target));
        if (data?.target != null && (!t || t.alive || !t.connected)) return done(cb, { ok: false, error: '부를 수 없는 대상입니다.' });
        if (t) room.seance.set(p.id, t.id); else room.seance.delete(p.id);
        if (t && t.id !== prev?.id) {
          addMsg(room, { channel: 'private', to: t.id, kind: 'private', text: `🔮 영매 ${p.nick}님이 당신의 영혼을 불렀습니다. 교신 창에서 대화하세요.` });
          addMsg(room, { channel: 'private', to: p.id, kind: 'private', text: `🔮 ${t.nick}님의 영혼과 연결되었습니다. 교신 창에서 대화하세요.` });
        }
        if (prev && prev.id !== t?.id) {
          addMsg(room, { channel: 'private', to: prev.id, kind: 'private', text: '🔮 영매와의 연결이 끊어졌습니다.' });
          sendState(room, prev);
        }
        if (t) sendState(room, t);
        sendState(room, p);
        return done(cb, { ok: true });
      }
      const map = p.role === 'mafia' ? room.mafiaVotes : p.role === 'police' ? room.policeTargets
        : p.role === 'doctor' ? room.doctorTargets : null;
      if (!map) return done(cb, { ok: false });
      if (data?.target == null) {
        map.delete(p.id);
      } else {
        const t = findP(room, String(data.target));
        if (!t?.alive) return done(cb, { ok: false, error: '대상을 선택할 수 없습니다.' });
        if (p.role === 'police' && t.id === p.id) return done(cb, { ok: false, error: '자신을 조사할 수 없습니다.' });
        if (p.role === 'doctor') {
          if (t.id === p.id && !room.settings.doctorSelfHeal) return done(cb, { ok: false, error: '자가 치유가 허용되지 않습니다.' });
          if (room.settings.doctorNoRepeat && p.lastHealed === t.id) return done(cb, { ok: false, error: '연속으로 같은 사람을 치료할 수 없습니다.' });
        }
        map.set(p.id, t.id);
      }
      if (p.role === 'mafia') room.players.filter((x) => x.role === 'mafia').forEach((x) => sendState(room, x));
      else sendState(room, p);
      done(cb, { ok: true });
    });

    // 다 골랐으면 남은 시간을 기다리지 않고 다음 차례로 넘긴다 (그 직업 전원이 눌러야 넘어감)
    socket.on('night:ready', (_d, cb) => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'night' || !c.p.alive || c.p.role !== c.room.nightStep) return done(cb, { ok: false });
      const { room, p } = c;
      const chosen = p.role === 'mafia' ? room.mafiaVotes.has(p.id) : p.role === 'police' ? room.policeTargets.has(p.id)
        : p.role === 'doctor' ? room.doctorTargets.has(p.id) : true;
      if (!chosen) return done(cb, { ok: false, error: '먼저 대상을 고르세요.' });
      room.nightReady.add(p.id);
      done(cb, { ok: true });
      const actors = stepActors(room);
      if (actors.every((x) => room.nightReady.has(x.id))) { clearTimer(room); return nextNightStep(room); }
      actors.forEach((x) => sendState(room, x));
    });

    socket.on('vote:nominate', (data: { target?: string | null }) => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'nominate' || !c.p.alive) return;
      const { room, p } = c;
      if (data?.target == null) room.nomVotes.set(p.id, null);
      else {
        const t = findP(room, String(data.target));
        if (!t?.alive || t.id === p.id) return;
        room.nomVotes.set(p.id, t.id);
      }
      broadcast(room);
      checkEarly(room);
    });

    socket.on('vote:final', (data: { agree?: boolean }) => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'final' || !c.p.alive || c.room.nominee === c.p.id) return;
      c.room.finalVotes.set(c.p.id, !!data?.agree);
      broadcast(c.room);
      checkEarly(c.room);
    });

    socket.on('day:skip', () => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'day' || !c.p.alive) return;
      const { room, p } = c;
      if (room.skipVotes.has(p.id)) room.skipVotes.delete(p.id); else room.skipVotes.add(p.id);
      const cnt = [...room.skipVotes].filter((id) => findP(room, id)?.alive).length;
      if (cnt * 2 > aliveP(room).length) {
        sys(room, '과반수 동의로 토론을 마치고 투표로 넘어갑니다.', 'info');
        clearTimer(room);
        return onPhaseEnd(room);
      }
      broadcast(room);
    });

    socket.on('day:extend', () => {
      const c = ctx(socket);
      if (!c || c.room.phase !== 'day' || !c.p.alive) return;
      const { room, p } = c;
      if (room.extensions >= 3) return;
      if (room.extendVotes.has(p.id)) room.extendVotes.delete(p.id); else room.extendVotes.add(p.id);
      const cnt = [...room.extendVotes].filter((id) => findP(room, id)?.alive).length;
      if (cnt * 2 > aliveP(room).length) {
        room.extensions++;
        room.extendVotes.clear();
        room.phaseEndsAt += 30_000;
        clearTimer(room);
        room.timer = setTimeout(() => onPhaseEnd(room), Math.max(0, room.phaseEndsAt - Date.now()));
        sys(room, `과반수 동의로 토론 시간이 30초 연장되었습니다. (${room.extensions}/3)`, 'info');
      }
      broadcast(room);
    });

    socket.on('chat:send', (data: { channel?: string; text?: string }) => {
      const c = ctx(socket);
      if (!c) return;
      const { room, p } = c;
      const text = String(data?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const channel = data?.channel as Channel;
      if (!text || !writable(room, p).includes(channel)) return;
      const now = Date.now();
      if (now - p.lastChat < 400) return;
      p.lastChat = now;
      const to = channel === 'seance' ? seancePeer(room, p)?.id : undefined;
      addMsg(room, { channel, from: p.nick, fromId: p.id, text, ...(to ? { to } : {}) });
    });

    socket.on('disconnect', () => {
      const c = ctx(socket);
      if (!c || c.p.socketId !== socket.id) return;
      c.p.connected = false;
      c.p.lastSeen = Date.now();
      broadcast(c.room);
    });
  });

  // ───────────────────────── AFK / 정리 ─────────────────────────
  setInterval(() => {
    const now = Date.now();
    for (const room of [...rooms.values()]) {
      // 방장 위임
      const host = findP(room, room.hostId);
      if (!host || (!host.connected && now - host.lastSeen > 20_000)) {
        const nh = room.players.find((p) => p.connected);
        if (nh && nh.id !== room.hostId) { room.hostId = nh.id; broadcast(room); }
      }
      if (room.phase === 'lobby' || room.phase === 'over') {
        let changed = false;
        for (const p of room.players.filter((x) => !x.connected && now - x.lastSeen > LOBBY_AFK_MS)) {
          removePlayer(room, p); changed = true;
        }
        if (changed) broadcast(room);
      } else {
        let killed = false;
        for (const p of room.players) {
          if (p.alive && !p.connected && now - p.lastSeen > AFK_MS) {
            kill(room, p);
            sys(room, `${p.nick}님이 오랫동안 접속하지 않아 사망 처리되었습니다.${revealText(room, p)}`, 'death');
            killed = true;
          }
        }
        if (killed) afterDeaths(room);
      }
      const anyConn = room.players.some((p) => p.connected);
      const lastSeen = Math.max(0, ...room.players.map((p) => p.lastSeen));
      if (!room.players.length || (!anyConn && now - lastSeen > 10 * 60_000)) destroyRoom(room);
    }
  }, 5000);
}
