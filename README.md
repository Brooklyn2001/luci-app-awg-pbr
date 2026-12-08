# AWG Split Routing (luci-app-awg-pbr)

Нативное приложение для веб-интерфейса **LuCI** (OpenWrt), автоматизирующее выборочную маршрутизацию (Split Tunneling) через **AmneziaWG / WireGuard**, **Policy-Based Routing (`pbr`)**, **`dnsmasq-full` (`nftset`)** и шифрованный **DNS-over-HTTPS (`https-dns-proxy`)**.

Пакет собран для архитектуры `all` — подходит для любых процессоров (MediaTek, Qualcomm, Broadcom, x86_64, Rockchip и др.).

---

## Возможности

- **Нативный интерфейс в LuCI (*Службы → AWG Split Routing*):**
  - Мониторинг статуса VPN-туннеля (живой таймер `latest handshake`), счётчики доменов, активных IP и подсетей в `nftables`.
  - Фоновое обновление списков в один клик без зависания веб-интерфейса с выводом лога выполнения.
  - Встроенный редактор пользовательских доменов (`custom_list.txt`) с автоматическим захватом всех поддоменов.
  - Очистка «отравленных» IP-адресов (заглушек провайдера) из `nftset` одной кнопкой.
- **Автоматизация источников:**
  - Автозагрузка актуальных списков доменов по категориям и порталам через API [iplist.opencck.org](https://opencck.org) (`wildcard=1`).
  - Автозагрузка официальных IPv4-подсетей **Telegram** (`core.telegram.org`) и BGP-префиксов автономных систем **Meta / WhatsApp** (`AS32934`, `AS63293`) из RIPE Stat напрямую в `nftables`.
  - Ежедневное обновление по расписанию (`cron`).
- **Производительность и отказоустойчивость:**
  - Вынос тысяч доменов из `/etc/config/pbr` во внешнюю директорию `/etc/dnsmasq.d/` сокращает время перезапуска `pbr` до 1–2 секунд.
  - Защита от перехвата DNS провайдером и сохранение работы основного интернета при временном падении VPN-туннеля.

---

## Предварительные требования

Перед установкой пакета на роутере должен быть настроен интерфейс VPN (например, `AWG1` через [awg-openwrt](https://github.com/Slava-Shchipunov/awg-openwrt) или стандартный WireGuard) с отключённым маршрутом по умолчанию (`option defaultroute '0'`).

> **Важно:** В настройках файрвола OpenWrt (*Сеть → Межсетевой экран*) должно быть **отключено** аппаратное и программное ускорение трафика (*Software / Hardware Flow Offloading*), иначе пакеты установленных соединений пойдут мимо правил `nftables` и `pbr`.

---

## Установка

### Вариант 1. OpenWrt 25.x (менеджер пакетов `apk`)

1. Добавьте публичный ключ подписи и репозиторий проекта:
   ```sh
   wget -O /etc/apk/keys/awg-pbr-apk.pem https://brooklyn2001.github.io/luci-app-awg-pbr/keys/awg-pbr-apk.pem
   echo "https://brooklyn2001.github.io/luci-app-awg-pbr/" >> /etc/apk/repositories.d/customfeeds.list
   ```
2. Обновите списки пакетов и установите приложение:
   ```sh
   apk update && apk add luci-app-awg-pbr
   ```

### Вариант 2. OpenWrt 24.10 (менеджер пакетов `opkg`)

1. Добавьте публичный ключ и репозиторий проекта:
   ```sh
   wget -O /tmp/awg-pbr-opkg.pub https://brooklyn2001.github.io/luci-app-awg-pbr/keys/awg-pbr-opkg.pub
   mv /tmp/awg-pbr-opkg.pub "/etc/opkg/keys/\$(usign -F -p /tmp/awg-pbr-opkg.pub)"
   echo "src/gz awg_pbr https://brooklyn2001.github.io/luci-app-awg-pbr/" >> /etc/opkg/customfeeds.conf
   ```
2. Установите `dnsmasq-full` (взамен базового `dnsmasq`) и сам пакет:
   ```sh
   opkg update
   opkg remove dnsmasq && opkg install dnsmasq-full
   opkg install luci-app-awg-pbr
   ```

### Вариант 3. Быстрая установка одной командой (рекомендуется)

Скрипт `install.sh` сам определяет менеджер пакетов (`apk` на 25.x / `opkg` на 24.10), добавляет ключ подписи и feed, ставит `dnsmasq-full` и пакет:

```sh
sh -c "$(wget -qO- https://brooklyn2001.github.io/luci-app-awg-pbr/install.sh)"
```

Удаление пакета вместе с ключом и feed (`uninstall.sh`):

```sh
sh -c "$(wget -qO- https://brooklyn2001.github.io/luci-app-awg-pbr/uninstall.sh)"
```

> **О зависимости от `dnsmasq-full`:** пакет требует `dnsmasq-full` (с поддержкой `nftset`) вместо базового `dnsmasq`, который стоит в OpenWrt по умолчанию. Пакеты `dnsmasq` и `dnsmasq-full` взаимно конфликтуют, поэтому при установке менеджер пакетов **сам заменит** `dnsmasq` на `dnsmasq-full`. Если всё же возникает ошибка конфликта файлов (редко на `opkg`), выполните вручную перед установкой пакета:
> ```sh
> opkg remove dnsmasq && opkg install dnsmasq-full
> ```
> После установки `awg-pbr` проверяет поддержку `nftset` и пишет предупреждение в системный журнал, если `dnsmasq-full` не на месте.

---

## Быстрый старт после установки

1. Перезагрузите кэш LuCI или обновите страницу веб-интерфейса (`Ctrl + F5`).
2. Откройте в верхнем меню **Службы → AWG Split Routing**.
3. На вкладке **Настройки** выберите ваш VPN-интерфейс (по умолчанию `AWG1`) и проверьте порт локального DoH-прокси, трафик которого направлен в туннель (по умолчанию `5053`).
4. На вкладке **Списки и подсети** отметьте нужные категории OpenCCK (`news`, `video`, `porn`, `music` и др.), порталы (`youtube.com`, `instagram.com`) и автономные системы BGP (`AS32934`, `AS63293`).
5. Перейдите на вкладку **Обзор и управление** и нажмите **«Обновить списки сейчас»**.

---

## Как устроена защита DNS от перехвата

Для корректной работы доменной маршрутизации рекомендуется разделить два экземпляра `https-dns-proxy`:
- **`127.0.0.1:5053` (Cloudflare DoH)** — направляется через политику `pbr` строго в VPN-туннель (`AWG1`). Используется для разрешения всех доменов из списков `luci-app-awg-pbr`.
- **`127.0.0.1:5054` (Google DoH)** — работает напрямую через провайдера (`wan`). Обеспечивает шифрование остального DNS-трафика и служит отказоустойчивым каналом, если VPN-туннель временно недоступен.

---

## Лицензия

Проект распространяется под лицензией **GPL-3.0**.
