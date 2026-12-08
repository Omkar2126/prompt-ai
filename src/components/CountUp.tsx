import { useEffect, useState } from 'react';

interface CountUpProps {
  target: number;
  prefix?: string;
  suffix?: string;
  triggerKey?: number;
}

export default function CountUp({ target, prefix = '', suffix = '', triggerKey = 0 }: CountUpProps) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    const duration = 700;
    const start = performance.now();
    let frameId = 0;

    function step(now: number) {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.floor(eased * target));
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    }

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [target, triggerKey]);

  return (
    <>
      {prefix}
      {value.toLocaleString()}
      {suffix}
    </>
  );
}
