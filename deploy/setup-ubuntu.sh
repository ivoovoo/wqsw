#!/usr/bin/env bash
set -euo pipefail

echo "=== 1. Обновление Ubuntu и установка Docker ==="
apt-get update -y
apt-get install -y ca-certificates curl gnupg openssl ufw git

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi

echo "=== 2. Настройка файрвола UFW (SSH, HTTP, HTTPS) ==="
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "=== 3. Подготовка deploy/.env ==="
if [ ! -f deploy/.env ]; then
  cp deploy/.env.production.example deploy/.env
fi

# Автогенерация пустых секретов, чтобы docker compose не падал на пустых значениях
set_if_empty() {
  local key="$1"
  local val="$2"
  if ! grep -q "^${key}=.\+" deploy/.env; then
    sed -i "/^${key}=/d" deploy/.env
    echo "${key}=${val}" >> deploy/.env
  fi
}

set_if_empty "POSTGRES_PASSWORD" "$(openssl rand -hex 16)"
set_if_empty "SESSION_SECRET" "$(openssl rand -hex 32)"
set_if_empty "ADMIN_PASSCODE" "wqsw$(openssl rand -hex 4)"
chmod 600 deploy/.env

set -a
source deploy/.env
set +a

if [ -z "${TELEGRAM_BOT_TOKEN:-}" ]; then
  echo "ВНИМАНИЕ: TELEGRAM_BOT_TOKEN пуст в deploy/.env! Впишите токен от @BotFather и перезапустите скрипт."
  exit 1
fi

echo "=== 4. Выпуск SSL-сертификата ==="
mkdir -p deploy/ssl
# Останавливаем старый nginx на 80 порту, чтобы certbot мог пройти проверку
docker stop wqsw_nginx 2>/dev/null || true

if [ -n "${DOMAIN:-}" ] && [ -n "${CERTBOT_EMAIL:-}" ]; then
  apt-get install -y certbot
  certbot certonly --standalone --non-interactive --agree-tos \
    -m "${CERTBOT_EMAIL}" -d "${DOMAIN}" || true
  if [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
    cp "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" deploy/ssl/fullchain.pem
    cp "/etc/letsencrypt/live/${DOMAIN}/privkey.pem" deploy/ssl/privkey.pem
    echo "SSL Let's Encrypt выпущен для ${DOMAIN}"
  fi
fi

if [ ! -f deploy/ssl/fullchain.pem ]; then
  echo "Генерация TLS-сертификата для IP-адреса сервера..."
  SERVER_IP=$(curl -s ifconfig.me || echo "127.0.0.1")
  openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
    -keyout deploy/ssl/privkey.pem \
    -out deploy/ssl/fullchain.pem \
    -subj "/CN=${SERVER_IP}" \
    -addext "subjectAltName=IP:${SERVER_IP}"
fi

echo "=== 5. Запуск Docker Compose стека WQSW ==="
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build

echo "=== 6. Загрузка локальной модели и сборка скрытого профиля wqsw-core ==="
BASE_MODEL="${OLLAMA_BASE_MODEL:-qwen2.5:3b}"
docker exec wqsw_ollama ollama pull "${BASE_MODEL}"
sed -i "s|^FROM .*|FROM ${BASE_MODEL}|" deploy/Modelfile
docker exec wqsw_ollama ollama create wqsw-core -f /Modelfile

echo "=== 7. Проверка запущенных сервисов ==="
docker compose -f deploy/docker-compose.yml ps
curl -sk https://127.0.0.1/api/health && echo ""
echo "Готово! Откройте https://${DOMAIN:-$(curl -s ifconfig.me)} в браузере."
echo "Пароль админки указан в deploy/.env (ADMIN_PASSCODE)."
