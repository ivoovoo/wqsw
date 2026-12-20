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

echo "=== 3. Проверка deploy/.env ==="
if [ ! -f deploy/.env ]; then
  echo "Создайте deploy/.env из шаблона deploy/.env.production.example перед запуском!"
  exit 1
fi

set -a
source deploy/.env
set +a

echo "=== 4. Выпуск SSL-сертификата ==="
mkdir -p deploy/ssl
if [ -n "${DOMAIN:-}" ] && [ -n "${CERTBOT_EMAIL:-}" ]; then
  apt-get install -y certbot
  certbot certonly --standalone --non-interactive --agree-tos \
    -m "${CERTBOT_EMAIL}" -d "${DOMAIN}" || true
  if [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
    cp "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" deploy/ssl/fullchain.pem
    cp "/etc/letsencrypt/live/${DOMAIN}/privkey.pem" deploy/ssl/privkey.pem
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

echo "=== 5. Запуск Docker Compose стека WQSW (100% локальные модели) ==="
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build

echo "=== 6. Загрузка локальной модели и сборка скрытого профиля wqsw-core ==="
BASE_MODEL="${OLLAMA_BASE_MODEL:-qwen2.5:3b}"
docker exec wqsw_ollama ollama pull "${BASE_MODEL}"
sed -i "s|^FROM .*|FROM ${BASE_MODEL}|" deploy/Modelfile
docker exec wqsw_ollama ollama create wqsw-core -f /Modelfile

echo "=== Готово! Платформа WQSW и Telegram-бот запущены локально по HTTPS ==="
