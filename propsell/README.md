# PropSell

App de anúncios imobiliários a partir das visitas (fotografias + notas), com IA, contas, trial e base de dados.

## Estrutura
- `index.html` — a app (uma só página; ecrã de entrada, anúncios, Virtual Staging, exportação, verificação CA01–CA13)
- `netlify/functions/api.mjs` — contas, trial, sessões e anúncios (`/api/auth/*`, `/api/me`, `/api/anuncios/*`)
- `netlify/functions/ai.mjs` — IA (`/api/ai`): exige sessão e aplica as quotas no servidor
- `netlify/lib/` — configuração (limites), acesso à BD, palavras-passe e conversão anúncio ↔ tabelas
- `db/schema.sql` — esquema Postgres (Lab 10: Anuncio, Fotografia, NotaAudio, Caracteristica, Discrepancia, ExportacaoCanal + Utilizador, Trial, Sessao, uso de IA)
- `test/` — testes (ver abaixo)

## Variáveis de ambiente (Netlify → Site configuration → Environment variables)
- `DATABASE_URL` — ligação ao Postgres (Neon). **Obrigatória.**
- `TRANSCRIBE_MODEL` — opcional (por defeito `gemini-3.8-flash`, que consta da lista do AI Gateway): modelo que transcreve as notas de voz em `/api/transcrever`. Usa o Gemini do AI Gateway da Netlify (`GEMINI_API_KEY` e `GOOGLE_GEMINI_BASE_URL` são injetadas automaticamente). Aceita áudio até cerca de 3 MB e conta para `QUOTA_DIA`. Não foi testado contra o Gateway real, só contra um Gemini simulado.
- `AI_MODEL` — opcional (por defeito `claude-sonnet-5`). A chave da IA vem do Netlify AI Gateway; se definir `ANTHROPIC_API_KEY`, é essa que é usada.
- `HASH_SALT` — opcional; sal para o hash dos IP (limites de trial).
- Limites (opcionais, todos com valor por defeito): `QUOTA_DIA` (100), `REGEN_MAX` (10), `STG_MAX_TENT` (20), `TRIAL_DIAS` (7), `TRIAL_GERACOES` (5), `TRIALS_POR_IP_DIA` (3). Durante os testes convém `QUOTA_DIA=10` para poupar créditos de IA.

## Base de dados
Aplicar uma vez: `psql "$DATABASE_URL" -f db/schema.sql`.

## Regras aplicadas no servidor (valores propostos, a confirmar com o docente — TAR-15)
Em `netlify/lib/config.mjs`: trial de 7 dias e 5 gerações; 3 trials por IP em 24 h; 100 pedidos de IA por dia; 10 regenerações e 20 tentativas de Virtual Staging por anúncio; 5 falhas de login por email em 15 min.

## Publicar (passos)
1. Netlify: Site configuration → Environment variables → `DATABASE_URL` com a connection string do projeto Neon `propsell` (console.neon.tech → Connect).
2. Fazer push do branch; o Netlify cria um deploy preview (grátis). Testar aí.
3. Se estiver tudo bem, fazer merge para o `main` (deploy de produção).

Repositório no GitHub ligado ao Netlify: cada push faz o build (instala `@neondatabase/serverless`).

## Testes
- `npm test` corre os testes de lógica (`test/logica.test.mjs`): hash de palavras-passe, conversão de anúncios, validações.
- `test/api.test.mjs` é de integração: precisa de um Postgres local com `db/schema.sql` aplicado (por defeito `-h /tmp -p 54329 -U postgres -d propsell_test`, variável `TEST_PG`) e do `psql`; usa `test/neon-stub.mjs` no lugar do driver Neon. Corre com `node --test test/api.test.mjs`.

- `test/e2e/` tem os testes de browser (Playwright): arrancar `PORT=8899 node --import ./test/register.mjs test/server.mjs` e correr `node test/e2e/e2e.mjs` (fluxo trial→conta→login) e `node test/e2e/e2e-anti.mjs` (antipersonas: confirmações e etiqueta do Virtual Staging). Ajustar o caminho do Playwright no topo dos ficheiros.

## Antipersonas (Lab 11): o que a app faz
| Risco | Mitigação implementada |
|---|---|
| R-02 «Revi» / «Descartar» sem perceber | «Descartar» pede confirmação com a consequência; «Revi o anúncio» abre um resumo (características, preço, afirmações assumidas, direitos das fotografias) e só fica revisto com «Confirmo»; o servidor recusa «Concluído» sem revisão ou com discrepâncias por resolver |
| R-05 chamadas em ciclo | sessão obrigatória, quota diária por utilizador, limites por anúncio, limite de trials por IP (HTTP 429) |
| R-06 fotografias de terceiros | cada ação fica em `registo_acao`; a mesma fotografia (hash) usada noutra conta é registada e avisada; a revisão inclui a declaração de direitos. Só deteta ficheiros idênticos |
| R-07 instruções nas notas | as notas seguem como dados (instrução de sistema no servidor), tentativas conhecidas ficam em `registo_acao` (`injecao_suspeita`) e reforçam o aviso ao modelo. Mitigação, não garantia |
| R-08 ficheiros disfarçados | imagens e áudio validados pelo conteúdo (primeiros bytes) no servidor; SVG recusado; o tipo declarado tem de coincidir com o real |
| R-09 etiqueta cortada | etiqueta «Imagem decorada virtualmente» em faixa em cima e em baixo e marca de água diagonal repetida |

Consultar o registo: `select acao, count(*) from registo_acao group by 1;` (Neon SQL editor).

## Limitações conhecidas
- Recuperação de palavra-passe por email não existe (falta um serviço de envio de email).
- Notas de voz com mais de ~3 MB ficam só no dispositivo (limite de 6 MB por pedido no Netlify).
- Publicação em portais continua simulada (confirmação do agente).


## Virtual Staging por IA de imagem
`netlify/functions/decorar.mjs` (POST /api/decorar) usa um modelo de imagem do Gemini no AI Gateway. Por defeito tenta `gemini-nano-banana-2.1`, depois `gemini-3.1-flash-image-preview` e `gemini-3.1-flash-lite-image`; `STAGING_MODEL` fixa um modelo. Se falhar, a app usa o desenho esquemático local. Conta para a quota diária e para as 20 tentativas por anúncio.
