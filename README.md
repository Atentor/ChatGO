# ChatGO

Central web de atendimento humano no WhatsApp. Usa as contas e as sessões do RestGo, com fila por setor, atendimentos próprios e histórico de encerramentos.

## Executar localmente

Use Node.js 22.12 ou superior e inicie o RestGo com a migração `000114` aplicada.

```powershell
npm ci
npm run dev
```

Abra `http://127.0.0.1:5173`. O proxy do Vite encaminha HTTP e WebSocket para `http://127.0.0.1:8080`. Se o RestGo estiver em outro endereço, ajuste `CHATGO_RESTGO_URL` no ambiente do servidor Vite ou em `.env.local`.

Entre com uma conta ativa do RestGo cadastrada como atendente e vinculada a um setor ativo. Se houver validação de plano, informe o token correspondente no formulário de login. O login, as permissões e as sessões de WhatsApp são administrados no RestGo.

## Operação

- **Fila** mostra atendimentos disponíveis nos setores do atendente. Selecione uma conversa e clique em **Assumir**.
- **Meus** mostra os atendimentos atribuídos à sua conta. Use **Novo** para iniciar pelo número internacional ou abra uma conversa para responder, transferir ou encerrar.
- **Transferir** permite escolher a fila de um setor ativo ou um atendente vinculado ao setor.
- **Encerrados** guarda os encerramentos registrados desde a migração `000114`. Abra uma conversa para consultar o histórico ou reabrir quando estiver disponível.
- O chat aceita textos, citações e anexos. Use Enter para enviar e Shift + Enter para inserir uma quebra de linha. O rascunho fica em memória durante a sessão de trabalho.

O ChatGO recebe mensagens, recibos, mudanças na fila e eventos de conexão pelo WebSocket do RestGo. A presença do contato depende da opção da sessão e das informações disponibilizadas pelo WhatsApp. Login, ações e carregamento de histórico usam HTTP. Quando o WebSocket está indisponível, o aplicativo sincroniza por HTTP.

## Hospedar

Gere o frontend com `npm run build` e sirva `dist/`. No mesmo domínio, encaminhe `/api/*` ao RestGo removendo o prefixo `/api`. Preserve `Host` e `Origin` e suporte upgrade WebSocket em `/api/realtime`. Em HTTPS com terminação TLS no proxy, autorize a origem HTTPS do ChatGO nas configurações Realtime do RestGo.
