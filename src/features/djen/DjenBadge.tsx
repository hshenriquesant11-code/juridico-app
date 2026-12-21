import { usePendingNotices } from "./usePendingNotices";

export function DjenBadge() {
  const count = usePendingNotices();
  if (count.isError)
    return <span aria-label="Falha ao buscar intimações">!</span>;
  return count.data ? (
    <b className="djen-count" aria-label={count.data + " por conferir"}>
      {count.data}
    </b>
  ) : null;
}
