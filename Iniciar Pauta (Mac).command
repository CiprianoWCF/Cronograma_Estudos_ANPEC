#!/bin/zsh
cd "$(dirname "$0")" || exit 1

PORT=3456
URL="http://127.0.0.1:$PORT"
LOG_DIR="$HOME/Library/Logs/Cronograma ANPEC"
LOG_FILE="$LOG_DIR/server.log"

umask 077
mkdir -p "$LOG_DIR"
chmod 700 "$LOG_DIR"

is_anpec_healthy() {
  curl -sf --max-time 1 "$URL/api/health" 2>/dev/null | grep -q '"app":"cronograma-anpec"'
}

if lsof -u "$USER" -iTCP:$PORT -sTCP:LISTEN -t >/dev/null 2>&1; then
  if is_anpec_healthy; then
    open "$URL"
    exit 0
  fi
  echo "Erro: a porta $PORT já está em uso por outro processo."
  exit 1
fi

nohup node server.mjs >"$LOG_FILE" 2>&1 &
SERVER_PID=$!

for _ in {1..20}; do
  if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    echo "Erro: falha ao iniciar o servidor na porta $PORT. Verifique $LOG_FILE."
    exit 1
  fi
  if is_anpec_healthy; then
    open "$URL"
    exit 0
  fi
  sleep 0.25
done

echo "Erro: o servidor não respondeu em $URL dentro do tempo esperado."
exit 1
