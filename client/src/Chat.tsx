import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { socket } from './socket';
import type { Channel, GameState, Msg } from './types';
import { playerColor } from './types';

type Dest = 'all' | 'mafia' | 'lover' | 'ghost' | 'seance';
const DEST_KO: Record<Dest, string> = { all: '전체', mafia: '🔪 마피아', lover: '💕 연인', ghost: '👻 유령', seance: '🔮 교신' };
const DEST_HINT: Record<Dest, string> = {
  all: '모두에게 보내는 중…',
  mafia: '마피아끼리만 보이는 채팅…',
  lover: '연인끼리만 보이는 채팅…',
  ghost: '유령끼리만 보이는 채팅…',
  seance: '영매와 영혼 둘만 보이는 채팅…',
};
const TAG: Partial<Record<Channel, string>> = { mafia: '마피아', lover: '연인', ghost: '유령', seance: '교신' };

export default function Chat({ s, chat }: { s: GameState; chat: Msg[] }) {
  const inGame = s.phase !== 'lobby' && s.phase !== 'over';

  // 보낼 수 있는 채널 목록. 죽으면 유령 채팅만 가능.
  const dests: Dest[] = [];
  if (inGame && !s.alive) { dests.push('ghost'); if (s.writable.includes('seance')) dests.push('seance'); }
  else {
    dests.push('all');
    if (inGame && s.myRole === 'mafia') dests.push('mafia');
    if (inGame && s.myRole === 'lover') dests.push('lover');
    if (inGame && s.myRole === 'medium') dests.push('seance');
  }

  // 보낼 채널은 자동으로 바뀌지 않는다. 버튼을 눌러야만 바뀐다.
  const [dest, setDest] = useState<Dest>('all');
  const cur: Dest = dests.includes(dest) ? dest : dests[0];
  const [text, setText] = useState('');

  const box = useRef<HTMLDivElement>(null);
  const prevHeight = useRef(0);   // 직전 렌더의 전체 높이 (새 메시지가 붙기 전)
  const [unread, setUnread] = useState(0);
  const lastId = chat.length ? chat[chat.length - 1].id : 0;
  const seen = useRef(lastId);

  const toBottom = () => {
    const el = box.current;
    if (el) { el.scrollTop = el.scrollHeight; prevHeight.current = el.scrollHeight; }
    setUnread(0);
  };
  const nearBottom = (el: HTMLDivElement, height: number) => height - el.scrollTop - el.clientHeight < 40;
  const onScroll = () => {
    const el = box.current;
    if (el && nearBottom(el, el.scrollHeight)) setUnread(0);
  };

  // 맨 아래를 보고 있을 때만 따라 내려간다. 위를 읽는 중이면 그대로 둔다.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fresh = chat.filter((m) => m.id > seen.current);
    seen.current = lastId;
    const wasAtBottom = nearBottom(el, prevHeight.current);
    if (wasAtBottom || fresh.some((m) => m.fromId === s.me)) toBottom();
    else { prevHeight.current = el.scrollHeight; if (fresh.length) setUnread((n) => n + fresh.length); }
  }, [lastId, chat.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { toBottom(); }, []);

  const canWrite = s.writable.includes(cur as Channel);
  const other = dests.find((d) => d !== cur && s.writable.includes(d as Channel));
  const send = () => {
    if (!text.trim() || !canWrite) return;
    socket.emit('chat:send', { channel: cur, text });
    setText('');
  };
  const placeholder = canWrite ? DEST_HINT[cur]
    : other ? `${DEST_KO[other]} 버튼을 눌러야 보낼 수 있어요`
    : cur === 'seance' ? (s.phase === 'night' ? '사망한 사람을 눌러 영혼을 부르세요' : '교신은 밤에만 할 수 있어요')
    : '지금은 채팅할 수 없습니다';

  return (
    <div className="chat card">
      <div className="msgs-wrap">
        <div className="msgs" ref={box} onScroll={onScroll}>
          {chat.map((m) =>
            m.channel === 'system' || m.channel === 'private' ? (
              <div key={m.id} className={`msg sys ${m.kind ?? 'info'}`}>{m.text}</div>
            ) : (
              <div key={m.id} className={`msg ch-${m.channel} ${m.fromId === s.me ? 'mine' : ''}`}>
                {TAG[m.channel] && <span className="ch-tag">{TAG[m.channel]}</span>}
                <b style={{ color: playerColor(s.players, m.fromId) }}>{m.from}</b> {m.text}
              </div>
            ),
          )}
        </div>
        {unread > 0 && <button className="new-msg" onClick={toBottom}>새 메시지 {unread}개 ↓</button>}
      </div>
      {dests.length > 1 && (
        <div className="dests">
          <span className="muted">보낼 곳</span>
          {dests.map((d) => (
            <button key={d} className={`tab d-${d} ${d === cur ? 'active' : ''} ${d !== cur && (d === 'seance' ? s.writable.includes('seance') : !canWrite && d === other) ? 'nudge' : ''}`} onClick={() => setDest(d)}>
              {DEST_KO[d]}
            </button>
          ))}
        </div>
      )}
      <div className={`chat-input to-${cur}`}>
        <input
          value={text} maxLength={200} disabled={!canWrite} placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
        />
        <button disabled={!canWrite} onClick={send}>전송</button>
      </div>
    </div>
  );
}
