import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, MutableRefObject } from 'react';
import { socket } from './socket';
import type { GameState, Msg, PlayerView } from './types';
import { PHASE_KO, ROLE_DESC, ROLE_ICON, ROLE_KO, playerColor } from './types';
import Chat from './Chat';

const NIGHT_STEPS = [
  { role: 'mafia' as const, icon: '🔪', title: '마피아', desc: '한 명을 골라 제거' },
  { role: 'doctor' as const, icon: '💉', title: '의사', desc: '한 명을 골라 보호' },
  { role: 'police' as const, icon: '🔍', title: '경찰', desc: '한 명을 골라 조사' },
];
const ROLE_ACTION: Record<string, string> = {
  mafia: '🔪 제거할 사람을 고르세요 (공격)',
  doctor: '💉 살릴 사람을 고르세요 (보호) — 마피아 지목이 아닙니다!',
  police: '🔍 조사할 사람을 고르세요 (마피아인지 확인)',
  medium: '🔮 대화할 영혼(사망한 사람)을 고르세요',
};

function NightFlow({ s }: { s: GameState }) {
  const steps = NIGHT_STEPS.filter((st) => s.plan[st.role] > 0);
  const mine = s.alive ? s.myRole : null;
  const done = s.myTarget != null;
  const peer = s.players.find((p) => p.id === s.seanceWith);
  const noGhost = mine === 'medium' && !s.players.some((p) => !p.alive && p.connected);
  return (
    <div className="card nightflow">
      <h2>🌙 밤의 진행</h2>
      <div className="nf-steps">
        {steps.map((st, i) => (
          <div key={st.role} className={`nf-step ${mine === st.role ? 'mine' : ''}`}>
            <div className="nf-icon">{st.icon}</div>
            <div><b>{i + 1}. {st.title}</b><br /><span>{st.desc}</span></div>
          </div>
        ))}
        <div className="nf-step"><div className="nf-icon">☀️</div><div><b>아침</b><br /><span>결과 발표</span></div></div>
      </div>
      <p className="muted nf-note">모든 직업이 동시에 선택하고, 시간이 끝나면 한꺼번에 결과가 발표됩니다.</p>
      {mine && ROLE_ACTION[mine] && !noGhost && (
        <div className={`nf-mine ${mine} ${done ? 'done' : ''}`}>
          {!done ? `👉 당신의 차례: ${ROLE_ACTION[mine]}`
            : mine === 'medium' ? `✅ ${peer?.nick ?? ''}님의 영혼과 연결됨 — 채팅의 "보낼 곳"에서 🔮 교신을 누르세요`
            : '✅ 선택 완료 — 바꾸려면 다른 사람을 누르세요'}
        </div>
      )}
      {noGhost && <div className="nf-mine wait">🔮 아직 부를 수 있는 영혼이 없습니다. 누군가 죽으면 밤에 그 사람과 대화할 수 있습니다.</div>}
      {!s.alive && peer && <div className="nf-mine wait talk">🔮 영매 {peer.nick}님이 당신을 불렀습니다. 채팅의 "보낼 곳"에서 🔮 교신을 누르세요.</div>}
      {mine === 'lover' && <div className="nf-mine wait talk">💕 밤 동안 연인과 둘만 대화할 수 있습니다. 채팅의 "보낼 곳"에서 💕 연인을 누르세요.</div>}
      {(!mine || mine === 'citizen' || mine === 'politician') && !(!s.alive && peer) && <div className="nf-mine wait">😴 당신은 밤에 할 일이 없습니다. 눈을 감고 기다리세요.</div>}
    </div>
  );
}

function MorningResult({ s }: { s: GameState }) {
  if (!s.nightResult) return null;
  const msg = {
    killed: ['🔪', '마피아의 습격!', '누군가 사망했습니다.', 'death'],
    saved: ['💉', '의사가 살려냈습니다!', '마피아의 공격이 있었지만 아무도 죽지 않았습니다.', 'good'],
    quiet: ['🕊️', '평화로운 밤', '아무 일도 일어나지 않았습니다.', 'info'],
  }[s.nightResult];
  return (
    <div className={`card morning-result ${msg[3]}`}>
      <div className="mr-icon">{msg[0]}</div>
      <h2>{msg[1]}</h2>
      <p>{msg[2]}</p>
    </div>
  );
}

const DAY_FLOW = ['💬 낮 토론', '🗳️ 지목', '🗣️ 변론', '⚖️ 찬반', '🌙 밤'];
function RoleGuide({ s }: { s: GameState }) {
  const role = s.myRole;
  if (!role) return null;
  const when: Record<string, string> = {
    citizen: '밤에는 할 일이 없습니다. 낮 토론·투표에 집중하세요.',
    mafia: '🌙 밤에 동료와 채팅으로 상의 후 제거 대상을 고릅니다.',
    doctor: '🌙 밤에 살리고 싶은 사람(자신 포함 가능)을 고릅니다. 마피아를 지목하는 게 아니라 "보호"입니다.',
    police: '🌙 밤에 조사할 사람을 고르면 아침에 나만 결과를 받습니다.',
    medium: '🌙 밤에 죽은 사람 한 명을 골라 그 영혼과 둘이서만 대화합니다. (유령 채팅 전체는 볼 수 없습니다)',
    lover: '연인이 밤에 습격당하면 내가 대신 죽습니다(반대도 마찬가지). 🌙 밤에는 연인과 둘만 채팅할 수 있습니다.',
    politician: '지목·찬반 투표에서 내 표는 2표로 계산되고, 투표로는 처형되지 않습니다. 밤에는 할 일이 없습니다.',
  };
  return (
    <div className="card guide">
      <h2>📖 게임 진행 안내</h2>
      <p><b>게임이 시작되면 바로 첫 번째 밤</b>이 시작됩니다. (낮 → 밤 순서로 반복)</p>
      <div className="guide-flow">
        {['🌙 밤: 마피아→의사→경찰 행동', '☀️ 아침: 결과 발표', ...DAY_FLOW.slice(0, 4)].map((t, i) => <span key={i} className="gf">{t}</span>)}
      </div>
      <p className="guide-me">{ROLE_ICON[role]} <b>{ROLE_KO[role]}</b> — {when[role]}</p>
      <p className="muted">낮에는 모두 토론 → 의심되는 사람 지목 → 변론 → 찬반 투표로 처형합니다.</p>
    </div>
  );
}

interface Props { s: GameState; chat: Msg[]; offset: MutableRefObject<number>; onLeave: () => void }

function useCountdown(endsAt: number, offset: MutableRefObject<number>) {
  const calc = () => (endsAt ? Math.max(0, Math.ceil((endsAt - (Date.now() + offset.current)) / 1000)) : 0);
  const [t, setT] = useState(calc);
  useEffect(() => {
    setT(calc());
    const id = setInterval(() => setT(calc()), 250);
    return () => clearInterval(id);
  }, [endsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return t;
}

export default function Game({ s, chat, offset, onLeave }: Props) {
  const left = useCountdown(s.phaseEndsAt, offset);
  const nominee = s.players.find((p) => p.id === s.nominee);
  const lastSys = [...chat].reverse().find((m) => m.channel === 'system');

  // 말풍선: 새로 도착한 채팅을 말한 사람 머리 위에 잠깐 띄운다
  const [bubbles, setBubbles] = useState<Record<string, { id: number; text: string; ch: string }>>({});
  const lastId = chat.length ? chat[chat.length - 1].id : 0;
  const seenMsg = useRef(lastId);
  useEffect(() => {
    const fresh = chat.filter((m) => m.id > seenMsg.current && m.fromId && m.channel !== 'system' && m.channel !== 'private');
    seenMsg.current = lastId;
    if (!fresh.length) return;
    setBubbles((b) => { const nb = { ...b }; fresh.forEach((m) => { nb[m.fromId!] = { id: m.id, text: m.text, ch: m.channel }; }); return nb; });
    const ids = new Set(fresh.map((m) => m.id));
    setTimeout(() => setBubbles((b) => Object.fromEntries(Object.entries(b).filter(([, v]) => !ids.has(v.id)))), 3000);
  }, [lastId]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = s.players.length;
  const meIdx = Math.max(0, s.players.findIndex((p) => p.id === s.me));
  // 17명부터는 안쪽·바깥쪽 두 줄로 엇갈려 앉힌다. 좁은 화면에서 25명 이상이면 카드 목록으로 바꾼다.
  const twoRings = n > 16;
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const asList = narrow && n >= 25;
  const sizeCls = twoRings ? (n <= 28 ? 'l' : 'xl') : n <= 8 ? 's' : 'm';

  // 자리 클릭으로 타겟팅이 가능한 모드
  const nightActor = s.phase === 'night' && s.alive && (s.myRole === 'mafia' || s.myRole === 'police' || s.myRole === 'doctor' || s.myRole === 'medium');
  const nominating = s.phase === 'nominate' && s.alive;
  const targeting = nightActor || nominating;

  const canTarget = (p: PlayerView): boolean => {
    if (!targeting) return false;
    if (nightActor && s.myRole === 'medium') return !p.alive && p.connected;
    if (!p.alive) return false;
    if (nominating) return p.id !== s.me;
    if (s.myRole === 'police') return p.id !== s.me;
    if (s.myRole === 'doctor') {
      if (p.id === s.me && !s.settings.doctorSelfHeal) return false;
      if (s.settings.doctorNoRepeat && s.lastHealed === p.id) return false;
    }
    return true;
  };

  const pick = (p: PlayerView) => {
    if (!canTarget(p)) return;
    if (nominating) socket.emit('vote:nominate', { target: s.myNom === p.id ? undefined : p.id });
    else socket.emit('night:action', { target: s.myTarget === p.id ? null : p.id });
  };

  // 득표 집계
  const nomCount: Record<string, number> = {};
  if (s.nomVotes) Object.values(s.nomVotes).forEach((t) => t && (nomCount[t] = (nomCount[t] ?? 0) + 1));
  const mafiaCount: Record<string, number> = {};
  if (s.mafiaPicks) Object.values(s.mafiaPicks).forEach((t) => (mafiaCount[t] = (mafiaCount[t] ?? 0) + 1));

  const roleLabel = (p: PlayerView) => {
    if (p.role) return `${ROLE_ICON[p.role]} ${ROLE_KO[p.role]}`;
    if (p.isMafia !== undefined) return p.isMafia ? '🔪 마피아' : '🙂 마피아 아님';
    return '';
  };

  const hint = (() => {
    if (!s.alive && s.phase !== 'over') return '👻 당신은 유령입니다. 유령 채팅으로만 대화할 수 있습니다.';
    switch (s.phase) {
      case 'roles': return '자신의 직업을 확인하세요.';
      case 'night':
        if (s.myRole === 'mafia') return '🔪 [마피아] 제거할 대상을 선택하세요. (마피아 채팅으로 상의)';
        if (s.myRole === 'police') return '🔍 [경찰] 조사할 대상을 선택하세요. (보호 아님, 조사입니다)';
        if (s.myRole === 'doctor') return '💉 [의사] 살릴(보호할) 대상을 선택하세요. 마피아 지목이 아닙니다!';
        if (s.myRole === 'medium') return '🔮 [영매] 사망한 사람을 눌러 그 영혼과 대화하세요.';
        if (s.myRole === 'lover') return '💕 [커플] 연인과 대화할 수 있는 시간입니다.';
        return '🌙 밤입니다. 조용히 기다리세요.';
      case 'day': return '토론 중입니다. 마피아를 찾아내세요.';
      case 'nominate': return '🗳️ 마피아로 의심되는 사람을 클릭해 지목하세요.';
      case 'defense': return nominee ? `${nominee.nick}님의 최후의 변론 시간입니다.` : '';
      case 'final': return nominee ? `${nominee.nick}님을 처형할까요?` : '';
      default: return '';
    }
  })();

  return (
    <div className="game">
      <header className="topbar">
        <div className="phase-info">
          <span className="phase-name">{s.day > 0 && s.phase !== 'over' ? `${s.day}일차 · ` : ''}{PHASE_KO[s.phase]}</span>
          {s.phase !== 'over' && <span className={`timer ${left <= 5 ? 'urgent' : ''}`}>{left}s</span>}
        </div>
        <div className="me-badge">
          {s.myRole && <>{ROLE_ICON[s.myRole]} {ROLE_KO[s.myRole]}</>} {!s.alive && '(사망)'}
        </div>
        <button className="small" onClick={() => confirm('정말 나가시겠습니까? 게임 중 나가면 사망 처리됩니다.') && onLeave()}>나가기</button>
      </header>

      <div className="game-grid">
        <main className="main-col">
          <div className={`announce ${lastSys?.kind ?? 'info'}`}>
            <span className="announce-tag">🎙️ 사회자</span> {lastSys?.text ?? ''}
          </div>

          {s.phase === 'roles' && s.myRole && (
            <div className="role-card card">
              <div className="role-icon">{ROLE_ICON[s.myRole]}</div>
              <h2>당신은 {ROLE_KO[s.myRole]}입니다</h2>
              <p>{ROLE_DESC[s.myRole]}</p>
              {s.myRole === 'mafia' && (
                <p className="allies">동료: {s.players.filter((p) => p.role === 'mafia' && p.id !== s.me).map((p) => p.nick).join(', ') || '없음'}</p>
              )}
              {s.myRole === 'lover' && (
                <p className="allies">연인: {s.players.filter((p) => p.role === 'lover' && p.id !== s.me).map((p) => p.nick).join(', ') || '없음'}</p>
              )}
            </div>
          )}

          {s.phase === 'roles' && <RoleGuide s={s} />}
          {s.phase === 'night' && <NightFlow s={s} />}
          {s.phase === 'morning' && <MorningResult s={s} />}

          {s.phase === 'over' && (
            <div className="card over-card">
              <h2>{s.winner === 'citizen' ? '🎉 시민 팀 승리!' : '😈 마피아 팀 승리!'}</h2>
              {s.hostId === s.me
                ? <button className="primary" onClick={() => socket.emit('game:lobby')}>대기실로 돌아가기</button>
                : <p className="muted">방장이 대기실로 돌아가기를 기다리는 중…</p>}
            </div>
          )}

          <div className="hint">{hint}</div>

          {asList ? (
            <div className="player-grid">
              {s.players.map((p) => {
                const sel = (nominating && s.myNom === p.id) || (nightActor && s.myTarget === p.id);
                const votes = s.phase === 'nominate' ? nomCount[p.id] : s.phase === 'night' ? mafiaCount[p.id] : 0;
                const cls = [
                  'pcard', p.alive ? '' : 'dead', p.id === s.me ? 'me' : '', canTarget(p) ? 'targetable' : '',
                  sel ? 'selected' : '', p.id === s.nominee ? 'nominee' : '',
                ].join(' ');
                return (
                  <div key={p.id} className={cls} onClick={() => pick(p)}>
                    <div className="pname" style={{ color: playerColor(s.players, p.id) }}>{p.host && '👑'}{p.nick}</div>
                    <div className="pbadges">
                      {!p.alive && <span className="badge dead">사망</span>}
                      {!p.connected && <span className="badge off">끊김</span>}
                      {roleLabel(p) && <span className={`badge role ${p.role === 'mafia' || p.isMafia ? 'bad' : ''}`}>{roleLabel(p)}</span>}
                      {!!votes && <span className="badge votes">🗳 {votes}</span>}
                      {s.phase === 'final' && s.finalVoted.includes(p.id) && <span className="badge ok">투표함</span>}
                      {p.id === s.nominee && <span className="badge warn">재판대</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
          <div className={`table-wrap n-${sizeCls} ${twoRings ? 'two' : ''}`}>
            <div className="table-top">
              <div className="tt-phase">{PHASE_KO[s.phase]}</div>
              {s.phase !== 'over' && <div className={`tt-timer ${left <= 5 ? 'urgent' : ''}`}>{left}</div>}
              <div className="tt-alive">생존 {s.aliveCount}명</div>
            </div>
            {s.players.map((p, i) => {
              const sel = (nominating && s.myNom === p.id) || (nightActor && s.myTarget === p.id);
              const votes = s.phase === 'nominate' ? nomCount[p.id] : s.phase === 'night' ? mafiaCount[p.id] : 0;
              // 내 자리가 항상 테이블 아래쪽 가운데에 오도록 돌려 앉힌다
              const k = (i - meIdx + n) % n;
              const ang = Math.PI / 2 + (k / n) * Math.PI * 2;
              const inner = twoRings && k % 2 === 1;
              const x = 50 + (twoRings ? (inner ? 33 : 46) : 43) * Math.cos(ang);
              const y = 50 + (twoRings ? (inner ? 28 : 43) : 39) * Math.sin(ang);
              const bub = bubbles[p.id];
              const cls = [
                'seat', p.alive ? '' : 'dead', p.id === s.me ? 'me' : '', canTarget(p) ? 'targetable' : '',
                sel ? 'selected' : '', p.id === s.nominee ? 'nominee' : '', bub ? 'talking' : '',
              ].join(' ');
              return (
                <div key={p.id} className={cls} style={{ left: `${x}%`, top: `${y}%`, '--pc': playerColor(s.players, p.id) } as CSSProperties} onClick={() => pick(p)}>
                  {bub && <div key={bub.id} className={`bubble ch-${bub.ch} ${x < 28 ? 'edge-l' : x > 72 ? 'edge-r' : ''}`}>{bub.text}</div>}
                  <svg className="avatar" viewBox="0 0 48 48" aria-hidden="true">
                    <path d="M5 47c0-11 8-17 19-17s19 6 19 17z" />
                    <circle cx="24" cy="16" r="10" />
                  </svg>
                  {!p.alive && <span className="skull">👻</span>}
                  <div className="pname">{p.host && '👑'}{p.nick}</div>
                  <div className="pbadges">
                    {!p.connected && <span className="badge off">끊김</span>}
                    {roleLabel(p) && <span className={`badge role ${p.role === 'mafia' || p.isMafia ? 'bad' : ''}`}>{roleLabel(p)}</span>}
                    {!!votes && <span className="badge votes">🗳 {votes}</span>}
                    {s.phase === 'final' && s.finalVoted.includes(p.id) && <span className="badge ok">투표함</span>}
                    {p.id === s.nominee && <span className="badge warn">재판대</span>}
                  </div>
                </div>
              );
            })}
          </div>
          )}

          {s.phase === 'nominate' && s.alive && (
            <div className="actions">
              <button onClick={() => socket.emit('vote:nominate', { target: null })} className={s.myNom === '' ? 'on' : ''}>
                기권
              </button>
            </div>
          )}

          {s.phase === 'final' && s.alive && s.nominee !== s.me && (
            <div className="actions">
              <button className={s.myFinal === true ? 'on danger' : 'danger'} onClick={() => socket.emit('vote:final', { agree: true })}>처형 찬성</button>
              <button className={s.myFinal === false ? 'on' : ''} onClick={() => socket.emit('vote:final', { agree: false })}>반대</button>
            </div>
          )}
          {s.phase === 'final' && s.nominee === s.me && <div className="hint">당신의 운명이 결정되는 중입니다…</div>}

          {s.phase === 'day' && s.alive && (
            <div className="actions">
              <button className={s.mySkip ? 'on' : ''} onClick={() => socket.emit('day:skip')}>
                투표로 넘기기 ({s.skipCount}/{Math.floor(s.aliveCount / 2) + 1})
              </button>
              <button className={s.myExtend ? 'on' : ''} onClick={() => socket.emit('day:extend')}>
                +30초 연장 ({s.extendCount}/{Math.floor(s.aliveCount / 2) + 1})
              </button>
            </div>
          )}
        </main>

        <Chat s={s} chat={chat} />
      </div>
    </div>
  );
}
