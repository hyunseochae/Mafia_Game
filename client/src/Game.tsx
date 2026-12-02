import { useEffect, useState } from 'react';
import type { MutableRefObject } from 'react';
import { socket } from './socket';
import type { GameState, Msg, PlayerView } from './types';
import { PHASE_KO, ROLE_DESC, ROLE_ICON, ROLE_KO } from './types';
import Chat from './Chat';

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

  // 카드 클릭으로 타겟팅이 가능한 모드
  const nightActor = s.phase === 'night' && s.alive && (s.myRole === 'mafia' || s.myRole === 'police' || s.myRole === 'doctor');
  const nominating = s.phase === 'nominate' && s.alive;
  const targeting = nightActor || nominating;

  const canTarget = (p: PlayerView): boolean => {
    if (!targeting || !p.alive) return false;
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
        if (s.myRole === 'mafia') return '🔪 제거할 대상을 선택하세요. (마피아 채팅으로 상의)';
        if (s.myRole === 'police') return '🔍 조사할 대상을 선택하세요.';
        if (s.myRole === 'doctor') return '💉 보호할 대상을 선택하세요.';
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
            </div>
          )}

          {s.phase === 'over' && (
            <div className="card over-card">
              <h2>{s.winner === 'citizen' ? '🎉 시민 팀 승리!' : '😈 마피아 팀 승리!'}</h2>
              {s.hostId === s.me
                ? <button className="primary" onClick={() => socket.emit('game:lobby')}>대기실로 돌아가기</button>
                : <p className="muted">방장이 대기실로 돌아가기를 기다리는 중…</p>}
            </div>
          )}

          <div className="hint">{hint}</div>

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
                  <div className="pname">{p.host && '👑'}{p.nick}</div>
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
