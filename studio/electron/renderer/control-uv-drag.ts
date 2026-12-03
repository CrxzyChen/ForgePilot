import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** Transient SVG preview only; the caller owns the authoritative transaction. */
export function useControlUvDrag(
  svgRef: RefObject<SVGSVGElement | null>,
  revision: unknown,
  disabled: boolean,
  facesFor: (id: string) => string[],
  select: (id: string) => void,
  commit: (faceIds: string[], offset: [number, number]) => Promise<void>,
) {
  const callbacks = useRef({ facesFor, select, commit });
  useLayoutEffect(() => {
    callbacks.current = { facesFor, select, commit };
  });
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || disabled) return;
    let drag: {
      pointer: number;
      start: DOMPoint;
      inverse: DOMMatrix;
      ids: string[];
      nodes: SVGPolygonElement[];
      offset: [number, number];
      client: [number, number];
      moved: boolean;
    } | null = null;
    let pending = false;
    const reset = () => {
      const old = drag;
      drag = null;
      if (!old) return;
      for (const node of old.nodes) node.removeAttribute('transform');
      delete svg.dataset.uvDragging;
      if (svg.hasPointerCapture(old.pointer))
        svg.releasePointerCapture(old.pointer);
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || drag || pending) return;
      const target = event.target;
      if (!(target instanceof SVGPolygonElement) || !target.dataset.uvFace)
        return;
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const inverse = matrix.inverse();
      const ids = callbacks.current.facesFor(target.dataset.uvFace);
      if (!ids.length) return;
      const nodes = [
        ...svg.querySelectorAll<SVGPolygonElement>('polygon[data-uv-face]'),
      ].filter((node) => ids.includes(node.dataset.uvFace!));
      drag = {
        pointer: event.pointerId,
        inverse,
        start: new DOMPoint(event.clientX, event.clientY).matrixTransform(
          inverse,
        ),
        ids,
        nodes,
        offset: [0, 0],
        client: [event.clientX, event.clientY],
        moved: false,
      };
      callbacks.current.select(target.dataset.uvFace);
      target.focus();
      svg.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    const move = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
        drag.inverse,
      );
      drag.offset = [point.x - drag.start.x, -(point.y - drag.start.y)];
      if (!drag.offset.every(Number.isFinite)) {
        reset();
        return;
      }
      drag.moved ||=
        Math.hypot(
          event.clientX - drag.client[0],
          event.clientY - drag.client[1],
        ) >= 3;
      if (!drag.moved) return;
      svg.dataset.uvDragging = 'true';
      for (const node of drag.nodes)
        node.setAttribute(
          'transform',
          `translate(${drag.offset[0]} ${-drag.offset[1]})`,
        );
      event.preventDefault();
    };
    const up = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      move(event);
      if (!drag) return;
      const { ids, offset, moved } = drag;
      reset();
      if (!moved || (offset[0] === 0 && offset[1] === 0)) return;
      pending = true;
      void callbacks.current.commit(ids, offset).finally(() => {
        pending = false;
      });
    };
    const cancel = () => reset();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && drag) {
        event.preventDefault();
        event.stopPropagation();
        reset();
      }
    };
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', cancel);
    svg.addEventListener('lostpointercapture', cancel);
    svg.addEventListener('keydown', key);
    window.addEventListener('blur', cancel);
    return () => {
      reset();
      svg.removeEventListener('pointerdown', down);
      svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerup', up);
      svg.removeEventListener('pointercancel', cancel);
      svg.removeEventListener('lostpointercapture', cancel);
      svg.removeEventListener('keydown', key);
      window.removeEventListener('blur', cancel);
    };
  }, [svgRef, revision, disabled]);
}
