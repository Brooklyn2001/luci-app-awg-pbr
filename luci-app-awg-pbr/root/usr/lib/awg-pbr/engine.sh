#!/bin/sh

# shellcheck disable=SC1091  # системная библиотека OpenWrt недоступна при линте
. /lib/functions.sh

LISTS_DIR="/etc/pbr_lists"
DNSMASQ_OUT="/etc/dnsmasq.d/pbr_custom.conf"
PROGRESS_FILE="/tmp/awg_pbr_progress"
P="https:"

mkdir -p "$LISTS_DIR" /etc/dnsmasq.d

config_load awg-pbr
config_get ENABLED global enabled "1"
config_get IFACE global interface ""
config_get DOH_PORT global doh_port "5053"
config_get TG_CIDR global telegram_cidr "1"
config_get STUB_PREFIXES global stub_prefixes "188.186."
config_get CRON_MODE global cron_mode ""
config_get CRON_TIME global cron_time "04:30"
config_get CRON_WEEKDAY global cron_weekday "0"
config_get CRON_SCHEDULE global cron_schedule "30 4 * * *"

# VPN-интерфейсы определяются АВТОМАТИЧЕСКИ из сети: пакет не знает имён заранее
# (интерфейсов может быть несколько, названия любые — awg0, wg0 итп). Ищем все
# интерфейсы с proto amneziawg или wireguard; первый из них — основной.
detect_vpn_ifaces() {
  uci show network 2>/dev/null | awk -F'[.=]' '
    /^network\.[^.]+\.proto=/ {
      iface=$2; proto=$4;
      gsub(/[[:space:]]+$/,"",proto); gsub(/\x27/,"",proto);
      if (proto=="amneziawg" || proto=="wireguard") print iface;
    }'
}
detect_primary_iface() { detect_vpn_ifaces | head -n1; }

# Все реально существующие VPN-интерфейсы (без дублей, пустого значения).
ALL_VPN="$(detect_vpn_ifaces | sort -u | tr '\n' ' ' | sed 's/ *$//')"
if [ -z "$IFACE" ] || ! echo " $ALL_VPN " | grep -q " $IFACE "; then
  # Заявленный в конфиге интерфейс пуст или является фантомом (нет в сети) —
  # берём первый реальный как основной.
  IFACE="$(detect_primary_iface)"
fi

# Пул интерфейсов: основной + list interfaces из конфига + все реальные VPN
# (без дублей). Фантомные имена (которых нет в сети) отбрасываются.
IFACES=""
add_iface() {
  case " $IFACES " in
    *" $1 "*) ;;
    *) [ -n "$1" ] && IFACES="$IFACES $1" ;;
  esac
}
add_iface "$IFACE"
config_list_foreach global interfaces add_iface
for _i in $ALL_VPN; do add_iface "$_i"; done
IFACES="$(printf '%s' "$IFACES" | tr -s ' ' | sed 's/^ *//;s/ *$//')"

# 'tr A-Z a-z' вместо tr [:upper:] [:lower:] — BusyBox не поддерживает классы POSIX.
# shellcheck disable=SC2019,SC2018  # намеренно строки A-Z/a-z: BusyBox tr без POSIX-классов
iface_suffix() { echo "$1" | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9]/_/g'; }

# Суффикс сета доменов: основной интерфейс — user, дополнительные — user_<iface>.
dom_set() {
  if [ "$1" = "$IFACE" ]; then
    echo "pbr_${1}_4_dst_ip_user"
  else
    echo "pbr_${1}_4_dst_ip_user_$(iface_suffix "$1")"
  fi
}

# Суффикс CIDR-политики: основной интерфейс — legacy-имя cidr_lists,
# дополнительные — cidr_lists_<iface> (уникальные секции pbr).
cidr_set() {
  if [ "$1" = "$IFACE" ]; then
    echo "pbr_${1}_4_dst_ip_cidr_lists"
  else
    echo "pbr_${1}_4_dst_ip_cidr_lists_$(iface_suffix "$1")"
  fi
}


# Миграция плоской раскладки файлов (до 2.0) в per-interface каталоги.
migrate_lists_layout() {
  local d="${LISTS_DIR}/${IFACE}" f
  [ -d "$d" ] && return 0
  mkdir -p "$d"
  for f in opencck_auto.txt custom_list.txt ext_custom.txt ext_custom.cidr cdn_subnets.cidr; do
    [ -f "${LISTS_DIR}/$f" ] && mv "${LISTS_DIR}/$f" "$d/$f"
  done
}
migrate_lists_layout

for iface in $IFACES; do
  mkdir -p "${LISTS_DIR}/${iface}"
  [ -f "${LISTS_DIR}/${iface}/custom_list.txt" ] || touch "${LISTS_DIR}/${iface}/custom_list.txt"
done

check_offloading() {
  local sw_off hw_off
  sw_off=$(uci -q get firewall.@defaults[0].flow_offloading || echo "0")
  hw_off=$(uci -q get firewall.@defaults[0].flow_offloading_hw || echo "0")
  if [ "$sw_off" = "1" ] || [ "$hw_off" = "1" ]; then
    echo "[ВНИМАНИЕ] Включен Flow Offloading в настройках фаервола! Это нарушает работу nftables/pbr."
  fi
}

check_dnsmasq() {
  if ! dnsmasq -v 2>/dev/null | grep -qi nftset; then
    echo "[ОШИБКА] dnsmasq не поддерживает nftset. Установите dnsmasq-full (заменив базовый dnsmasq), иначе доменная маршрутизация не заработает."
  fi
}
ensure_ip_full() {
  if [ -x /usr/libexec/ip-full ] && [ "$(readlink /sbin/ip 2>/dev/null)" != "/usr/libexec/ip-full" ]; then
    ln -sf /usr/libexec/ip-full /sbin/ip
    echo "[OK] Восстановлен симлинк /sbin/ip -> /usr/libexec/ip-full."
  fi
}

# Политики pbr для каждого используемого интерфейса: без них pbr не создаст
# сеты и маршруты. Основной интерфейс — legacy-имена user/cidr_lists.
ensure_pbr_policies() {
    local changed=0 iface suf sup_list
  # pbr в OpenWrt по умолчанию отключён (option enabled '0'): без включения
  # сервиса политики мертвы — ни цепочек mangle, ни fwmark-правил ip rule,
  # и выборочная маршрутизация не работает вообще.
  if [ "$(uci -q get pbr.config.enabled)" != "1" ]; then
    uci -q get pbr.config >/dev/null 2>&1 || uci set pbr.config='pbr'
    uci set pbr.config.enabled='1'
    /etc/init.d/pbr enable
    changed=1
  fi
  sup_list=$(uci -q get pbr.config.supported_interface)
  if [ -n "$sup_list" ]; then
    for iface in $IFACES; do
      case " $sup_list " in
        *" $iface "*) ;;
        *)
          uci add_list pbr.config.supported_interface="$iface"
          changed=1
          ;;
      esac
    done
  fi
  for iface in $IFACES; do
    if [ "$iface" = "$IFACE" ]; then
      if [ -z "$(uci -q get pbr.user)" ]; then
        uci set pbr.user=policy
        uci set pbr.user.name='External Lists Anchor'
        uci set pbr.user.interface="$iface"
        uci set pbr.user.dest_addr='ifconfig.me'
        changed=1
      fi
      if [ -z "$(uci -q get pbr.cidr_lists)" ]; then
        uci set pbr.cidr_lists=policy
        uci set pbr.cidr_lists.name='Auto CDN Subnets'
        uci set pbr.cidr_lists.interface="$iface"
        uci set pbr.cidr_lists.dest_addr='91.105.192.0/23 core.telegram.org'
        changed=1
      fi
    else
      suf=$(iface_suffix "$iface")
      if [ -z "$(uci -q get "pbr.user_${suf}")" ]; then
        uci set "pbr.user_${suf}=policy"
        uci set "pbr.user_${suf}.name=External Lists Anchor (${iface})"
        uci set "pbr.user_${suf}.interface=$iface"
        uci set "pbr.user_${suf}.dest_addr=ifconfig.me"
        changed=1
      fi
      if [ -z "$(uci -q get "pbr.cidr_lists_${suf}")" ]; then
        uci set "pbr.cidr_lists_${suf}=policy"
        uci set "pbr.cidr_lists_${suf}.name=Auto CDN Subnets (${iface})"
        uci set "pbr.cidr_lists_${suf}.interface=$iface"
        # Домен первым словом: pbr 1.2.x создаёт resolver-сет только по нему.
        uci set "pbr.cidr_lists_${suf}.dest_addr=core.telegram.org"
        changed=1
      fi
    fi
  done
  if [ "$changed" = "1" ]; then
    uci commit pbr
    /etc/init.d/pbr restart >/dev/null 2>&1
    echo "[OK] Созданы политики pbr для интерфейсов: $IFACES."
  fi
}

# Обеспечивает наличие целевых nft-наборов pbr по каждому интерфейсу.
# На свежем роутере (или до первого pbr restart) pbr может ещё не создать наборы;
# пакет создаёт их сам (одинакового типа с теми, что pbr делает по своим политикам),
# чтобы не полагаться на порядок запуска pbr. При последующем pbr restart наборы
# пересоздаются самим pbr по политикам — дубликаты имён/типов безвредны.
ensure_nft_sets() {
  local iface ds cs s
  for iface in $IFACES; do
    ds=$(dom_set "$iface")
    cs=$(cidr_set "$iface")
    for s in "$ds" "$cs"; do
      if ! nft list set inet fw4 "$s" >/dev/null 2>&1; then
        # Тип набора — как у pbr (type ipv4_addr; flags interval; auto-merge),
        # чтобы добавление элементов-подсетей корректно сливалось и не отличалось
        # от набора, который pbr создаст при своём restart.
        if nft add set inet fw4 "$s" '{ type ipv4_addr; flags interval; auto-merge; comment "awg-pbr"; }' 2>/dev/null; then
          echo "[OK] Набор '$s' создан (pbr ещё не создал его на этом интерфейсе '$iface')."
        else
          echo "[ОШИБКА] Не найден и не создан nft-набор '$s' в table inet fw4. Убедитесь, что сервис pbr запущен и настроен на интерфейс '$iface'."
        fi
      fi
    done
  done
}

apply_dnsmasq() {
  local tmp_conf="/tmp/pbr_custom.conf.tmp" iface file ds
  echo "# Auto-generated by awg-pbr" > "$tmp_conf"
  for iface in $IFACES; do
    ds=$(dom_set "$iface")
    for file in "${LISTS_DIR}/${iface}"/*.txt; do
      [ -f "$file" ] || continue
      grep -vE '^\s*(#|$)' "$file" | tr -d '\r' | awk -v set="4#inet#fw4#${ds}" -v dns="127.0.0.1#${DOH_PORT}" '{
        gsub(/^[ \t]+|[ \t]+$/, "", $0);
        if ($0 != "") {
          # TLD-зоны хранятся с точкой (.ua); dnsmasq отдаём без точки.
          d = $0; sub(/^\./, "", d);
          print "nftset=/" d "/" set;
          print "server=/" d "/" dns;
        }
      }' >> "$tmp_conf"
    done
  done

  if ! dnsmasq --test --conf-file="$tmp_conf" >/dev/null 2>&1; then
    rm -f "$tmp_conf"
    echo "[ОШИБКА] Синтаксическая ошибка в сгенерированной конфигурации; откат к предыдущей сохранён."
    return 1
  fi

  mv "$tmp_conf" "$DNSMASQ_OUT"
  # Именно restart: reload (SIGHUP) не перечитывает conf-dir — procd перезапускает
  # dnsmasq только при изменении UCI-конфига, а наш файл в /etc/dnsmasq.d/.
  /etc/init.d/dnsmasq restart >/dev/null 2>&1
  echo "[OK] Конфигурация dnsmasq успешно применена."
}

apply_cidr_nft() {
  local iface="$1" cs combined elements
  cs=$(cidr_set "$iface")
  combined="${LISTS_DIR}/${iface}/.cidr_combined.tmp"
  : > "$combined"
  [ -f "${LISTS_DIR}/${iface}/cdn_subnets.cidr" ] && cat "${LISTS_DIR}/${iface}/cdn_subnets.cidr" >> "$combined"
  [ -f "${LISTS_DIR}/${iface}/ext_custom.cidr" ] && cat "${LISTS_DIR}/${iface}/ext_custom.cidr" >> "$combined"
  if [ -s "$combined" ] && nft list set inet fw4 "$cs" >/dev/null 2>&1; then
    elements=$(sort -u "$combined" | tr '\n' ',' | sed 's/,$//')
    printf "flush set inet fw4 %s\nadd element inet fw4 %s { %s }\n" \
      "$cs" "$cs" "$elements" | nft -f -
    echo "[OK] Атомарно загружено $(wc -l < "$combined") подсетей в $cs."
  fi
  rm -f "$combined"
}

# Валидный домен: буквы/цифры/дефисы, хотя бы одна точка-зона, допускается ведущий '*.'
# и запись целой TLD-зоны '.tld' (хранится С точкой — иначе повторная валидация её отклонит;
# точка срезается только при генерации конфига dnsmasq).
DOMAIN_RE='^(\*?\.?([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|\.[a-zA-Z]{2,})$'
# Валидный IPv4 CIDR.
CIDR_RE='^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$'

# Собственный трафик роутера pbr не маркирует (политики работают в PREROUTING),
# поэтому на время обновления направляем его в туннель сами:
# ip rule from <IP туннеля> -> таблица с default dev <туннель>.
# Таблица фиксированная. Приоритет 25000 выбран сознательно: современный pbr
# размещает свои fwmark-правила в окне вокруг uplink_ip_rules_priority
# (дефолт 30000, окно ~29745-30001), а старый pref 30000 совпадал с ним —
# teardown по голому 'ip rule del pref' сносил чужое правило и убивал маршрутизацию
# pbr после каждого обновления. Удаляем строго по селектору from/table.
UPDATE_RT_TABLE=300
UPDATE_RULE_PREF=25000
VPN_SRC_IP=""

setup_vpn_route() {
  VPN_SRC_IP=$(ip -4 -o addr show dev "$IFACE" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -n1)
  if [ -z "$VPN_SRC_IP" ]; then
    echo "[ВНИМАНИЕ] Интерфейс $IFACE недоступен или без IPv4-адреса — списки будут загружены напрямую через WAN."
    return 0
  fi
  ip rule del from "$VPN_SRC_IP" table "$UPDATE_RT_TABLE" 2>/dev/null
  ip route replace default dev "$IFACE" table "$UPDATE_RT_TABLE"
  ip rule add from "$VPN_SRC_IP" table "$UPDATE_RT_TABLE" pref "$UPDATE_RULE_PREF"
  echo "[OK] Обновление списков пойдёт через VPN ($IFACE, $VPN_SRC_IP)."
}

teardown_vpn_route() {
  [ -n "$VPN_SRC_IP" ] || return 0
  ip rule del from "$VPN_SRC_IP" table "$UPDATE_RT_TABLE" 2>/dev/null
  ip route flush table "$UPDATE_RT_TABLE" 2>/dev/null
}

# curl для загрузок: привязка к IP-адресу туннеля, а не к имени устройства —
# SO_BINDTODEVICE не задаёт source-адрес, и правило ip rule from ... не сматчится.
fetch_curl() {
  # </dev/null: вызывается внутри while read — curl не должен поглощать stdin цикла.
  if [ -n "$VPN_SRC_IP" ]; then
    curl -4 --interface "$VPN_SRC_IP" "$@" </dev/null
  else
    curl -4 "$@" </dev/null
  fi
}

# Сбор источников (секции config source) в per-interface файлы /tmp/awg_src_<iface>.<type>.
# Legacy-fallback: если секций source нет, старые плоские списки относятся к основному интерфейсу.
HAS_SOURCES=0
collect_sources() {
  local iface
  for iface in $IFACES; do
    : > "/tmp/awg_src_${iface}.group"
    : > "/tmp/awg_src_${iface}.site"
    : > "/tmp/awg_src_${iface}.url"
    : > "/tmp/awg_src_${iface}.asn"
  done

  source_cb() {
    local type value iface
    config_get type "$1" type
    config_get value "$1" value
    config_get iface "$1" interface "$IFACE"
    [ -n "$type" ] && [ -n "$value" ] || return 0
    case " $IFACES " in
      *" $iface "*) ;;
      *) iface="$IFACE" ;;
    esac
    case "$type" in
      group|site|url|asn) ;;
      *) return 0 ;;
    esac
    HAS_SOURCES=1
    echo "$value" >> "/tmp/awg_src_${iface}.${type}"
  }
  config_foreach source_cb source

  if [ "$HAS_SOURCES" = "0" ]; then
    legacy_group() { echo "$1" >> "/tmp/awg_src_${IFACE}.group"; }
    legacy_site()  { echo "$1" >> "/tmp/awg_src_${IFACE}.site"; }
    legacy_url()   { echo "$1" >> "/tmp/awg_src_${IFACE}.url"; }
    legacy_asn()   { echo "$1" >> "/tmp/awg_src_${IFACE}.asn"; }
    config_list_foreach lists group legacy_group
    config_list_foreach lists site legacy_site
    config_list_foreach lists url legacy_url
    config_list_foreach cidr asn legacy_asn
  fi
}

# Загрузка одного внешнего подписочного URL для интерфейса. Содержимое классифицируется
# на домены и CIDR и пишется с fail-safe (не затирает рабочий файл при сбое/пустом ответе).
fetch_url() {
  local url="$1" iface="$2"
  local ext_dom="${LISTS_DIR}/${iface}/ext_custom.txt"
  local ext_cidr="${LISTS_DIR}/${iface}/ext_custom.cidr"
  local tmp_dom="${LISTS_DIR}/${iface}/.ext_dom.tmp"
  local tmp_cidr="${LISTS_DIR}/${iface}/.ext_cidr.tmp"
  echo "Загрузка внешнего списка [$iface]: $url"
  if ! fetch_curl -sSL --fail --max-time 45 --compressed "$url" -o /tmp/ext_list.raw; then
    echo "[ПРЕДУПРЕЖДЕНИЕ] Не удалось загрузить список: $url"
    return
  fi
  if [ ! -s /tmp/ext_list.raw ] || grep -qiE '<html|<!doctype' /tmp/ext_list.raw; then
    echo "[ПРЕДУПРЕЖДЕНИЕ] Пустой или невалидный ответ от: $url"
    return
  fi

  tr -d '\r' < /tmp/ext_list.raw | grep -vE '^\s*(#|$)' \
    | grep -E "$DOMAIN_RE" | sort -u > "$tmp_dom"
  tr -d '\r' < /tmp/ext_list.raw | grep -vE '^\s*(#|$)' \
    | grep -E "$CIDR_RE" | sort -u > "$tmp_cidr"

  if [ -s "$tmp_dom" ]; then
    cat "$tmp_dom" >> "${ext_dom}.tmp"
  else
    echo "[ПРЕДУПРЕЖДЕНИЕ] Из $url не извлечено валидных доменов."
  fi
  if [ -s "$tmp_cidr" ]; then
    cat "$tmp_cidr" >> "${ext_cidr}.tmp"
  else
    echo "[ПРЕДУПРЕЖДЕНИЕ] Из $url не извлечено валидных подсетей."
  fi
  rm -f /tmp/ext_list.raw "$tmp_dom" "$tmp_cidr"
}

# Этап обновления для прогресс-бара в LuCI: атомарная запись файла + строка в лог.
set_stage() {
  printf '%s/4 %s\n' "$1" "$2" > "${PROGRESS_FILE}.tmp"
  mv "${PROGRESS_FILE}.tmp" "$PROGRESS_FILE"
  echo "[$1/4] $2"
}

fetch_all() {
  exec 9>/tmp/awg-pbr.lock
  if ! flock -n 9; then
    echo "[ВНИМАНИЕ] Обновление уже выполняется в другом процессе."
    exit 1
  fi

  [ "$ENABLED" = "1" ] || { echo "Служба awg-pbr отключена в UCI."; exit 0; }
  [ -n "$IFACE" ] && [ -n "$IFACES" ] || {
    echo "[ОШИБКА] Не найден ни один VPN-интерфейс AmneziaWG/WireGuard в сети." >&2
    exit 1
  }
  check_offloading
  check_dnsmasq
  ensure_ip_full
  ensure_pbr_policies
  ensure_nft_sets
  setup_vpn_route
  trap 'teardown_vpn_route; rm -f "$PROGRESS_FILE"' EXIT
  collect_sources

  local iface tmp_dom tmp_part tmp_cidr opencck_count

  # 1. Загрузка доменов с OpenCCK (per-interface)
  set_stage 1 "Загрузка доменов OpenCCK"
  tmp_part="/tmp/opencck_part.tmp"
  fetch_item() {
    local param="$1"
    if fetch_curl -sSLG --fail --max-time 30 --compressed --data "format=text" --data "data=domains" --data "wildcard=1" --data "$param" "${P}//iplist.opencck.org" -o "$tmp_part"; then
      if [ -s "$tmp_part" ] && ! grep -qiE '<html|<!doctype' "$tmp_part"; then
        cat "$tmp_part" >> "$tmp_dom"
        echo "" >> "$tmp_dom"
      fi
    fi
    rm -f "$tmp_part"
  }

  for iface in $IFACES; do
    [ -s "/tmp/awg_src_${iface}.group" ] || [ -s "/tmp/awg_src_${iface}.site" ] || continue
    tmp_dom="/tmp/opencck_domains_${iface}.tmp"
    : > "$tmp_dom"
    echo "Загрузка доменов OpenCCK [$iface]..."
    while IFS= read -r g; do
      [ -n "$g" ] && fetch_item "group=$g"
    done < "/tmp/awg_src_${iface}.group"
    while IFS= read -r s; do
      [ -n "$s" ] && fetch_item "site=$s"
    done < "/tmp/awg_src_${iface}.site"

    if [ -s "$tmp_dom" ]; then
      tr -d '\r' < "$tmp_dom" | grep -vE '^\s*(#|$)' | sort -u > "${LISTS_DIR}/${iface}/.opencck_auto.tmp"
      opencck_count=$(grep -cE "$DOMAIN_RE" "${LISTS_DIR}/${iface}/.opencck_auto.tmp")
      if [ "$opencck_count" -ge 5 ]; then
        grep -E "$DOMAIN_RE" "${LISTS_DIR}/${iface}/.opencck_auto.tmp" > "${LISTS_DIR}/${iface}/opencck_auto.txt"
        echo "[OK] [$iface] Обновлено opencck_auto.txt ($(wc -l < "${LISTS_DIR}/${iface}/opencck_auto.txt") доменов)."
      else
        echo "[ОШИБКА] [$iface] Загрузка OpenCCK вернула слишком мало валидных доменов ($opencck_count); предыдущий список сохранён."
      fi
      rm -f "${LISTS_DIR}/${iface}/.opencck_auto.tmp"
    else
      echo "[ОШИБКА] [$iface] Не удалось загрузить домены с OpenCCK."
    fi
    rm -f "$tmp_dom"
  done

  # 2. Загрузка CIDR-подсетей (Telegram — основной интерфейс, BGP ASN — per-interface)
  set_stage 2 "Загрузка CIDR Telegram и BGP"
  for iface in $IFACES; do
    tmp_cidr="/tmp/cdn_subnets_${iface}.tmp"
    : > "$tmp_cidr"

    if [ "$iface" = "$IFACE" ] && [ "$TG_CIDR" = "1" ]; then
      echo "Загрузка CIDR Telegram..."
      if fetch_curl -sSL --fail --max-time 30 "${P}//core.telegram.org/resources/cidr.txt" -o /tmp/tg_cidr.raw; then
        grep -E "$CIDR_RE" /tmp/tg_cidr.raw > /tmp/tg_cidr.clean
        if [ -s /tmp/tg_cidr.clean ]; then
          cat /tmp/tg_cidr.clean >> "$tmp_cidr"
          echo "[OK] Telegram: $(wc -l < /tmp/tg_cidr.clean) подсетей."
        else
          echo "[ПРЕДУПРЕЖДЕНИЕ] Ответ core.telegram.org не содержит валидных IPv4-подсетей."
        fi
        rm -f /tmp/tg_cidr.clean
      else
        echo "[ПРЕДУПРЕЖДЕНИЕ] Не удалось загрузить CIDR Telegram."
      fi
      rm -f /tmp/tg_cidr.raw
    fi

    fetch_asn() {
      local asn="$1"
      echo "Загрузка BGP CIDR для $asn [$iface]..."
      if fetch_curl -sSLG --fail --max-time 45 --compressed --data "resource=$asn" "${P}//stat.ripe.net/data/announced-prefixes/data.json" -o /tmp/asn_cidr.raw; then
        grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}' /tmp/asn_cidr.raw > /tmp/asn_cidr.clean
        if [ -s /tmp/asn_cidr.clean ]; then
          cat /tmp/asn_cidr.clean >> "$tmp_cidr"
          echo "[OK] $asn [$iface]: $(wc -l < /tmp/asn_cidr.clean) подсетей."
        else
          echo "[ПРЕДУПРЕЖДЕНИЕ] Ответ RIPE Stat для $asn не содержит валидных IPv4-подсетей."
        fi
        rm -f /tmp/asn_cidr.clean
      else
        echo "[ПРЕДУПРЕЖДЕНИЕ] Не удалось загрузить BGP CIDR для $asn."
      fi
      rm -f /tmp/asn_cidr.raw
    }
    while IFS= read -r asn; do
      [ -n "$asn" ] && fetch_asn "$asn"
    done < "/tmp/awg_src_${iface}.asn"

    grep -E "$CIDR_RE" "$tmp_cidr" | sort -u > "${tmp_cidr}.clean"
    rm -f "$tmp_cidr"
    if [ -s "${tmp_cidr}.clean" ]; then
      mv "${tmp_cidr}.clean" "${LISTS_DIR}/${iface}/cdn_subnets.cidr"
      apply_cidr_nft "$iface"
    else
      rm -f "${tmp_cidr}.clean"
    fi
  done

  # 3. Сбор внешних URL-подписок (per-interface, fail-safe на каждый источник)
  set_stage 3 "Загрузка внешних URL-подписок"
  for iface in $IFACES; do
    : > "${LISTS_DIR}/${iface}/ext_custom.txt.tmp"
    : > "${LISTS_DIR}/${iface}/ext_custom.cidr.tmp"
    while IFS= read -r u; do
      [ -n "$u" ] && fetch_url "$u" "$iface"
    done < "/tmp/awg_src_${iface}.url"
    if [ -s "${LISTS_DIR}/${iface}/ext_custom.txt.tmp" ]; then
      sort -u "${LISTS_DIR}/${iface}/ext_custom.txt.tmp" > "${LISTS_DIR}/${iface}/ext_custom.txt"
      echo "[OK] [$iface] Внешние домены: $(wc -l < "${LISTS_DIR}/${iface}/ext_custom.txt") записей."
    fi
    if [ -s "${LISTS_DIR}/${iface}/ext_custom.cidr.tmp" ]; then
      sort -u "${LISTS_DIR}/${iface}/ext_custom.cidr.tmp" > "${LISTS_DIR}/${iface}/ext_custom.cidr"
      echo "[OK] [$iface] Внешние подсети: $(wc -l < "${LISTS_DIR}/${iface}/ext_custom.cidr") записей."
    fi
    rm -f "${LISTS_DIR}/${iface}/ext_custom.txt.tmp" "${LISTS_DIR}/${iface}/ext_custom.cidr.tmp"
  done

  # 4. Применение объединённых CIDR-наборов и dnsmasq.
  set_stage 4 "Применение dnsmasq и nftables"
  for iface in $IFACES; do
    apply_cidr_nft "$iface"
  done
  apply_dnsmasq
  date "+%Y-%m-%d %H:%M:%S" > /tmp/awg_pbr_last_update
}

clean_stubs() {
  local count=0 iface s prefix esc_prefix ip
  for iface in $IFACES; do
    for s in "$(dom_set "$iface")" "$(cidr_set "$iface")"; do
      nft list set inet fw4 "$s" >/dev/null 2>&1 || continue
      for prefix in $STUB_PREFIXES; do
        esc_prefix=$(echo "$prefix" | sed 's/\./\\./g')
        for ip in $(nft list set inet fw4 "$s" | grep -oE "${esc_prefix}[0-9.]+"); do
          nft delete element inet fw4 "$s" "{ $ip }" 2>/dev/null && count=$((count + 1))
        done
      done
    done
  done
  echo "Удалено IP-заглушек провайдера: $count"
}

# Синхронизация задачи автообновления в /etc/crontabs/root (перезаписывается только своя строка).
# Режимы: off / 6h / daily / weekly; если cron_mode не задан (старые установки) — legacy cron_schedule.
sync_cron() {
  local expr="" hour minute
  case "$CRON_MODE" in
    off) ;;
    6h) expr="0 */6 * * *" ;;
    daily|weekly)
      hour=${CRON_TIME%:*}
      minute=${CRON_TIME#*:}
      case "$hour" in ''|*[!0-9]*) hour=4 ;; esac
      case "$minute" in ''|*[!0-9]*) minute=30 ;; esac
      # expr намеренно: нормализует ведущие нули ("04" -> 4) как десятичные,
      # тогда как арифметика shell трактует их как восьмеричные.
      # shellcheck disable=SC2003
      hour=$(expr "$hour" + 0)
      # shellcheck disable=SC2003
      minute=$(expr "$minute" + 0)
      [ "$hour" -gt 23 ] && hour=4
      [ "$minute" -gt 59 ] && minute=30
      if [ "$CRON_MODE" = "weekly" ]; then
        case "$CRON_WEEKDAY" in [0-6]) ;; *) CRON_WEEKDAY=0 ;; esac
        expr="$minute $hour * * $CRON_WEEKDAY"
      else
        expr="$minute $hour * * *"
      fi
      ;;
    *) expr="$CRON_SCHEDULE" ;;
  esac

  local cron_file="/etc/crontabs/root" tmp_cron="/tmp/crontabs_root.tmp"
  mkdir -p /etc/crontabs
  grep -v '/usr/lib/awg-pbr/engine.sh' "$cron_file" 2>/dev/null > "$tmp_cron"
  [ -n "$expr" ] && printf '%s /usr/lib/awg-pbr/engine.sh update >/dev/null 2>&1\n' "$expr" >> "$tmp_cron"
  if cmp -s "$tmp_cron" "$cron_file" 2>/dev/null; then
    rm -f "$tmp_cron"
  else
    mv "$tmp_cron" "$cron_file"
    /etc/init.d/cron restart >/dev/null 2>&1
    echo "[OK] Расписание автообновления: ${expr:-выключено}."
  fi
}

case "$1" in
  update) fetch_all ;;
  apply)
    [ -n "$IFACE" ] && [ -n "$IFACES" ] || {
      echo "[ОШИБКА] Не найден ни один VPN-интерфейс AmneziaWG/WireGuard в сети." >&2
      echo "Необходимо настроить хотя бы один такой интерфейс и повторить." >&2
      exit 1
    }
    check_offloading
    check_dnsmasq
    ensure_ip_full
    ensure_pbr_policies
    ensure_nft_sets
    sync_cron
    apply_dnsmasq
    for iface in $IFACES; do
      apply_cidr_nft "$iface"
    done
    ;;
  clean)  clean_stubs ;;
  *)      echo "Usage: $0 {update|apply|clean}"; exit 1 ;;
esac
