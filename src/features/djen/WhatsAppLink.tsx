import { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { phoneBR } from "./phoneBR";

export function WhatsAppLink({
  sender,
  org,
  confirmed,
  disconnected,
}: {
  sender: string;
  org: string;
  confirmed: (last: string | null) => void;
  disconnected: () => void;
}) {
  const { authClient, user } = useAuth();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [checked, setChecked] = useState(false);
  const [waiting, wait] = useState(false);
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => wait(false), 600000);
    return () => clearTimeout(timer);
  }, [code]);
  const status = useQuery({
    queryKey: ["djen", org, user!.id, "wa-suffix"],
    queryFn: async () => {
      const r = await authClient!.rpc("wa_suffix", { p_org: org });
      if (r.error) throw Error();
      const last = r.data as string | null;
      confirmed(last);
      return last;
    },
    refetchInterval: (q) => (waiting && !q.state.data ? 5000 : false),
    gcTime: 0,
  });
  const pair = useMutation({
    mutationFn: async () => {
      const n = phoneBR(phone);
      if (!n || n.slice(1) === sender) throw Error();
      const { data, error } = await authClient!.rpc("start_wa_pair", {
        p_org: org,
        p_phone: n.slice(1),
      });
      if (error || !data) throw Error();
      return String(data);
    },
    onSuccess: (value) => {
      setCode(value);
      setChecked(false);
      wait(true);
    },
  });
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await authClient!.rpc("disconnect_wa", { p_org: org });
      if (error) throw Error();
    },
    onSuccess: async () => {
      wait(false);
      setCode("");
      setPhone("");
      confirmed(null);
      disconnected();
      await status.refetch();
    },
  });
  if (status.isPending) return <p>Verificando celular…</p>;
  if (status.isError)
    return (
      <p role="alert">
        Não foi possível consultar o vínculo com o WhatsApp.
        <span data-nia-recovery="" />
      </p>
    );
  return (
    <div className="dj-wa">
      {status.data ? (
        <p>WhatsApp confirmado · final {status.data}</p>
      ) : code ? (
        <>
          <p>
            Envie a mensagem pronta pelo seu WhatsApp em até 10 minutos. Depois,
            volte aqui e autorize os avisos. Não compartilhe esse link.
          </p>
          <a
            target="_blank"
            rel="noopener noreferrer"
            href={
              "https://wa.me/" +
              sender +
              "?text=" +
              encodeURIComponent("NEKA confirmar " + code)
            }
          >
            Confirmar pelo WhatsApp ↗
          </a>
          <button
            type="button"
            onClick={() => {
              setChecked(true);
              void status.refetch();
            }}
          >
            Já enviei
          </button>
          {checked && (
            <p role="status">
              Aguardando confirmação. Confira se usou o mesmo número ou recomece
              se o link venceu.
            </p>
          )}
        </>
      ) : (
        <>
          <label>
            Seu celular com DDD
            <input
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={22}
              placeholder="(93) 90000-0000"
            />
          </label>
          <button
            type="button"
            disabled={!phoneBR(phone) || pair.isPending}
            onClick={() => pair.mutate()}
          >
            Vincular meu WhatsApp
          </button>
          {pair.isError && (
            <p role="alert">
              Confira o número e aguarde 30 segundos para tentar de novo.
              <span data-nia-recovery="" />
            </p>
          )}
        </>
      )}
      {(code || status.data) && (
        <button
          type="button"
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
        >
          {status.data ? "Desvincular e parar avisos" : "Cancelar vínculo"}
        </button>
      )}
      {remove.isError && (
        <p role="alert">
          Falha ao remover o vínculo. Tente novamente.
          <span data-nia-recovery="" />
        </p>
      )}
    </div>
  );
}
