# Site institucional da NEKA

A prévia em https://neka-staging.pages.dev/conheca usa os caminhos relativos de cadastro e login de staging. A página solicita que os buscadores ignorem a prévia. Os dados da demonstração existem apenas na página. Os botões dos planos levam ao cadastro. O cliente escolhe o plano e consulta a disponibilidade dentro do aplicativo.

## Validação

- Execute `npm run test -- tests/landing.test.js` para conferir os preços, as âncoras e os destinos de cadastro.
- Execute `node scripts/build-landing.mjs` na raiz para gerar o site em `dist-site`. A geração independe de credenciais e das variáveis do aplicativo.
- Confira no celular e no computador se os controles de navegação, tarefas, reinício e perguntas frequentes funcionam. Revise as condições com os termos vigentes antes de cada alteração comercial.

## Publicação após aprovação

1. Promova a revisão aprovada para a branch de produção. Confira o restante da diferença entre staging e main antes de integrar. O aplicativo tem seu próprio fluxo de implantação.
2. Em Cloudflare Pages, crie um projeto separado ligado ao mesmo repositório. Use a branch main, o comando `node scripts/build-landing.mjs` e o diretório de saída `dist-site`. Mantenha a raiz do repositório e dispense chaves de API.
3. Confira se o endereço temporário mostra a página institucional e se Entrar e Criar conta apontam para https://app.nekajuridico.com.br. Não faça cadastros de teste em produção.
4. Vincule o domínio nekajuridico.com.br ao novo projeto. Confira qualquer conflito com o registro de estacionamento antes de aceitar a substituição. Configure www para redirecionar ao domínio principal. Preserve os registros de app e de e-mail.
5. Valide HTTPS, versão canônica, links legais e acesso ao aplicativo. Se necessário, restaure a implantação anterior do site institucional ou a configuração DNS anterior registrada antes da primeira publicação. Não altere a aplicação ou o banco para reverter o site.
