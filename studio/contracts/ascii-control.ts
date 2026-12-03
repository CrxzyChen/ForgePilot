/** Match exactly ASCII C0 controls, optionally DEL; not Unicode C1 controls. */
export function hasAsciiControl(text: string, includeDelete = false): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 || (includeDelete && code === 127)) return true;
  }
  return false;
}
