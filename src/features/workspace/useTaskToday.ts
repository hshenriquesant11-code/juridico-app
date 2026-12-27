import { useEffect, useState } from "react";
import { taskToday, untilTaskMidnight } from "./taskFilters";

export function useTaskNow(
  onRefresh?: () => void,
  resolution: "day" | "hour" = "day",
) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    function refresh() {
      setNow(new Date());
      onRefresh?.();
    }
    function resume() {
      if (document.visibilityState === "visible") refresh();
    }
    // A troca de luz e saudação do painel não precisa de consultas extras.
    const midnight = now.getTime() + untilTaskMidnight(now);
    const nextHour = (Math.floor(now.getTime() / 3600000) + 1) * 3600000;
    const target =
      resolution === "hour" ? Math.min(midnight, nextHour) : midnight;
    const timer = window.setTimeout(
      () => {
        if (document.hidden) return;
        if (Date.now() >= midnight) refresh();
        else setNow(new Date());
      },
      Math.max(0, target - Date.now()),
    );
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [now, onRefresh, resolution]);
  return now;
}

export function useTaskToday() {
  return taskToday(useTaskNow());
}
