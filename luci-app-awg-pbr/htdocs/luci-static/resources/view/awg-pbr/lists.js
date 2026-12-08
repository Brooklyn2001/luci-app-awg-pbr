'use strict';
'require view';
'require form';

return view.extend({
render: function() {
var m, s, o;

m = new form.Map('awg-pbr', _('Списки OpenCCK и подсети BGP'),
_('Настройка категорий доменов (iplist.opencck.org) и автономных систем (RIPE BGP) для маршрутизации через VPN.'));

s = m.section(form.NamedSection, 'lists', 'opencck', _('Категории и сайты OpenCCK'));
s.addremove = false;

o = s.option(form.DynamicList, 'group', _('Группы (group=)'),
_('Примеры: news, messengers, torrent, video, porn, music, anime, games'));
o.placeholder = 'news';

o = s.option(form.DynamicList, 'site', _('Отдельные порталы (site=)'),
_('Примеры: youtube.com, revanced.app, facebook.com, instagram.com, x.com'));
o.placeholder = 'youtube.com';

s = m.section(form.NamedSection, 'cidr', 'bgp', _('Подсети CDN (IPv4 CIDR)'));
s.addremove = false;

o = s.option(form.DynamicList, 'asn', _('Автономные системы (RIPE BGP ASN)'),
_('AS32934 — Meta (Facebook/Instagram), AS63293 — WhatsApp'));
o.placeholder = 'AS32934';

s = m.section(form.NamedSection, 'global', 'main', _('Официальные списки CIDR'));
s.addremove = false;

o = s.option(form.Flag, 'telegram_cidr', _('Загружать подсети Telegram (core.telegram.org)'));
o.rmempty = false;

s = m.section(form.NamedSection, 'lists', 'opencck', _('Внешние URL-листы (подписки)'));
s.addremove = false;

o = s.option(form.DynamicList, 'url', _('Ссылки на внешние списки'),
_('Произвольные URL на списки доменов или CIDR (GitHub Raw, Gist, Antifilter и т.п.). Содержимое автоматически загружается при обновлении и проходится валидацией. Одна строка — одна ссылка.'));
o.placeholder = 'https://raw.githubusercontent.com/.../list.txt';

return m.render();
}
});
