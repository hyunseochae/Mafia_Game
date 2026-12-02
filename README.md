# 온라인 마피아 (자동 사회자, 최대 30명)

명세: [30.md](./30.md)

## 구조
- `server/` — Express + Socket.IO + TypeScript (상태 머신 = 자동 사회자, `src/game.ts`)
- `client/` — React + Vite + TypeScript
- 프로덕션에서는 Express 하나가 `client/dist`를 함께 서빙 (단일 Web Service)

## 로컬 개발
```bash
npm run build           # 의존성 설치 + client/server 빌드
npm start               # http://localhost:3000

# 개발 모드 (터미널 2개)
npm run dev:server      # :3000 (tsx watch)
npm run dev:client      # :5173 (Vite, /socket.io 프록시)
```
혼자 테스트하려면 `MIN_PLAYERS=2` 환경변수로 최소 인원을 낮출 수 있습니다 (기본 5).
세션 토큰은 탭별 `sessionStorage`에 저장되므로, 탭을 여러 개 열어 여러 명처럼 접속할 수 있습니다.

## Render 배포
1. GitHub에 push
2. Render → New → Blueprint → 리포지토리 선택 (`render.yaml` 자동 인식)
3. 헬스체크 `/health`, 포트는 `PORT` 환경변수 사용

> Free 플랜은 15분 무트래픽 시 슬립되며, 인메모리 방 데이터가 초기화됩니다.
