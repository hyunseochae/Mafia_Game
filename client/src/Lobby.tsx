import { socket } from './socket';
import type { GameState, Settings } from './types';
import Chat from './Chat';
import type { Msg } from './types';

interface Props { s: GameState; chat: Msg[]; onLeave: () => void; notify: (t: string) => void }

export default function Lobby({ s, chat, onLeave, notify }: Props) {
  const isHost = s.hostId === s.me;
  const st = s.settings;
  const n = s.players.length;

  const set = (patch: Partial<Settings>) => socket.emit('room:settings', patch);
  const num = (k: keyof Settings, label: string, min: number, max: number) => (
    <label className="row">
      <span>{label}</span>
      <input type="number" min={min} max={max} step={10} disabled={!isHost} value={st[k] as number}
        onChange={(e) => set({ [k]: Number(e.target.value) })} />
    </label>
  );
  const count = (k: 'mafiaCount' | 'policeCount' | 'doctorCount', label: string, auto: number, min: number) => (
    <label className="row">
      <span>{label}</span>
      <select disabled={!isHost} value={st[k]} onChange={(e) => set({ [k]: Number(e.target.value) })}>
        <option value={-1}>자동 ({auto}명)</option>
        {Array.from({ length: 12 - min }, (_, i) => i + min).map((v) => <option key={v} value={v}>{v}명</option>)}
      </select>
    </label>
  );
  const opt = (k: 'mediumCount' | 'politicianCount' | 'loverCount', label: string, auto: number, unit: string) => (
    <label className="row">
      <span>{label}</span>
      <select disabled={!isHost} value={st[k]} onChange={(e) => set({ [k]: Number(e.target.value) })}>
        <option value={-1}>자동 ({auto ? `1${unit}` : '없음'})</option>
        <option value={0}>없음</option>
        <option value={1}>1{unit}</option>
      </select>
    </label>
  );
  const specials = s.plan.mafia + s.plan.police + s.plan.doctor + s.plan.medium + s.plan.politician + s.plan.lover * 2;
  const toggle = (k: 'doctorSelfHeal' | 'doctorNoRepeat' | 'specialsKnow', label: string) => (
    <label className="row">
      <span>{label}</span>
      <input type="checkbox" disabled={!isHost} checked={st[k]} onChange={(e) => set({ [k]: e.target.checked })} />
    </label>
  );

  const start = () =>
    socket.emit('game:start', {}, (r: { ok: boolean; error?: string }) => !r.ok && notify(r.error ?? '시작할 수 없습니다.'));

  return (
    <div className="lobby">
      <header className="topbar">
        <div>방 코드 <span className="room-code">{s.code}</span>
          <button className="small" onClick={() => navigator.clipboard?.writeText(s.code).then(() => notify('코드를 복사했습니다.'))}>복사</button>
        </div>
        <button className="small" onClick={onLeave}>나가기</button>
      </header>

      <div className="lobby-grid">
        <section className="card">
          <h2>참가자 ({n}/{s.maxPlayers})</h2>
          <div className="plist">
            {s.players.map((p) => (
              <div key={p.id} className={`pchip ${p.connected ? '' : 'off'}`}>
                {p.host && '👑 '}{p.nick}{p.id === s.me && ' (나)'}{!p.connected && ' 💤'}
              </div>
            ))}
          </div>
          <p className="muted">
            직업 배분 예상: 마피아 {s.plan.mafia} · 경찰 {s.plan.police} · 의사 {s.plan.doctor}
            {s.plan.medium > 0 && ` · 영매 ${s.plan.medium}`}{s.plan.politician > 0 && ` · 정치인 ${s.plan.politician}`}
            {s.plan.lover > 0 && ` · 커플 ${s.plan.lover * 2}`} · 시민 {Math.max(0, n - specials)}
          </p>
          {isHost ? (
            <button className="primary" disabled={n < s.minPlayers} onClick={start}>
              {n < s.minPlayers ? `게임 시작 (최소 ${s.minPlayers}명 필요)` : '게임 시작'}
            </button>
          ) : (
            <p className="muted">방장이 게임을 시작하기를 기다리는 중…</p>
          )}
        </section>

        <section className="card settings">
          <h2>게임 설정 {!isHost && <small className="muted">(방장만 변경)</small>}</h2>
          {num('dayTime', '낮 토론 시간(초)', 10, 300)}
          {num('nightTime', '밤 차례당 시간(초)', 10, 120)}
          {num('voteTime', '투표 시간(초)', 10, 120)}
          {num('defenseTime', '최후 변론(초)', 5, 60)}
          {num('finalTime', '찬반 투표(초)', 5, 60)}
          <label className="row">
            <span>사망 시 정체 공개</span>
            <select disabled={!isHost} value={st.reveal} onChange={(e) => set({ reveal: e.target.value as Settings['reveal'] })}>
              <option value="none">비공개</option>
              <option value="mafia">마피아 여부만</option>
              <option value="role">직업 공개</option>
            </select>
          </label>
          {count('mafiaCount', '마피아 수', s.plan.mafia, 1)}
          {count('policeCount', '경찰 수', s.plan.police, 0)}
          {count('doctorCount', '의사 수', s.plan.doctor, 0)}
          {opt('mediumCount', '🔮 영매', s.plan.medium, '명')}
          {opt('politicianCount', '🎩 정치인', s.plan.politician, '명')}
          {opt('loverCount', '💕 커플', s.plan.lover, '쌍')}
          {toggle('doctorSelfHeal', '의사 자가 치유 허용')}
          {toggle('doctorNoRepeat', '의사 연속 같은 대상 금지')}
          {toggle('specialsKnow', '같은 직업(경찰/의사)끼리 서로 알림')}
        </section>

        <Chat s={s} chat={chat} />
      </div>
    </div>
  );
}
