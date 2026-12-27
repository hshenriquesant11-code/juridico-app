import { dossier, querySession, type Focus } from "./dossier";
type Request = {
  docs: { name: string; texts: string[] }[];
  question?: string;
  previous?: Focus;
};
self.onmessage = ({
  data: { docs, question, previous },
}: MessageEvent<Request>) => {
  self.postMessage(
    question
      ? querySession(question, docs, previous)
      : dossier(docs.map((d) => d.texts)),
  );
};
