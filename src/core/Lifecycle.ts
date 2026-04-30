/**
 * Lifecycle utilities.
 *
 * - LifecycleRegistry: collects every Disposable created during scene setup so
 *   one `disposeAll()` call on unmount nukes geometries, materials, render
 *   pipelines, and pools.
 * - VisibilityController: pauses/resumes the render loop when the tab loses
 *   focus, and discards accumulated delta on resume so playback doesn't jump.
 *
 * The registry is intentionally untyped (no T extends Disposable generic
 * leaking) — `register()` returns the input as-is so call sites stay clean:
 *
 *     const geom = registry.register(new BufferGeometry());
 */

export interface Disposable {
  dispose(): void;
}

export class LifecycleRegistry {
  private readonly items = new Set<Disposable>();
  private disposed = false;

  register<T extends Disposable>(item: T): T {
    if (this.disposed) {
      console.warn('[Lifecycle] register() called after dispose; disposing immediately');
      try {
        item.dispose();
      } catch (e) {
        console.error('[Lifecycle] late dispose failed', e);
      }
      return item;
    }
    this.items.add(item);
    return item;
  }

  unregister(item: Disposable): void {
    this.items.delete(item);
  }

  size(): number {
    return this.items.size;
  }

  disposeAll(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const item of this.items) {
      try {
        item.dispose();
      } catch (e) {
        console.error('[Lifecycle] dispose failed', e);
      }
    }
    this.items.clear();
  }
}

/**
 * Page Visibility API integration. When the tab is hidden, `paused` becomes
 * true; the consumer's animation loop should bail out without calling render.
 * On resume, the consumer should call `consumeResume()` to discard the
 * accumulated delta from its clock — otherwise dt jumps to (timeHidden) and
 * arcs/breathing snap.
 */
export class VisibilityController {
  private _paused = false;
  private _justResumed = false;
  private readonly handler: () => void;

  constructor(private readonly onChange?: (paused: boolean) => void) {
    this.handler = (): void => {
      const hidden = document.hidden;
      if (hidden && !this._paused) {
        this._paused = true;
        onChange?.(true);
      } else if (!hidden && this._paused) {
        this._paused = false;
        this._justResumed = true;
        this.onChange?.(false);
      }
    };
    document.addEventListener('visibilitychange', this.handler);
  }

  get paused(): boolean {
    return this._paused;
  }

  /**
   * Returns true exactly once after a resume. Use to discard accumulated
   * delta on the very next frame.
   */
  consumeResume(): boolean {
    if (this._justResumed) {
      this._justResumed = false;
      return true;
    }
    return false;
  }

  dispose(): void {
    document.removeEventListener('visibilitychange', this.handler);
  }
}
