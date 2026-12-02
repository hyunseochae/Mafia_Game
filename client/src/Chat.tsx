import { useEffect, useRef, useState } from 'react';
import { socket } from './socket';
import type { Channel, GameState, Msg } from './types';

type Tab = 'all' | 'mafia' | 'ghost';
const TAB_KO: Record<Tab, string> = { all: '전체', mafia: '🔪 마피아', ghost: '👻 유령' };

export default function Chat({ s, chat }: { s: GameState; chat: Msg[] }) {
  const tabs: Tab[] = ['all'];
  if (s.myRole === 'mafia' && s.phase !== 'lobby') tabs.push('mafia');
  if (!s.alive && s.phase !== 'lobby') tabs.push('ghost');

  const [tab, setTab] = useState<Tab>('all');
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);

  // 페이즈/사망 전환 시 탭 자동 전환
  useEffect(() => {
    if (s.phase === 'night' && s.myRole === 'mafia' && s.alive) setTab('mafia');
    else if (!s.alive && s.phase !== 'lobby') setTab('ghost');
    else setTab('all');
  }, [s.phase, s.alive, s.myRole]);

  const cur: Tab = tabs.includes(tab) ? tab : 'all';
  const msgs = chat.filter((m) =>
    cur === 'all' ? m.channel === 'all' || m.channel === 'system' || m.channel === 'private' : m.channel === cur);

  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs.length, cur]);

  const canWrite = s.writable.includes(cur as Channel);
  const send = () => {
    if (!text.trim() || !canWrite) return;
    socket.emit('chat:send', { channel: cur, text });
    setText('');
  };

  return (
    <div className="chat card">
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t} className={t === cur ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{TAB_KO[t]}</button>
        ))}
      </div>
      <div className="msgs" ref={box}>
        {msgs.map((m) =>
          m.channel === 'system' || m.channel === 'private' ? (
            <div key={m.id} className={`msg sys ${m.kind ?? 'info'}`}>{m.text}</div>
          ) : (
            <div key={m.id} className={`msg ${m.fromId === s.me ? 'mine' : ''}`}>
              <b>{m.from}</b> {m.text}
            </div>
          ),
        )}
      </div>
      <div className="chat-input">
        <input
          value={text} maxLength={200} disabled={!canWrite}
          placeholder={canWrite ? '메시지 입력…' : '지금은 채팅할 수 없습니다'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <button disabled={!canWrite} onClick={send}>전송</button>
      </div>
    </div>
  );
}
