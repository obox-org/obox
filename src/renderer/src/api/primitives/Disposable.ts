import type { DisposableLike } from '../types';

export class Disposable implements DisposableLike {
  private disposed = false;

  constructor(private readonly callOnDispose: () => void) {}

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.callOnDispose();
  }

  static from(...disposables: Array<{ dispose(): unknown }>): Disposable {
    return new Disposable(() => {
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          // Isolate disposal errors
        }
      }
    });
  }
}
