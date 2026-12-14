include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-awg-pbr
PKG_VERSION:=1.5.0
PKG_RELEASE:=10

LUCI_TITLE:=LuCI support for AmneziaWG + PBR Split Routing
LUCI_DESCRIPTION:=Web interface and automation engine for split tunneling via AmneziaWG, PBR, dnsmasq-full and DoH.
LUCI_DEPENDS:=+luci-base +pbr +luci-app-pbr +dnsmasq-full +https-dns-proxy +luci-app-https-dns-proxy +curl +ca-bundle +luci-app-commands
LUCI_PKGARCH:=all

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
