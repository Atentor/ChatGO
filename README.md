# ChatGO

Central web de atendimento humano no WhatsApp. O ChatGO é o cliente web do RestGo, com fila por setor, transferência de conversas e histórico de encerramentos. Para usá-lo com sua equipe, configure uma instância do RestGo e vincule o ChatGO a ela por meio de `RESTGO_URL`.

## Executar localmente

Use Node.js 22.12 ou superior e inicie o RestGo com a migração `000114` aplicada.

Copie `.env.example` para `.env` com `Copy-Item .env.example .env` no PowerShell ou `cp .env.example .env` no Linux e macOS. Ajuste o endereço do seu RestGo.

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

### Cadastro de empresas e atendentes

Para usar uma central compartilhada entre empresas, atualize o RestGo com a migração `000124`. Configure o SMTP para confirmação do e-mail e selecione uma regra em **WhatsApp → Configurações → Acesso a todas as sessões**.

1. Na tela de login, clique em **Criar uma conta → Empresa**. Informe nome da empresa, seu nome, e-mail, senha e token do plano. Abra o link de confirmação enviado por e-mail e entre com e-mail e senha.
2. No **Painel master → Empresa**, crie um canal com um nome e um identificador. Selecione o canal e use **Reconectar WhatsApp** para parear o telefone. A aba **Empresa** também permite atualizar o token do plano.
3. Em **Convidar atendente**, informe o e-mail da pessoa, selecione os setores e envie o código gerado a ela. O código pode ser usado uma vez, dentro de sete dias, pela conta com aquele e-mail.
4. O atendente escolhe **Criar uma conta → Atendente**, informa os dados pessoais e o código. Também pode criar a conta primeiro e usar **Aceitar convite** no login posteriormente. A conta fica pendente até receber o vínculo. A empresa configura a equipe em **Atendentes** e **Setores**.

O atendente entra com e-mail e senha. O RestGo guarda o token do plano da empresa e o usa para validar o acesso aos canais. Os canais, setores e atendimentos disponíveis dependem da empresa e das permissões da conta. Nas centrais legadas, o login continua exigindo uma conta ativa vinculada a um atendente e setor ativos.

## Operação

O login permanece no mesmo navegador ao fechar e reabrir o ChatGO publicado por HTTPS. O servidor do ChatGO guarda o token de renovação em um cookie `HttpOnly` e usa as rotas existentes de login, renovação e logout do RestGo. O prazo de renovação segue `AUTH_REFRESH_TOKEN_TTL_HOURS` no RestGo. **Sair da conta** encerra a sessão no navegador. Um reinício do RestGo também exige novo login.

- **Fila** mostra atendimentos disponíveis nos setores do atendente. Selecione uma conversa e clique em **Assumir**.
- **Meus** mostra os atendimentos atribuídos à sua conta. Use **Novo** para iniciar pelo número internacional ou abra uma conversa para responder, transferir ou encerrar.
- **Transferir** permite escolher a fila de um setor ativo ou um atendente vinculado ao setor.
- **Encerrados** guarda os encerramentos registrados desde a migração `000114`. Abra uma conversa para consultar o histórico ou reabrir quando estiver disponível.
- O chat aceita textos, citações e anexos. Use Enter para enviar e Shift + Enter para inserir uma quebra de linha. O rascunho fica em memória durante a sessão de trabalho.

O ChatGO recebe mensagens, recibos, mudanças na fila e eventos de conexão pelo WebSocket do RestGo. A presença do contato depende da opção da sessão e das informações disponibilizadas pelo WhatsApp. Login, ações e carregamento de histórico usam HTTP. Quando o WebSocket está indisponível, o aplicativo sincroniza por HTTP.

## Notificações

Clique no **sino** no cabeçalho da central. Em **Preferências**, escolha os avisos de mensagens recebidas e de atendimentos que entram na fila ou são atribuídos a você no canal selecionado. Clique em **Ativar avisos** e permita as notificações na janela do navegador. O convite pode ser adiado. Use **Testar notificação** para conferir a exibição na área de trabalho.

Com a central em foco, uma nova atividade aparece como aviso clicável. A conversa que você já está lendo não gera um novo alerta de mensagem. O sino reúne até 60 avisos recentes, permite marcar como lidos e abre o atendimento se a conta ainda tiver acesso. As notificações do sistema usam texto genérico para preservar a conversa na tela bloqueada.

Com **Fila e atribuições** e a entrega por Web Push ativadas, o sistema envia um lembrete a cada cinco minutos enquanto houver clientes aguardando nos seus setores do canal selecionado. Clicar no lembrete abre a fila.

Em **Preferências**, confira o estado da entrega **com o ChatGO fechado** antes de fechar as abas. O Web Push exige HTTPS (ou localhost para desenvolvimento), suporte do navegador, acesso ao serviço de push do navegador e um RestGo com as rotas de inscrição. O servidor verifica o acesso da conta, o setor, a atribuição e o plano do canal antes do envio. A entrega depende de o sistema permitir ao navegador receber notificações em segundo plano. No Windows, confira **Configurações → Sistema → Notificações** e o modo **Não incomodar** se o aviso não aparecer. Se o navegador tiver bloqueado a permissão, altere **Notificações** para **Permitir** nas permissões do site.

Fechar a aba mantém a inscrição durante a validade da sessão no RestGo. Sair da conta, perder o acesso ou expirar a sessão interrompe os envios. Ao reiniciar o RestGo, entre novamente no ChatGO para restabelecer a inscrição. O histórico da conversa e a fila continuam disponíveis para consulta na central mesmo que um aviso não seja entregue.

## Painel master

O responsável pela empresa acessa o painel master ao entrar no ChatGO. Para habilitar um atendente na central legada, use **WhatsApp → Atendentes** no RestGo com a migração `000122`, edite o cadastro e marque **Usuário master**. Os botões **Atendimentos**, **Contatos** e **Painel master** na barra lateral permitem alternar entre as áreas.

- **Visão geral** mostra a fila dos seus setores, seus atendimentos em andamento e seus encerramentos no canal selecionado. Clique em um indicador para abrir a lista completa na central ou em um contato para abrir a conversa. Acima de 50 registros o indicador exibe **50+**. Nesse caso, a distribuição por setor considera os primeiros 50 registros da fila.
- **Atendentes** mostra a equipe e permite alterar a assinatura, os setores e a situação do atendente. Na empresa, clique em **Convidar atendente** para gerar o código de entrada nos setores selecionados. Na central legada, **Adicionar atendente** permite buscar uma conta ativa por nome ou e-mail e vinculá-la aos setores.
- **Setores** permite criar e editar setores, definir nome e descrição, ativar ou desativar um setor e consultar os atendentes vinculados. Marque **Somente meus setores** para filtrar a lista.

Os cadastros de atendentes e setores valem para os canais da empresa, inclusive quando nenhum canal está selecionado. Nas centrais legadas, a gestão continua abrangendo a equipe legada. Essas duas abas exigem o RestGo com as rotas operacionais `/whatsapp/master/`. Desativar um atendente ou seu último setor ativo encerra o acesso dele ao ChatGO.

O ChatGO consulta o perfil ao entrar, ao voltar à aba e durante o uso. Se o RestGo retirar o perfil master, a próxima verificação fecha o painel e o atendente continua na central enquanto seu vínculo estiver ativo. Versões anteriores do RestGo que oferecem login de atendente e ainda omitem `user.isMaster` abrem a central de atendimento habitual.

### Reconectar o WhatsApp

Selecione o canal desconectado e clique em **Reconectar WhatsApp** no painel master. Se o vínculo com o telefone ainda estiver válido, o RestGo tenta retomar a conexão diretamente. Quando for necessário parear, o ChatGO exibe um QR Code. No telefone que usa esse número, abra **WhatsApp → Aparelhos conectados → Conectar um aparelho**, leia o código na tela e aguarde a confirmação da conexão. O código é temporário e o painel acompanha a renovação durante a tentativa.

Esse fluxo requer o RestGo com as rotas `/whatsapp/master/sessions/{slug}/`. Se a sessão foi desvinculada definitivamente, crie uma nova instância no RestGo para parear o telefone.

## Hospedar com Docker

Gere a imagem e defina `RESTGO_URL` ao iniciar o contêiner. A URL deve conter o protocolo e o endereço do RestGo, com a porta quando necessário. A mesma imagem pode ser usada em ambientes diferentes.

```powershell
docker build -t chatgo .
docker run -d --name chatgo --restart unless-stopped -p 8081:8080 -e RESTGO_URL=http://host.docker.internal:8080 chatgo
```

Abra `http://localhost:8081`. No Docker, `CHATGO_PORT` configura a porta interna do servidor e tem valor padrão `8080`. Para alterar somente a porta publicada no host, ajuste o primeiro número em `-p`.

O nível mínimo dos logs do Caddy é definido por `CHATGO_LOG_LEVEL`. O padrão é `ERROR`. Use `WARN` para incluir avisos, `INFO` para acompanhar a operação ou `DEBUG` para diagnóstico detalhado. No Docker, passe a variável com `-e CHATGO_LOG_LEVEL=WARN`. No EasyPanel, defina a variável no ambiente do serviço ChatGO e faça um novo deploy.

Para um RestGo executado no host do Docker Desktop, use o endereço `http://host.docker.internal` com a porta do RestGo. Se o RestGo estiver em outro contêiner, conecte ambos à mesma rede Docker e use o nome e a porta interna do serviço RestGo.

O Caddy serve o frontend e encaminha ao RestGo os caminhos e métodos usados pelo ChatGO, removendo o prefixo `/api`. Nas configurações Realtime do RestGo, autorize a origem pública do ChatGO, incluindo protocolo e porta quando necessário. Publique a central por HTTPS e habilite o upgrade WebSocket em `/api/realtime`. O navegador usa a sessão individual de cada atendente. Mantenha credenciais administrativas, chaves do servidor e credenciais de banco exclusivamente no RestGo.

## Hospedar sem Docker

Gere o frontend com `npm run build` e sirva `dist/`. No proxy reverso, aplique a mesma [lista de caminhos e métodos](proxy-routes.ts) usada pelo [Caddyfile](Caddyfile) da imagem Docker. Preserve o `Origin` do navegador e suporte upgrade WebSocket em `/api/realtime`. Se o destino for um RestGo em outro domínio, encaminhe o `Host` do RestGo e autorize a origem do ChatGO nas configurações Realtime.

## Contribuir

Instale as dependências com `npm ci`, faça a alteração e rode `npm run build` para verificar o TypeScript e a compilação de produção. Ao relatar problemas, use contatos e conversas fictícios. Informe falhas de segurança aos mantenedores em privado e mantenha tokens, QR Codes de pareamento e dados de clientes fora de issues e pull requests.

## Licença

O código do ChatGO é distribuído sob a [licença MIT](LICENSE). O RestGo é um serviço separado, com seus próprios termos. A distribuição web e a imagem Docker incluem `LICENSE.txt` e `THIRD-PARTY-LICENSES.txt` com os avisos do ChatGO e das dependências do frontend.
