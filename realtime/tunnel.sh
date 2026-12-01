#!/bin/zsh
set -u

ROOT=${0:A:h:h}
REALTIME=$ROOT/realtime
TUNNEL_PHP=$ROOT/wp-config-tunnel.php
LAN_ORIGINS="http://localhost,http://192.168.31.22"
LOG_DIR=$(mktemp -d)

wait_url() {
  local url=""
  for _ in {1..60}; do
    url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG_DIR/$1.log" | grep -v '//api\.' | head -1)
    [[ -n $url ]] && { echo $url; return 0; }
    sleep 0.5
  done
  return 1
}

restart_realtime() {
  sed -i '' "s|^DW_REALTIME_ORIGINS=.*|DW_REALTIME_ORIGINS=$1|" "$REALTIME/.env"
  local pid=$(lsof -tiTCP:8787 -sTCP:LISTEN)
  [[ -n $pid ]] && kill $pid && sleep 1
  (cd "$REALTIME" && nohup node --env-file=.env server.mjs >"$LOG_DIR/realtime.log" 2>&1 &)
}

cleanup() {
  kill $WEB_PID $WS_PID 2>/dev/null
  rm -f "$TUNNEL_PHP"
  restart_realtime "$LAN_ORIGINS"
  echo "\nTunnel closed, LAN config restored."
  exit 0
}

cloudflared tunnel --no-autoupdate --url http://localhost:80 >"$LOG_DIR/web.log" 2>&1 &
WEB_PID=$!
cloudflared tunnel --no-autoupdate --url http://localhost:8787 >"$LOG_DIR/ws.log" 2>&1 &
WS_PID=$!
trap cleanup INT TERM

WEB_URL=$(wait_url web) || { echo "Web tunnel failed:"; cat "$LOG_DIR/web.log"; cleanup; }
WS_URL=$(wait_url ws) || { echo "Realtime tunnel failed:"; cat "$LOG_DIR/ws.log"; cleanup; }
WEB_HOST=${WEB_URL#https://}

cat >"$TUNNEL_PHP" <<PHP
<?php
if ( ( \$_SERVER['HTTP_HOST'] ?? '' ) === '$WEB_HOST' ) {
	\$_SERVER['HTTPS'] = 'on';
	define( 'WP_HOME', '$WEB_URL' );
	define( 'DIGITAL_WORLD_REALTIME_URL', '${WS_URL/https:/wss:}' );
}
PHP

restart_realtime "$LAN_ORIGINS,$WEB_URL"

echo "Open on the phone: $WEB_URL"
echo "Realtime:          ${WS_URL/https:/wss:}"
echo "Logs:              $LOG_DIR"
echo "Ctrl+C to close the tunnel."
wait
