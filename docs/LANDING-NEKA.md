# Site institucional da NEKA

A prévia em https://neka-staging.pages.dev/conheca usa os caminhos relativos de cadastro e login de staging. A página solicita que os buscadores ignorem a prévia. Os dados da demonstração existem apenas na página. Os botões dos planos levam ao cadastro. O cliente escolhe o plano e consulta a disponibilidade dentro do aplicativo.

## Demonstração e movimento

- A abertura apresenta um caso fictício de locação em quatro etapas. O visitante lê a intimação e a defesa, compara a competência do recibo e simula uma tarefa no painel. Reiniciar a demonstração limpa a tarefa simulada. O botão de pausa e a preferência de redução de movimento controlam as animações da NIA em 2D.
- O menu acompanha a seção visível. O navegador controla a rolagem. Sem suporte a animações vinculadas à rolagem, o conteúdo continua disponível.
- Em NIA, “Comparar argumentos” apresenta trechos fictícios de uma inicial e uma contestação. “Conferir recibo” revela uma divergência entre o mês alegado e o mês registrado. O exemplo é fixo, sem envio de arquivos, processamento de IA ou uso de dados do escritório. “Reiniciar” restaura também esse exemplo.
- A geração mantém os caminhos anteriores dos arquivos CSS e JS e produz cópias identificadas pelo conteúdo, inclusive para a animação da NIA. Não requer dependências novas.

## Validação

- Execute `npm run test -- tests/landing.test.js` para conferir os preços, as âncoras e os destinos de cadastro.
- Execute `node scripts/build-landing.mjs` na raiz para gerar o site em `dist-site`. A geração independe de credenciais e das variáveis do aplicativo.
- Confira no celular e no computador se os controles de navegação, tarefas, reinício e perguntas frequentes funcionam. Revise as condições com os termos vigentes antes de cada alteração comercial.


## Publicação e medição

O Cloudflare Pages publica a branch main no projeto neka-site com `node scripts/build-landing.mjs` e saída `dist-site`. O projeto injeta o Web Analytics na página pública. Confira o carregamento do script e o envio para /cdn-cgi/rum após publicar. O aplicativo tem sua própria implantação e política de segurança. Não acrescente o beacon às páginas autenticadas. A reversão do site pode ser feita pela implantação anterior em Pages.

- O código público usa somente chaves publicáveis de cada ambiente. Ao rotacionar, atualize a chave correspondente no script da página. Nunca use credenciais secretas. Se a URL do projeto mudar, ajuste também a política de conexão do site.
- Apenas a raiz do domínio principal e a prévia oficial /conheca em staging enviam eventos, cada uma para seu ambiente. Por abertura visível, conte até uma interação com a demonstração e um clique de cadastro. Ações sobrepostas e recargas podem gerar diferenças em relação às visitas da Cloudflare. Eventos públicos são estimativas, com limite global de 120 novas aberturas por minuto e 10.000 por dia. Nunca os use para liberar benefícios ou acesso.
- O navegador envia uma categoria fixa de canal, uma etapa e um UUID aleatório, sem dados dos casos ou da pessoa. Respeite os sinais DNT e GPC. Não inclua dados pessoais em campanhas. Use os links de divulgação em Configurações → Conversões para separar bio, Stories, Direct e WhatsApp.
- O fragmento de cadastro é opcional. O vínculo só ocorre com a opção marcada e com uma conta nova confirmada. Para e-mail, use o mesmo navegador em até 24 h. Para acesso social, a mesma aba em até 15 min. Sem vínculo, os cadastros externos permanecem no total sem atribuição. O servidor valida a janela de 24 h desde o clique e aceita um único vínculo por conta e por abertura. Limpeza diária das visitas após 90 dias.
- O relatório agrupa contas externas pela data da visita vinculada ou, na ausência dela, pela data do cadastro em Brasília. O uso inclui a primeira criação operacional, documento disponível, acompanhamento ou lançamento. Assinaturas pagas contam um titular por vez com período iniciado e pagamento válido. Testes convertidos exigem um período pago no mesmo escritório desde a ativação. As etapas são independentes. Uma venda pode ocorrer sem teste e as conversões posteriores atualizam o grupo original.
- O painel é exclusivo do titular interno previamente habilitado em neka_metrics.report_owners. A autorização também verifica vínculo interno, papel atual e segundo fator quando cadastrado. O acesso pode ser revogado removendo a permissão desse titular. O esquema neka_metrics permanece fora dos esquemas expostos pela API. A consulta administrativa `select * from private.neka_conversoes` só apresenta totais. Nunca registre identificadores de conta em relatórios de divulgação.
- Execute `npm run test:db` para validar permissões, repetição dos cliques, vínculo, pagamentos, estornos e exclusão da conta interna em banco descartável. Não crie contas ou cobranças fictícias em produção.
