#!/bin/sh
# Быстрая установка luci-app-awg-pbr (AWG Split Routing).
# Определяет менеджер пакетов (apk на OpenWrt 25.x, opkg на 24.10),
# добавляет ключ подписи и репозиторий feed, затем ставит пакет.
# Однострочник: sh -c "$(wget -qO- https://brooklyn2001.github.io/luci-app-awg-pbr/install.sh)"
set -e

BASE_URL="https://brooklyn2001.github.io/luci-app-awg-pbr"
# Для OpenWrt 25.x (apk) репозиторий указывает на индекс packages.adb в каталоге
# версии (25.12), а НЕ на корень BASE_URL: иначе apk дописывает <arch>/ к каталогу
# и не находит индекс (feed не разложен по архитектурам). Рабочий формат проверен.
APK_FEED_URL="$BASE_URL/25.12/packages.adb"
APK_KEY_URL="$BASE_URL/keys/awg-pbr-apk.pem"
OPKG_KEY_URL="$BASE_URL/keys/awg-pbr-opkg.pub"

# Пакет требует заранее настроенный VPN-интерфейс (AmneziaWG/WireGuard): имя
# интерфейса берётся из сети, а не хардкодится. Если такого интерфейса нет,
# установку прерываем и сообщаем пользователю, что его нужно настроить сначала.
echo "==> Проверка наличия VPN-интерфейса (AmneziaWG/WireGuard)..."
VPN_IFACE=$(uci show network 2>/dev/null | awk -F'[.=]' '
  /^network\.[^.]+\.proto=/ {
    iface=$2; proto=$4;
    gsub(/[[:space:]]+$/,"",proto); gsub(/\x27/,"",proto);
    if (proto=="amneziawg" || proto=="wireguard") { print iface; exit }
  }')
if [ -z "$VPN_IFACE" ]; then
  echo "[ОШИБКА] На роутере не найден VPN-интерфейс AmneziaWG/WireGuard." >&2
  echo "        Пакет luci-app-awg-pbr требует уже настроенный VPN-интерфейс" >&2
  echo "        (в Сеть -> Интерфейсы должен существовать интерфейс с протоколом" >&2
  echo "        AmneziaWG или WireGuard, например AWG1 или wg0)." >&2
  echo "        Настройте VPN-интерфейс и повторите установку." >&2
  exit 1
fi
echo "    Найден VPN-интерфейс: $VPN_IFACE"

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

if [ "$PKGMGR" = "apk" ]; then
  echo "==> Добавление ключа подписи и репозитория (apk)..."
  wget -qO /etc/apk/keys/awg-pbr-apk.pem "$APK_KEY_URL"
  grep -qF "$APK_FEED_URL" /etc/apk/repositories.d/customfeeds.list 2>/dev/null || \
    echo "$APK_FEED_URL" >> /etc/apk/repositories.d/customfeeds.list
  echo "==> apk update && apk add luci-app-awg-pbr..."
  apk update
  apk add luci-app-awg-pbr
else
  echo "==> Добавление ключа подписи и репозитория (opkg)..."
  wget -qO /tmp/awg-pbr-opkg.pub "$OPKG_KEY_URL"
  mv /tmp/awg-pbr-opkg.pub "/etc/opkg/keys/$(usign -F -p /tmp/awg-pbr-opkg.pub)"
  grep -q "$BASE_URL" /etc/opkg/customfeeds.conf 2>/dev/null || \
    echo "src/gz awg_pbr $BASE_URL" >> /etc/opkg/customfeeds.conf
  echo "==> Установка dnsmasq-full (взамен dnsmasq)..."
  opkg update
  if opkg list-installed dnsmasq | grep -q '^dnsmasq '; then
    opkg remove dnsmasq
  fi
  opkg install dnsmasq-full
  opkg install luci-app-awg-pbr
fi

echo "==> Готово. Обновите страницу LuCI (Ctrl+F5) и откройте Службы -> AWG Split Routing."
