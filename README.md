# Cronograma ANPEC — Planejador de Estudos e Rotina

Aplicativo desktop local (macOS e Windows) para organização de horários em blocos de 15 minutos, acompanhamento oficial de disciplinas, módulos, aulas e listas da ANPEC, controle de tempo e exportação de relatórios em PDF/PNG.

## Onde ficam salvos os seus dados
Todos os dados são gravados localmente no computador (sem nuvem, sem login e sem custos):
- **macOS (app desktop):** `~/Library/Application Support/Cronograma ANPEC/pauta-data.json`
- **Windows (app desktop):** `%APPDATA%\Cronograma ANPEC\pauta-data.json`
- **Modo servidor local (`npm start`):** `./data/pauta-data.json`

## Como gerar o `.exe` para Windows (gratuito via GitHub Actions)
1. Suba este projeto para um repositório no GitHub (público ou privado).
2. No GitHub, abra a aba **Actions** → **Build Desktop (Windows e macOS)** → clique em **Run workflow**.
3. Ao concluir (~2 minutos), baixe o artefato **Cronograma-ANPEC-Windows** contendo:
   - `Cronograma-ANPEC-Windows-Portable.exe` (abre direto sem instalar nada);
   - `Cronograma-ANPEC-Windows-Instalador.exe` (instalador com atalho na Área de Trabalho).

> **Nota de primeira abertura (apps pessoais sem assinatura paga):**
> - No **macOS**, na primeira vez clique com o botão direito em `Cronograma ANPEC.app` → **Abrir** (ou libere em *Ajustes do Sistema → Privacidade e Segurança*).
> - No **Windows**, se o SmartScreen aparecer, clique em **Mais informações → Executar assim mesmo**.

## API HTTP Local (porta 8080) e Tailscale

O app desktop inicia automaticamente uma API HTTP local junto com o aplicativo e a encerra ao sair:

- **Porta fixa:** `8080`
- **Endereços em escuta:** apenas `127.0.0.1` e, quando o Tailscale estiver ativo no Mac, o IP privado do Tailscale (`100.64.0.0/10`). Nunca escuta em `0.0.0.0`.
- **Autenticação:** todas as rotas (exceto `GET /health`) exigem `Authorization: Bearer <token>`.
- **Onde consultar o token:** gerado na primeira execução com permissão `600` em `~/Library/Application Support/Cronograma ANPEC/api-token` (ou no menu **Janela → API Local (porta 8080)... → Copiar Token**).
- **IP do Tailscale no Mac:** execute `tailscale ip -4`.
- **Persistência:** toda alteração grava atomicamente no mesmo `pauta-data.json` (criando backup `pauta-data.json.bak` antes) e atualiza a interface aberta em tempo real.

### Endpoints disponíveis
- `GET /health` *(público)* — status da API (`{"ok":true,"app":"cronograma-anpec","version":2}`)
- `GET /pauta` — retorna o `pauta-data.json` completo
- `GET /questions`, `POST /questions`, `PATCH /questions/{id}`, `DELETE /questions/{id}`
- `GET /blocks`, `POST /blocks`, `PATCH /blocks/{id}`, `DELETE /blocks/{id}`
- `PATCH /progress/{chave}` *(ex: `Mat|1|1` ou `Mat%7C1%7C1`)*
- `PATCH /settings`

> Valores válidos de `difficulty`: `facil`, `media` (também aceita `medio`, salvo como `media`) ou `dificil` — **sem acento**.

### Testes rápidos com `curl`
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

# 4. Validação de acento (deve retornar 400)
curl -i -X POST http://127.0.0.1:8080/questions \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"disciplineId":"macro","moduleId":"macro-6","phase":"praticando","questionRef":"2006/Q10","difficulty":"média"}'

# 5. Sem token (deve retornar 401)
curl -i http://127.0.0.1:8080/questions
```
