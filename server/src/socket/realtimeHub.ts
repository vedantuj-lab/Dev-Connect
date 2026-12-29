import { EventEmitter } from 'node:events';
import type { PersistedNotificationRecord } from '../../../shared/src/types.ts';

export interface NotificationReadEvent {
  recipientId: string;
  id: string;
  unreadCount: number;
}

export interface NotificationsReadAllEvent {
  recipientId: string;
  unreadCount: number;
}

export class RealtimeNotificationHub {
  private readonly emitter = new EventEmitter();

  emitNotificationCreated(notification: PersistedNotificationRecord): void {
    this.emitter.emit('notification:created', notification);
  }

  emitNotificationRead(payload: NotificationReadEvent): void {
    this.emitter.emit('notification:read', payload);
  }

  emitNotificationsReadAll(payload: NotificationsReadAllEvent): void {
    this.emitter.emit('notification:read_all', payload);
  }

  onNotificationCreated(listener: (notification: PersistedNotificationRecord) => void): () => void {
    this.emitter.on('notification:created', listener);
    return () => this.emitter.off('notification:created', listener);
  }

  onNotificationRead(listener: (payload: NotificationReadEvent) => void): () => void {
    this.emitter.on('notification:read', listener);
    return () => this.emitter.off('notification:read', listener);
  }

  onNotificationsReadAll(listener: (payload: NotificationsReadAllEvent) => void): () => void {
    this.emitter.on('notification:read_all', listener);
    return () => this.emitter.off('notification:read_all', listener);
  }
}

export function createRealtimeNotificationHub(): RealtimeNotificationHub {
  return new RealtimeNotificationHub();
}
