import { useEffect, useState } from "react";
import { taskToday, untilTaskMidnight } from "./taskFilters";

export function useTaskNow(onRefresh?: () => void) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    function refresh() {
      setNow(new Date());
      onRefresh?.();
    }
    function resume() {
      if (document.visibilityState === "visible") refresh();
    }
    const timer = window.setTimeout(
      refresh,
      Math.max(0, now.getTime() + untilTaskMidnight(now) - Date.now()),
    );
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [now, onRefresh]);
  return now;
}

export function useTaskToday() {
  return taskToday(useTaskNow());
}
