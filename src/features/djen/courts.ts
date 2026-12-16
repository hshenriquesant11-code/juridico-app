// Catálogo do DJEN de 16/12/2026. Apenas sugestões de filtro na caixa.
// A busca de publicações nunca depende desta lista nem da UF do tribunal.
export const courtGroups: Record<string, string[]> = {
  "Estadual e DF":
    "TJAC TJAL TJAM TJAP TJBA TJCE TJDFT TJES TJGO TJMA TJMG TJMS TJMT TJPA TJPB TJPE TJPI TJPR TJRJ TJRN TJRO TJRR TJRS TJSC TJSE TJSP TJTO".split(
      " ",
    ),
  Federal: "TRF1 TRF2 TRF3 TRF4 TRF5 TRF6".split(" "),
  Trabalho:
    "TRT1 TRT2 TRT3 TRT4 TRT5 TRT6 TRT7 TRT8 TRT9 TRT10 TRT11 TRT12 TRT13 TRT14 TRT15 TRT16 TRT17 TRT18 TRT19 TRT20 TRT21 TRT22 TRT23 TRT24".split(
      " ",
    ),
  Eleitoral:
    "TRE-AC TRE-AL TRE-AM TRE-AP TRE-BA TRE-CE TRE-DF TRE-ES TRE-GO TRE-MA TRE-MG TRE-MS TRE-MT TRE-PA TRE-PE TRE-PI TRE-PR TRE-RJ TRE-RN TRE-RO TRE-RS TRE-SC TRE-SE TRE-SP TRE-TO".split(
      " ",
    ),
  "Militar estadual": "TJMMG TJMRS TJMSP".split(" "),
  "Superiores, conselhos e outros": "CJF CNJ PJeCor SEEU STJ STM TSE TST".split(
    " ",
  ),
};
