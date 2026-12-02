import { io } from 'socket.io-client';

export const socket = io(window.location.origin, {
  transports: ['websocket', 'polling'],
  autoConnect: false,
  reconnectionDelayMax: 3000,
});

const KEY = 'mafia-token';
export const getToken = () => sessionStorage.getItem(KEY);
export const setToken = (t: string | null) => (t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY));
