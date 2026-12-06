# Cronograma ANPEC

![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24%2B-339933?logo=node.js&logoColor=white)
![Platforms](https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows-0F172A)
![License](https://img.shields.io/badge/License-MIT-blue)

Aplicativo desktop local (**macOS** e **Windows**) para planejamento de estudos voltado ao exame da **ANPEC**, com visual inspirado no **macOS 27 (Liquid Glass)**, grade semanal em blocos de 15 minutos, catálogo oficial de disciplinas e módulos, cronômetro integrado, banco de questões paginado de 10 em 10 por dificuldade, painel analítico com exportação em PDF/PNG e API HTTP local para automação segura.

---

## Principais Funcionalidades

- **Grade Semanal (blocos de 15 min):** planejamento visual de blocos de estudo e rotina pessoal com arrastar/soltar, metas semanais por disciplina e cópia da semana anterior.
- **Catálogo Oficial ANPEC:** acompanhamento completo de **Matemática**, **Estatística**, **Microeconomia** e **Macroeconomia**, com tópicos, listas (`L1`/`L2`), prioridades (*Extensivo* / *Intensivo*) e marcação de revisão.
- **Cronômetro Integrado:** modo livre e Pomodoro (25/50 min) na barra inferior em estilo *Liquid Glass*, vinculado diretamente aos blocos da grade semanal.
- **Revisões por Módulo em 3 Etapas (FSRS-5 do Anki):** aba dedicada **Revisões** separando a revisão do módulo no **Aprendendo** (sem listas do Praticando — com opção de pausar quando avançar para modo somente Praticando), depois **Praticando · Lista 1** e **Praticando · Lista 2**, com intervalos dinâmicos calibrados para módulos completos (`3 / 7 / 14 / 30 dias` em 90%), marcação dos dias no calendário e reserva automática de 4h **apenas nas semanas com revisões vencendo** (no modo `auto`, considera os 7 dias da semana incluindo sáb/dom; blocos ajustados manualmente mantêm dia/horário escolhidos e continuam recebendo atualização dos módulos da semana).
- **Aba de Questões & Painel Analítico:** histórico pesquisável de questões (`AAAA/Qn`) paginado em blocos de 10 em 10, classificadas em *Fácil*, *Média* e *Difícil*, separação interna *Geral / Aprendendo / Praticando*, gráficos de pizza de dificuldade por disciplina e módulo, curva de evolução e exportação de relatório em **PDF** e **PNG**.
- **100% Offline & Privado:** sem nuvem, sem login e sem telemetria. Todos os dados ficam gravados localmente no computador.
- **API HTTP Local (porta `8080`):** permite que assistentes e scripts locais ou via **Tailscale** leiam e atualizem o cronograma com validação estrita, escrita atômica e atualização da interface em tempo real.

---

## Estrutura do Projeto

```text
pauta-agenda/
├── electron/
│   ├── main.mjs          # Processo principal Electron, janelas, atalhos e menu
│   └── local-api.mjs     # Servidor HTTP local (porta 8080, Bearer auth, Tailscale)
├── public/
│   ├── index.html        # Interface principal (macOS 27 Liquid Glass)
│   ├── styles.css        # Design system macOS 27 (SF Pro, Liquid Glass, tokens)
│   └── js/               # Módulos ES (estado, catálogo ANPEC, gráficos, SSE)
├── server.mjs            # Servidor interno da UI, persistência atômica e canal SSE
├── package.json          # Scripts e configuração do electron-builder
└── .github/workflows/    # Build automatizado para Windows e macOS (GitHub Actions)
```

---

## Como Executar Localmente

Pré-requisitos: **Node.js 20+** e **npm**.

```bash
# Instalar dependências
npm install

# Executar em modo aplicativo desktop (Electron)
npm run dev:desktop

# Ou executar apenas o servidor web local (http://127.0.0.1:3456)
npm start
```

---

## Gerar Instaladores (macOS e Windows)

### Localmente
```bash
# macOS (.app e .dmg em dist/)
npm run build:mac

# Windows (.exe portátil e instalador NSIS em dist/)
npm run build:win
```

### Via GitHub Actions (gratuito)
1. No GitHub, abra a aba **Actions** → **Build Desktop (Windows e macOS)** → **Run workflow**.
2. Ao concluir, baixe os artefatos **Cronograma-ANPEC-Windows** ou **Cronograma-ANPEC-macOS**.

> **Nota de primeira abertura (apps sem assinatura paga):**
> - **macOS:** clique com o botão direito em `Cronograma ANPEC.app` → **Abrir** (ou libere em *Ajustes do Sistema → Privacidade e Segurança*).
> - **Windows:** se o SmartScreen aparecer, clique em **Mais informações → Executar assim mesmo**.

---

## Onde Ficam Salvos os Dados

- **macOS (app desktop):** `~/Library/Application Support/Cronograma ANPEC/pauta-data.json`
- **Windows (app desktop):** `%APPDATA%\Cronograma ANPEC\pauta-data.json`
- **Modo servidor web (`npm start`):** `./data/pauta-data.json`

---

## API HTTP Local (porta `8080`) e Tailscale

O app desktop inicia automaticamente uma API HTTP local junto com o aplicativo e a encerra ao sair:

- **Porta fixa:** `8080`
- **Endereços em escuta:** `127.0.0.1` e, quando o Tailscale estiver ativo, os IPs privados do Tailscale (`100.64.0.0/10` e `fd7a:115c:a1e0::/48`). Nunca escuta em `0.0.0.0`.
- **Autenticação:** todas as rotas (exceto `GET /health`) exigem `Authorization: Bearer <token>`.
- **Token e logs:** gerados automaticamente com permissão `600` em `~/Library/Application Support/Cronograma ANPEC/` (`api-token` e `api-access.log`), também acessíveis pelo menu **Janela → API Local (porta 8080)...**.
- **IP do Tailscale no Mac:** execute `tailscale ip -4`.
- **Persistência:** toda alteração grava atomicamente no mesmo `pauta-data.json` (com backup `pauta-data.json.bak`) e atualiza a interface aberta em tempo real via SSE.

### Endpoints disponíveis
| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/health` | Status da API *(público)* |
| `GET` | `/pauta` | Retorna o `pauta-data.json` completo |
| `GET` / `POST` | `/questions` | Lista ou cria uma/várias questões (`qlog-*`) |
| `PATCH` / `DELETE` | `/questions/{id}` | Atualiza ou remove uma questão |
| `GET` / `POST` | `/blocks` | Lista ou cria blocos da grade (`blk-*`) |
| `PATCH` / `DELETE` | `/blocks/{id}` | Atualiza ou remove um bloco |
| `PATCH` | `/progress/{chave}` | Atualiza progresso de um item (ex: `Mat\|1\|1`) |
| `PATCH` | `/settings` | Atualiza configurações do app |

> Valores válidos de `difficulty`: `facil`, `media` (também aceita `medio`, salvo como `media`) ou `dificil` — **sem acento**.

### Exemplos com `curl`
```bash
TOKEN=$(cat "$HOME/Library/Application Support/Cronograma ANPEC/api-token")

# 1. Health (200 sem token)
curl -i http://127.0.0.1:8080/health

# 2. Listar questões com token (200)
curl -i -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8080/questions

# 3. Registrar questão (201)
curl -i -X POST http://127.0.0.1:8080/questions \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"disciplineId":"macro","moduleId":"macro-6","phase":"praticando","questionRef":"2006/Q9","difficulty":"media"}'

# 4. Validação de acento (retorna 400)
curl -i -X POST http://127.0.0.1:8080/questions \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"disciplineId":"macro","moduleId":"macro-6","phase":"praticando","questionRef":"2006/Q10","difficulty":"média"}'

# 5. Sem token (retorna 401)
curl -i http://127.0.0.1:8080/questions
```

---

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](LICENSE) para mais detalhes.
