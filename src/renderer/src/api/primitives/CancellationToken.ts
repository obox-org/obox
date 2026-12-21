import type { CancellationToken, DisposableLike } from '../types';
import { EventEmitter } from './EventEmitter';

export class CancellationTokenSource implements DisposableLike {
  private cancelled = false;
  private readonly emitter = new EventEmitter<void>();

  readonly token: CancellationToken;

  constructor() {
    this.token = {
      get isCancellationRequested() {
        return false;
      },
      onCancellationRequested: this.emitter.event,
    };
    Object.defineProperty(this.token, 'isCancellationRequested', {
      get: () => this.cancelled,
      enumerable: true,
    });
  }

  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    this.emitter.fire();
  }

  dispose(): void {
    this.emitter.dispose();
  }
}
