#!/bin/bash
# Hermes Telegram Task Bridge
# Polls owner-tasks.json from STB server every 30 seconds
# Executes pending tasks via Hermes Agent on laptop
#
# --- KREDENSIAL TIDAK DISIMPAN DI FILE INI ---
# Pilih salah satu sumber, lalu export sebelum menjalankan script:
#   1) SSH key (disarankan):
#        export STB_HOST=192.168.0.203 STB_USER=root STB_SSH_KEY="$HOME/.ssh/id_stb"
#   2) Password (butuh sshpass):
#        export STB_HOST=192.168.0.203 STB_USER=root STB_PASS='...'
#   3) File env di luar repo, mis. ~/.stb-bridge.env (chmod 600) berisi baris di atas.
#      Path lain bisa dipakai lewat STB_BRIDGE_ENV.
ENV_FILE="${STB_BRIDGE_ENV:-$HOME/.stb-bridge.env}"
if [ -f "$ENV_FILE" ]; then
    # shellcheck disable=SC1090
    . "$ENV_FILE"
fi

: "${STB_HOST:?STB_HOST belum diset (contoh: export STB_HOST=192.168.0.203)}"
STB_USER="${STB_USER:-root}"
STB_TARGET="${STB_USER}@${STB_HOST}"

SSH_OPTS=(-o StrictHostKeyChecking=no -o ConnectTimeout=10)
if [ -n "${STB_SSH_KEY:-}" ]; then
    [ -r "$STB_SSH_KEY" ] || { echo "STB_SSH_KEY tidak bisa dibaca: $STB_SSH_KEY" >&2; exit 1; }
    SSH_OPTS+=(-i "$STB_SSH_KEY")
elif [ -n "${STB_PASS:-}" ]; then
    command -v sshpass >/dev/null 2>&1 || { echo "sshpass tidak terpasang; pakai STB_SSH_KEY" >&2; exit 1; }
else
    echo "Butuh STB_SSH_KEY (disarankan) atau STB_PASS; lihat komentar kredensial di atas." >&2
    exit 1
fi

# Pembungkus: memakai password hanya kalau STB_PASS diisi, selain itu SSH key/agent.
stb_scp() { # stb_scp <remote_path> <local_path>
    if [ -n "${STB_PASS:-}" ]; then
        sshpass -p "$STB_PASS" scp "${SSH_OPTS[@]}" "$STB_TARGET:$1" "$2"
    else
        scp "${SSH_OPTS[@]}" "$STB_TARGET:$1" "$2"
    fi
}
stb_ssh() { # stb_ssh <remote_command>
    if [ -n "${STB_PASS:-}" ]; then
        sshpass -p "$STB_PASS" ssh "${SSH_OPTS[@]}" "$STB_TARGET" "$1"
    else
        ssh "${SSH_OPTS[@]}" "$STB_TARGET" "$1"
    fi
}

QUEUE_LOCAL="/Users/ryankptr/tembak-paket-app/tembak-paket-app/backend/owner-tasks-local.json"
STB_QUEUE="/www/wwwroot/ry-itsolutions/tembak-paket-app/backend/owner-tasks.json"

while true; do
  # Pull queue from STB
  stb_scp "$STB_QUEUE" "$QUEUE_LOCAL" 2>/dev/null
  
  if [ -f "$QUEUE_LOCAL" ]; then
    # Check for pending tasks
    PENDING=$(python3 -c "
import json, sys
try:
    tasks = json.load(open('$QUEUE_LOCAL'))
    pending = [t for t in tasks if t.get('status') == 'pending']
    if pending:
        print(pending[0]['id'] + '|||' + pending[0]['command'] + '|||' + pending[0].get('sender','Owner'))
except:
    pass
" 2>/dev/null)
    
    if [ -n "$PENDING" ]; then
      TASK_ID=$(echo "$PENDING" | cut -d'|||' -f1)
      COMMAND=$(echo "$PENDING" | cut -d'|||' -f2)
      SENDER=$(echo "$PENDING" | cut -d'|||' -f3)
      
      echo "[$(date)] Processing task $TASK_ID from $SENDER: $COMMAND"
      
      # Mark as processing on STB
      stb_ssh "
        python3 -c \"
import json
tasks = json.load(open('$STB_QUEUE'))
for t in tasks:
    if t['id'] == '$TASK_ID':
        t['status'] = 'processing'
json.dump(tasks, open('$STB_QUEUE','w'), indent=2)
\"" 2>/dev/null
      
      echo "Task queued for Hermes: $COMMAND"
      # Write command to a file Hermes can pick up
      echo "$COMMAND" > /Users/ryankptr/tembak-paket-app/tembak-paket-app/backend/hermes-pending-command.txt
    fi
  fi
  
  sleep 30
done
