import { buildMap } from "./argumentMap";
self.onmessage = (event: MessageEvent<{ a: string[]; b?: string[] }>) => {
  const { a, b } = event.data;
  self.postMessage(buildMap(a, b));
};
