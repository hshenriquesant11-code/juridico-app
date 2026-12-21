export const release = "guia-1";
export type Tour = "tasks" | "docs" | null;
export type Preferences = {
  display: "auto" | "quiet" | "off";
  reduced: boolean;
  introDone: boolean;
  tour: Tour;
  seenOn: string;
  read: string;
};
const initial: Preferences = {
  display: "auto",
  reduced: false,
  introDone: false,
  tour: null,
  seenOn: "",
  read: "",
};

// Persist only presentation choices. Never hydrate application data from storage.
export function readPreferences(key: string): Preferences {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!v) return initial;
    return {
      display:
        v.display === "off" || v.display === "quiet" ? v.display : "auto",
      reduced: v.reduced === true,
      introDone: v.introDone === true,
      tour: v.tour === "tasks" || v.tour === "docs" ? v.tour : null,
      seenOn:
        typeof v.seenOn === "string" && /^\d{4}-\d\d-\d\d$/.test(v.seenOn)
          ? v.seenOn
          : "",
      read: v.read === release ? release : "",
    };
  } catch {
    return initial;
  }
}
export function writePreferences(key: string, value: Preferences) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
