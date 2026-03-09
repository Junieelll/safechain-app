// utils/suspensionEvents.ts
import EventEmitter from 'eventemitter3';

export type ForcedLogoutPayload = {
  code: 'TOKEN_INVALIDATED' | 'ACCOUNT_SUSPENDED' | 'UNAUTHORIZED';
  message: string;
  reason: string | null;
  suspended_until: string | null;
};

const emitter = new EventEmitter();

export const suspensionEventEmitter = {
  emit: (event: 'forcedLogout', payload: ForcedLogoutPayload): void => {
    emitter.emit(event, payload);
  },
  on: (event: 'forcedLogout', handler: (payload: ForcedLogoutPayload) => void): void => {
    emitter.on(event, handler);
  },
  off: (event: 'forcedLogout', handler: (payload: ForcedLogoutPayload) => void): void => {
    emitter.off(event, handler);
  },
};