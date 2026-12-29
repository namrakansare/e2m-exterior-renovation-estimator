import { KeyboardEvent, PointerEvent, ReactNode, useRef } from "react";
import { Photo } from "../../api/client";
import { Panel } from "../../ui/Panel";
import { PhotoStage } from "../../ui/PhotoStage";

const CORNERS = ["Top left", "Top right", "Bottom right", "Bottom left"];

export type Corners = [number, number][];

type Props = {
  photo: Photo;
  corners: Corners;
  width: string;
  height: string;
  onCorners: (corners: Corners) => void;
  onWidth: (width: string) => void;
  onHeight: (height: string) => void;
  /** The save button and any message about saving. */
  children: ReactNode;
};

export function FacadeMeasure({ photo, corners, width, height, onCorners, onWidth, onHeight, children }: Props) {
  const stage = useRef<HTMLDivElement>(null);

  function move(index: number, x: number, y: number) {
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    onCorners(corners.map((point, i) => (i === index ? [clamp(x), clamp(y)] : point)));
  }

  function drag(index: number, event: PointerEvent<HTMLButtonElement>) {
    const box = stage.current?.getBoundingClientRect();
    if (box && event.currentTarget.hasPointerCapture(event.pointerId)) {
      move(index, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    }
  }

  function nudge(index: number, event: KeyboardEvent) {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const step = steps[event.key];
    if (step) {
      event.preventDefault();
      const size = event.shiftKey ? 0.02 : 0.002;
      move(index, corners[index][0] + step[0] * size, corners[index][1] + step[1] * size);
    }
  }

  return (
    <Panel>
      <h2>1. Measure the facade</h2>
      <p className="notice">
        Drag the four points to the corners of the front wall, then enter its real width and height. Arrow keys move a
        selected point.
      </p>
      <PhotoStage
        photo={photo}
        fit
        stageRef={stage}
        overlay={corners.map(([x, y], index) => (
          <button
            key={index}
            type="button"
            className="corner"
            style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            aria-label={`${CORNERS[index]} corner`}
            title={CORNERS[index]}
            onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerMove={(event) => drag(index, event)}
            onKeyDown={(event) => nudge(index, event)}
          >
            {index + 1}
          </button>
        ))}
      >
        <polygon className="facade" points={corners.map((point) => point.join(",")).join(" ")} />
      </PhotoStage>
      <div className="toolbar">
        <label>
          Width (ft)
          <input type="number" min="1" max="500" value={width} onChange={(event) => onWidth(event.target.value)} />
        </label>
        <label>
          Height (ft)
          <input type="number" min="1" max="500" value={height} onChange={(event) => onHeight(event.target.value)} />
        </label>
        {children}
      </div>
    </Panel>
  );
}
