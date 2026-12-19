include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-awg-pbr
PKG_VERSION:=2.0.1
PKG_RELEASE:=2

LUCI_TITLE:=LuCI support for AmneziaWG + PBR Split Routing
LUCI_DESCRIPTION:=Web interface and automation engine for split tunneling via AmneziaWG, PBR, dnsmasq-full and DoH.
LUCI_DEPENDS:=+luci-base +pbr +luci-app-pbr +dnsmasq-full +https-dns-proxy +luci-app-https-dns-proxy +curl +ca-bundle +luci-app-commands +ip-full
LUCI_PKGARCH:=all

define Package/$(PKG_NAME)/conffiles
/etc/config/awg-pbr
endef

# uci-defaults (миграция списков, настройка dnsmasq/pbr/cron) выполняем сразу при
# установке, не дожидаясь перезагрузки; скрипт идемпотентен.
define Package/$(PKG_NAME)/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
if [ -x /usr/libexec/ip-full ] && [ "$$(readlink /sbin/ip 2>/dev/null)" != "/usr/libexec/ip-full" ]; then
	ln -sf /usr/libexec/ip-full /sbin/ip
fi
if [ -f /etc/uci-defaults/99-awg-pbr ]; then
	sh /etc/uci-defaults/99-awg-pbr && rm -f /etc/uci-defaults/99-awg-pbr
fi
exit 0
endef


define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
[ "$$1" = "upgrade" ] && exit 0
/etc/init.d/awg-pbr stop >/dev/null 2>&1
/etc/init.d/awg-pbr disable >/dev/null 2>&1
exit 0
endef

# При удалении (не upgrade) убираем сгенерированные артефакты, чтобы не оставлять
# «осиротевших» правил: dnsmasq-конф, cron-задачу, элементы наших nft-сетов,
# наши политики pbr. Пользовательские данные /etc/pbr_lists сохраняются.
define Package/$(PKG_NAME)/postrm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
[ "$$1" = "upgrade" ] && exit 0

rm -f /etc/dnsmasq.d/pbr_custom.conf
rm -f /etc/uci-defaults/99-awg-pbr
rm -f /tmp/awg_pbr_*

if [ -f /etc/crontabs/root ]; then
	grep -v '/usr/lib/awg-pbr/engine.sh' /etc/crontabs/root > /tmp/crontabs.root.tmp 2>/dev/null
	mv /tmp/crontabs.root.tmp /etc/crontabs/root
	/etc/init.d/cron restart >/dev/null 2>&1
fi

for i in $$(uci -q get awg-pbr.global.interface) $$(uci -q get awg-pbr.global.interfaces); do
	[ -n "$$i" ] || continue
	suf=$$(echo "$$i" | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9]/_/g')
	nft flush set inet fw4 "pbr_$${i}_4_dst_ip_user" 2>/dev/null
	nft flush set inet fw4 "pbr_$${i}_4_dst_ip_user_$${suf}" 2>/dev/null
	nft flush set inet fw4 "pbr_$${i}_4_dst_ip_cidr_lists" 2>/dev/null
	nft flush set inet fw4 "pbr_$${i}_4_dst_ip_cidr_lists_$${suf}" 2>/dev/null
done

for sec in $$(uci -q show pbr 2>/dev/null | sed -n 's/^pbr\.\([^=]*\)=policy$$/\1/p'); do
	name=$$(uci -q get "pbr.$${sec}.name")
	case "$$name" in
		'External Lists Anchor'*|'Auto CDN Subnets'*) uci -q delete "pbr.$${sec}" ;;
	esac
done
uci commit pbr 2>/dev/null
/etc/init.d/pbr restart >/dev/null 2>&1
/etc/init.d/dnsmasq restart >/dev/null 2>&1
exit 0
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
