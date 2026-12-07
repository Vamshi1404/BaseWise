import { useEffect, useRef, useState } from 'react';

export function useChartFit(enabled: boolean) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const [overflowWidth, setOverflowWidth] = useState(0);
  const [bodyWidth, setBodyWidth] = useState(0);
  const fullWidth = enabled && bodyWidth <= overflowWidth && overflowWidth > 0;

  useEffect(() => {
    const body = bodyRef.current;
    const output = outputRef.current;
    if (!enabled || !body || !output) return;

    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const width = body.clientWidth;
        setBodyWidth(width);
        // Measure only the split layout. Measuring the expanded chart would
        // immediately collapse it again at the same notebook width.
        if (output.clientWidth >= width - 1) return;
        const plots = output.querySelectorAll<HTMLElement>('.chart-plot, .chart-heatmap');
        const overflows = Array.from(plots).some(plot => plot.scrollWidth > plot.clientWidth + 1);
        setOverflowWidth(overflows ? width : 0);
      });
    };

    const resize = new ResizeObserver(measure);
    resize.observe(body);
    resize.observe(output);
    const content = new MutationObserver(measure);
    content.observe(output, { childList: true, subtree: true, characterData: true });
    measure();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      content.disconnect();
    };
  }, [enabled]);

  return { bodyRef, outputRef, fullWidth };
}
