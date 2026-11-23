import { useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

/** A fixed-row-height virtualised list (§2: card list and lorebook entries). */
export function VirtualList({ count, rowHeight, label, className, getKey, renderRow }: {
  count: number;
  rowHeight: number;
  label: string;
  className?: string;
  getKey: (index: number) => string;
  renderRow: (index: number) => ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    getItemKey: getKey,
    overscan: 8,
  });
  return (
    <div ref={scroller} className={`virtual-list ${className ?? ""}`}>
      <ul aria-label={label} className="virtual-inner" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => (
          <li key={item.key} className="virtual-row" style={{ height: rowHeight, transform: `translateY(${item.start}px)` }}>
            {renderRow(item.index)}
          </li>
        ))}
      </ul>
    </div>
  );
}
