import { type RefObject, useRef } from "react";

const MIN_HEIGHT = 64;
const KEY_STEPS: Record<string, number> = { ArrowUp: -24, ArrowDown: 24 };

interface Props {
  /** The element above, whose height the handle sets. */
  resizes: RefObject<HTMLElement | null>;
  onHeight: (pixels: number) => void;
}

/** A handle between two panels: drag it, or press Up and Down. */
export function Splitter({ resizes, onHeight }: Props) {
  /** Where the drag began. */
  const drag = useRef({ y: 0, height: 0 });
  // Never so tall that nothing is left of the window for what is below.
  const resize = (height: number) =>
    onHeight(Math.round(Math.max(MIN_HEIGHT, Math.min(height, window.innerHeight * 0.6))));

  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the query box"
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // Dragging must not select the text on the page.
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, height: resizes.current!.offsetHeight };
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        resize(drag.current.height + e.clientY - drag.current.y);
      }}
      onKeyDown={(e) => {
        const step = KEY_STEPS[e.key];
        if (!step) return;
        e.preventDefault();
        resize(resizes.current!.offsetHeight + step);
      }}
    />
  );
}
