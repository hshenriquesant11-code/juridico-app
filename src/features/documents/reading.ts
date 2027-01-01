import { fold } from "./niaSummary";

// A label describes the wording of a passage. It is not a determination of legal effect.
export function reading(text: string) {
  const s = fold(text);
  const quote =
    /[“”"]|\b(?:ementa|jurisprudencia|transcrev\w*|precedente|relatorio|segundo a parte|decisao anterior|sentenca recorrida|acordao recorrido|na origem|em outro processo|citado julgado)\b/.test(
      s,
    );
  const claim =
    /\b(?:requer(?:em|eu)?|pede[m]?|pugna\w*|pleite\w*|solicita\w*|postula\w*|pretende\w*)\b/.test(
      s,
    );
  const reported =
    /\b(?:aleg\w*|afirm\w*|sustent\w*|aduz\w*|narra\w*|argument\w*|relata\w*|entende\w*)\b/.test(
      s,
    );
  const noDispute =
    /\bnao (?:se )?(?:impugna|contesta|nega|discorda|refuta|opoe)\b/.test(s);
  const reply =
    /\b(?:contest[ao]\w*|impugn\w*|refut\w*|nega[m]?|discord\w*|nao houve|nao reconhe\w*|defesa)\b/.test(
      s,
    );
  const historical =
    /\b(?:indeferiu|deferiu|julgou|condenou|determinou|indeferid[ao]s?|deferid[ao]s?|foi (?:negad[ao]|acolhid[ao]|julgad[ao]))\b/.test(
      s,
    );
  // A negated verb cannot imply the opposite result. Keep explicit denials
  // ("não acolho") separate from ambiguous statements ("não rejeito").
  const scoped = s.replace(
    /\bnao\s+(?:se\s+)?(?:condeno|rejeito|indefiro|nego provimento|determino|julgo|decido|homologo|extingo|resolvo|anulo|revogo|improcedentes?|procedentes?)\b/g,
    " ",
  );
  const ambiguous = scoped !== s;
  const refused =
    /\b(?:indefiro|nego provimento|rejeito|nao (?:defiro|acolho|concedo|conheco|dou provimento)|improcedentes?)\b/.test(
      scoped,
    );
  const granted =
    /\b(?:defiro|acolho|concedo|dou provimento|procedentes?|condeno)\b/.test(
      scoped.replace(
        /\bnao (?:defiro|acolho|concedo|dou provimento|procedente)\b/g,
        "",
      ),
    );
  const split =
    /\b(?:parcialmente|em parte|parcial provimento|provimento parcial|apenas em relacao)\b/.test(
      scoped,
    );
  const decision =
    refused ||
    granted ||
    /\b(?:julgo|decido|homologo|determino|extingo|resolvo|anulo|revogo|dou parcial provimento|acordam)\b/.test(
      scoped,
    );
  const action =
    /\b(?:intime[m]?|cite[m]?|determino|apresente[m]?|manifest\w*-se|junte[m]?|comprove[m]?|oficie|notifique|expeca|cumpra|devera[o]?|providencie|compareca)\b/.test(
      s,
    );
  const negatedOrder =
    /\bnao\s+(?:se\s+)?(?:intimem?|citem?|determino|apresentem?|manifestem?|juntem?|comprovem?|oficie|notifique|expeca|cumpra|deverao?|providencie|compareca|apresentar|juntar)\b/.test(
      s,
    );
  const release =
    negatedOrder ||
    /\b(?:dispens\w*|desnecessari\w*|sem necessidade|fica sem efeito|deixa de ser exigid\w*|nao (?:intime|devera|se exige|e necessar\w*|ha necessidade|precisa))\b/.test(
      s,
    );
  const condition =
    /\b(?:caso nao|sob pena|salvo|exceto|desde que|condicionad[oa]|se houver|se nao|na hipotese|ressalvad[ao]|se comprovad[ao]|se for)\b/.test(
      s,
    );
  const contextual = quote || claim || reported;
  const ruling = decision && !contextual;
  const measure = action && !contextual && !release && !ambiguous;
  const actor = text.match(
    /\b(?:parte (?:autora|requerida|requerente|ré|reclamante|reclamada)|autora?|r[eé]u|requerente|requerid[ao]|exequente|executad[ao]|reclamante|reclamad[ao]|agravante|agravad[ao]|perit[ao]|inss)\b/iu,
  )?.[0];
  const duration = text.match(
    /\b\d{1,4}\s*(?:\([^()]{1,36}\)\s*)?(?:dias?(?:\s+(?:úteis|uteis|corridos))?|horas?|meses)\b/iu,
  )?.[0];
  const label = quote
    ? "Citação ou histórico"
    : claim
      ? "Pedido da parte"
      : reported
        ? "Alegação da parte"
        : release && action
          ? "Possível dispensa"
          : ruling
            ? split || (granted && refused)
              ? "Decisão parcial ou com resultados distintos"
              : refused
                ? "Decisão com negativa"
                : granted
                  ? "Indício de acolhimento"
                  : "Comando judicial"
            : measure
              ? "Providência indicada"
              : ambiguous
                ? "Negação a conferir"
                : historical
                  ? "Decisão relatada"
                  : noDispute
                    ? "Ausência de oposição mencionada"
                    : reply
                      ? "Manifestação da defesa"
                      : duration
                        ? "Intervalo citado"
                        : "";
  const check =
    quote || (historical && !ruling)
      ? "Confira a qual decisão o trecho se refere."
      : claim || reported
        ? "Verifique se há pronunciamento sobre este ponto."
        : release && action
          ? "Confira o que deixou de ser exigido."
          : ruling && (split || (granted && refused))
            ? "Separe as parcelas acolhidas e rejeitadas."
            : noDispute
              ? "Verifique os limites da ausência de oposição."
              : "";
  return {
    label,
    check,
    contextual,
    ambiguous,
    ruling,
    measure,
    refused,
    granted,
    split,
    release,
    condition,
    actor,
    duration,
  };
}
