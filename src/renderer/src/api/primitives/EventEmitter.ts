import type { DisposableLike, Event } from '../types';
import { Disposable } from './Disposable';

export class EventEmitter<T> implements DisposableLike {
  private readonly listeners = new Set<(e: T) => unknown>();

  readonly event: Event<T> = (listener) => {
    this.listeners.add(listener);
    return new Disposable(() => {
      this.listeners.delete(listener);
    });
  };

  fire(data: T): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(data);
      } catch {
        // Isolate listener failures
      }
    }
  }

  dispose(): void {
    this.listeners.clear();
  }
}
