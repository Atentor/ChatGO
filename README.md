# ChatGO

Central web de atendimento humano no WhatsApp. Usa as contas e as sessões do RestGo, com fila por setor, atendimentos próprios e histórico de encerramentos.

## Executar localmente

Use Node.js 22.12 ou superior e inicie o RestGo com a migração `000114` aplicada.

Se ainda não houver um `.env`, copie o modelo com `Copy-Item .env.example .env`. Ajuste os valores conforme seu ambiente.

| Variável | Uso | Valor no exemplo |
| --- | --- | --- |
| `RESTGO_URL` | Endereço do RestGo, incluindo protocolo e porta. É o destino do proxy HTTP e WebSocket. | `http://127.0.0.1:8080` |
| `CHATGO_HOST` | Endereço de escuta do Vite. | `127.0.0.1` |
| `CHATGO_PORT` | Porta de `npm run dev`. | `5173` |
| `CHATGO_PREVIEW_PORT` | Porta de `npm run preview`. | `4173` |

Variáveis do processo e arquivos locais do Vite, como `.env.local`, podem sobrescrever o `.env`.

```powershell
npm ci
npm run dev
```

Abra a URL que o Vite mostrar no terminal. Reinicie o Vite se alterar as variáveis.

Entre com uma conta ativa do RestGo cadastrada como atendente ativo e vinculada a pelo menos um setor ativo. Se o vínculo for removido ou desativado, o ChatGO encerra a sessão. Se houver validação de plano, informe o token correspondente no formulário de login. O login, as permissões e as sessões de WhatsApp são administrados no RestGo.

## Operação

- **Fila** mostra atendimentos disponíveis nos setores do atendente. Selecione uma conversa e clique em **Assumir**.
- **Meus** mostra os atendimentos atribuídos à sua conta. Use **Novo** para iniciar pelo número internacional ou abra uma conversa para responder, transferir ou encerrar.
- **Transferir** permite escolher a fila de um setor ativo ou um atendente vinculado ao setor.
- **Encerrados** guarda os encerramentos registrados desde a migração `000114`. Abra uma conversa para consultar o histórico ou reabrir quando estiver disponível.
- O chat aceita textos, citações e anexos. Use Enter para enviar e Shift + Enter para inserir uma quebra de linha. O rascunho fica em memória durante a sessão de trabalho.

O ChatGO recebe mensagens, recibos, mudanças na fila e eventos de conexão pelo WebSocket do RestGo. A presença do contato depende da opção da sessão e das informações disponibilizadas pelo WhatsApp. Login, ações e carregamento de histórico usam HTTP. Quando o WebSocket está indisponível, o aplicativo sincroniza por HTTP.

## Hospedar com Docker

Gere a imagem e defina `RESTGO_URL` ao iniciar o contêiner. A URL deve conter o protocolo e o endereço do RestGo, com a porta quando necessário. A mesma imagem pode ser usada em ambientes diferentes.

```powershell
docker build -t chatgo .
docker run -d --name chatgo --restart unless-stopped -p 8081:8080 -e RESTGO_URL=https://api.mercadofreela.com chatgo
```

Abra `http://localhost:8081`. No Docker, `CHATGO_PORT` configura a porta interna do servidor e tem valor padrão `8080`. Para alterar somente a porta publicada no host, ajuste o primeiro número em `-p`.

Para um RestGo executado no host do Docker Desktop, use o endereço `http://host.docker.internal` com a porta do RestGo. Se o RestGo estiver em outro contêiner, conecte ambos à mesma rede Docker e use o nome e a porta interna do serviço RestGo.

O Caddy serve o frontend e encaminha HTTP e WebSocket de `/api/*` ao RestGo, removendo o prefixo `/api` e preservando o `Origin` enviado pelo navegador. Nas configurações Realtime do RestGo, autorize a origem pública do ChatGO, incluindo protocolo e porta quando necessário. Para publicar em HTTPS, aponte o proxy da hospedagem para a porta do contêiner e habilite o upgrade WebSocket.

## Hospedar sem Docker

Gere o frontend com `npm run build` e sirva `dist/`. No mesmo domínio, encaminhe `/api/*` ao RestGo removendo o prefixo `/api`. Preserve o `Origin` do navegador e suporte upgrade WebSocket em `/api/realtime`. Se o destino for um RestGo em outro domínio, encaminhe o `Host` do RestGo e autorize a origem do ChatGO nas configurações Realtime.
