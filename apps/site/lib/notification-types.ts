export interface GameNotification {
  id: string;
  gameId: string;
  title: string;
  kind: 'ready' | 'rejected' | 'failed' | 'removed';
  createdAt: string;
  read: boolean;
}
export interface NotificationSnapshot {
  userKey: string;
  cursor: string;
  unread: number;
  items: GameNotification[];
}
export function notificationMessage(kind: GameNotification['kind']) {
  return {
    ready: 'Your game is ready to play',
    rejected: 'Your game did not pass the content check',
    failed: 'Your game could not be finished',
    removed: 'Game removed from sharing',
  }[kind];
}
