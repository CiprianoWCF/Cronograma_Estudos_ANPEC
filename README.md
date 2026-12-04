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
