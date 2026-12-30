'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';

var callRunUpdate = rpc.declare({ object: 'luci.awg-pbr', method: 'run_update' });

return view.extend({
load: function() {
return Promise.all([ uci.load('awg-pbr'), uci.load('network') ]);
},

render: function() {
var m, s, o;

// Основной интерфейс: из конфига, иначе первый реальный AmneziaWG/WireGuard
// из сети (как делает бэкенд) — без хардкода имён.
var primary = uci.get('awg-pbr', 'global', 'interface');
if (!primary) {
var vpnSec = uci.sections('network', 'interface').filter(function(sec) {
return sec.proto === 'amneziawg' || sec.proto === 'wireguard';
})[0];
primary = vpnSec ? vpnSec['.name'] : '';
}
var ifaces = primary ? [ primary ] : [];
var pool = uci.get('awg-pbr', 'global', 'interfaces');
(pool ? (Array.isArray(pool) ? pool : [ pool ]) : []).forEach(function(i) {
if (i && ifaces.indexOf(i) < 0)
ifaces.push(i);
});

var typeLabels = {
group: _('Группа OpenCCK (group=)'),
site: _('Портал OpenCCK (site=)'),
url: _('Внешний URL-лист'),
asn: _('Автономная система (BGP ASN)')
};

m = new form.Map('awg-pbr', _('Списки и подсети'),
_('Источники доменов и подсетей с привязкой к VPN-интерфейсу. Пул интерфейсов настраивается на вкладке «Настройки».'));

s = m.section(form.GridSection, 'source', _('Источники списков'),
_('Группы и порталы — категории каталога opencck.org (новая группа просто вписывается по имени). BGP ASN — автономные системы (префиксы из RIPE Stat). URL-лист — прямая ссылка на текстовый список доменов или CIDR.'));
s.addremove = true;
s.anonymous = true;
s.sortable = true;
s.modaltitle = _('Источник списка');

o = s.option(form.ListValue, 'type', _('Тип'));
o.value('group', typeLabels.group);
o.value('site', typeLabels.site);
o.value('url', typeLabels.url);
o.value('asn', typeLabels.asn);
o.default = 'group';
o.rmempty = false;
o.textvalue = function(section_id) {
var v = this.cfgvalue(section_id) || this.default;
return typeLabels[v] || v;
};

o = s.option(form.Value, 'value', _('Значение'),
_('Группа/портал: имя из каталога opencck.org (news, video, porn, music, torrent…; youtube.com, instagram.com…). ' +
'BGP ASN: номер автономной системы — AS32934 (Meta/Facebook/Instagram), AS63293 (WhatsApp); другие ASN ищите на bgp.he.net. ' +
'URL-лист: прямая ссылка на список доменов или CIDR (GitHub Raw, Gist, Antifilter), содержимое валидируется при обновлении.'));
o.placeholder = 'news / youtube.com / AS32934 / https://…';
o.rmempty = false;
o.textvalue = function(section_id) {
var v = this.cfgvalue(section_id) || '';
if (uci.get('awg-pbr', section_id, 'type') === 'asn') {
if (v === 'AS32934')
return v + ' — Meta (Facebook/Instagram)';
if (v === 'AS63293')
return v + ' — WhatsApp';
}
return v;
};

o = s.option(form.ListValue, 'interface', _('Интерфейс VPN'),
_('Трафик доменов/подсетей этого источника пойдёт через выбранный интерфейс.'));
ifaces.forEach(function(i) { o.value(i, i); });
o.default = primary;
o.rmempty = false;

s = m.section(form.NamedSection, 'global', 'main', _('Официальные списки CIDR'));
s.addremove = false;

o = s.option(form.Flag, 'telegram_cidr', _('Загружать подсети Telegram (core.telegram.org)'),
_('Подсети Telegram загружаются через основной интерфейс VPN.'));
o.rmempty = false;

return m.render();
},

// Перенос источника на другой интерфейс меняет только UCI — per-interface
// файлы /etc/pbr_lists/<iface>/opencck_auto.txt пересобираются лишь при полном
// обновлении (engine.sh update). Без него применение оставляет домены на
// прежнем интерфейсе, поэтому после «Сохранить и применить» запускаем
// фоновое обновление. Хук — на уровне view (handleSaveApply живёт в LuCI.view,
// а не в form.Map).
handleSaveApply: function(ev, mode) {
return this.super('handleSaveApply', [ ev, mode ]).then(function() {
return callRunUpdate().then(function(res) {
ui.addNotification(null, E('p', res.output));
});
});
}
});
