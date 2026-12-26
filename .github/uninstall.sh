#!/bin/sh
# Быстрая деинсталляция luci-app-awg-pbr (AWG Split Routing).
# Снимает пакет и убирает feed/ключ подписи, добавленные install.sh.
# Однострочник: sh -c "$(wget -qO- https://brooklyn2001.github.io/luci-app-awg-pbr/uninstall.sh)"
set -e

BASE_URL="https://brooklyn2001.github.io/luci-app-awg-pbr"

echo "==> Определение менеджера пакетов..."
if command -v apk >/dev/null 2>&1; then
  PKGMGR=apk
elif command -v opkg >/dev/null 2>&1; then
  PKGMGR=opkg
else
  echo "[ОШИБКА] Не найден ни apk, ни opkg." >&2
  exit 1
fi
echo "    Обнаружен: $PKGMGR"

echo "==> Удаление пакета..."
if [ "$PKGMGR" = "apk" ]; then
  apk del luci-app-awg-pbr || true
  rm -f /etc/apk/keys/awg-pbr-apk.pem
  sed -i '\|'"$BASE_URL"'|d' /etc/apk/repositories.d/customfeeds.list 2>/dev/null || true
else
  opkg remove luci-app-awg-pbr || true
  rm -f /etc/opkg/keys/awg-pbr-opkg.pub
  sed -i '\|'"$BASE_URL"'|d' /etc/opkg/customfeeds.conf 2>/dev/null || true
  echo "    Примечание: dnsmasq-full оставлен установленным." >&2
  echo "    Откат на базовый dnsmasq вручную: opkg remove dnsmasq-full && opkg install dnsmasq" >&2
  echo "    (только если dnsmasq-full больше не нужен другим пакетам)." >&2
fi

echo "==> Готово. luci-app-awg-pbr удалён."
