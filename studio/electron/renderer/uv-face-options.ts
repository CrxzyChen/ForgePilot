/** Keep the current semantic target visible even outside the bounded search page. */
export function uvFaceOptions<T extends { id: string }>(
  faces: readonly T[],
  search: string,
  selected: string,
): T[] {
  const page = faces.filter((face) => face.id.includes(search)).slice(0, 100);
  const current = faces.find((face) => face.id === selected);
  return current && !page.some((face) => face.id === selected)
    ? [current, ...page]
    : page;
}
