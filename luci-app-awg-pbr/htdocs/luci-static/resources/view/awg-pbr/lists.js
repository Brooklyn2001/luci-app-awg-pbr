'use strict';
'require view';
'require form';
'require uci';

return view.extend({
load: function() {
return uci.load('awg-pbr');
},

render: function() {
var m, s, o;

var primary = uci.get('awg-pbr', 'global', 'interface') || 'AWG1';
var ifaces = [ primary ];
var pool = uci.get('awg-pbr', 'global', 'interfaces');
(pool ? (Array.isArray(pool) ? pool : [ pool ]) : []).forEach(function(i) {
if (i && ifaces.indexOf(i) < 0)
ifaces.push(i);
});

m = new form.Map('awg-pbr', _('Списки и подсети'),
_('Источники доменов и подсетей с привязкой к VPN-интерфейсу. Пул интерфейсов настраивается на вкладке «Настройки».'));

s = m.section(form.GridSection, 'source', _('Источники списков'));
s.addremove = true;
s.anonymous = true;
s.sortable = true;
s.modaltitle = _('Источник списка');

o = s.option(form.ListValue, 'type', _('Тип'));
o.value('group', _('Группа OpenCCK'));
o.value('site', _('Портал OpenCCK'));
o.value('url', _('Внешний URL-лист'));
o.value('asn', _('BGP ASN (RIPE)'));
o.default = 'group';
o.rmempty = false;

o = s.option(form.Value, 'value', _('Значение'),
_('Группа (news, video…), портал (youtube.com…), URL списка доменов/CIDR или ASN (AS32934).'));
o.placeholder = 'news / youtube.com / https://… / AS32934';
o.rmempty = false;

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
}
});
