import Scene, { sceneFor } from './Scene';
import { useEffect, useRef, useState } from 'react';
import { socket, getToken, setToken } from './socket';
import type { GameState, Msg } from './types';
import Landing from './Landing';
import Lobby from './Lobby';
import Game from './Game';

export default function App() {
  const [state, setState] = useState<GameState | null>(null);
  const [chat, setChat] = useState<Msg[]>([]);
  const [connected, setConnected] = useState(false);
  const [booting, setBooting] = useState(!!getToken());
  const [toast, setToast] = useState('');
  const offset = useRef(0);
  const toastTimer = useRef<number>(0);

  const notify = (t: string) => {
    setToast(t);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3000);
  };

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      const token = getToken();
      if (token) {
        socket.emit('session:resume', { token }, (res: { ok: boolean }) => {
          if (!res.ok) { setToken(null); setState(null); }
          setBooting(false);
        });
      } else setBooting(false);
    };
    const onDisconnect = () => setConnected(false);
    const onState = (s: GameState) => {
      offset.current = s.now - Date.now();
      setState(s);
    };
    const onChat = (m: Msg) => setChat((c) => [...c.slice(-399), m]);
    const onHistory = (h: Msg[]) => setChat(h);
    const onReplaced = () => { setToken(null); setState(null); notify('다른 곳에서 접속하여 연결이 종료되었습니다.'); };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state', onState);
    socket.on('chat', onChat);
    socket.on('chat:history', onHistory);
    socket.on('session:replaced', onReplaced);
    socket.connect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state', onState);
      socket.off('chat', onChat);
      socket.off('chat:history', onHistory);
      socket.off('session:replaced', onReplaced);
    };
  }, []);

  const leave = () => {
    socket.emit('room:leave');
    setToken(null);
    setState(null);
    setChat([]);
  };

  let body;
  if (booting) body = <div className="center-msg">연결 중… (서버가 깨어나는 데 최대 50초 걸릴 수 있습니다)</div>;
  else if (!state) body = <Landing connected={connected} notify={notify} />;
  else if (state.phase === 'lobby') body = <Lobby s={state} chat={chat} onLeave={leave} notify={notify} />;
  else body = <Game s={state} chat={chat} offset={offset} onLeave={leave} />;

  const sk = state ? sceneFor(state.phase, state.winner) : null;
  const night = sk === 'night';
  return (
    <div className={`app ${night ? 'night' : 'day'} ${sk ?? ''}`}>
      <Scene k={sk} phase={state?.phase} />
      {!connected && !booting && <div className="conn-banner">연결이 끊어졌습니다. 재접속 중…</div>}
      {body}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
