/** One visible selection. Closing or replacing it invalidates every late reply. */
export class PreviewRequestOwner {
  #revision = 0;
  #open = true;
  open() {
    this.#open = true;
    this.invalidate();
  }
  invalidate() {
    this.#revision++;
  }
  close() {
    this.#open = false;
    this.invalidate();
  }
  begin(): () => boolean {
    this.invalidate();
    return this.current();
  }
  current(): () => boolean {
    const revision = this.#revision;
    return () => this.#open && revision === this.#revision;
  }
}
