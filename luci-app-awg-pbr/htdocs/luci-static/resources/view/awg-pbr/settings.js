'use strict';
'require view';
'require form';
'require tools.widgets as widgets';

return view.extend({
render: function() {
var m, s, o;

m = new form.Map('awg-pbr', _('Базовые настройки AWG Split Routing'),
_('Параметры привязки к интерфейсу AmneziaWG и локальному шифрованному DNS (https-dns-proxy).'));

s = m.section(form.NamedSection, 'global', 'main', _('Основные параметры'));
s.addremove = false;

o = s.option(form.Flag, 'enabled', _('Включить автообновление списков'));
o.rmempty = false;

o = s.option(widgets.NetworkSelect, 'interface', _('Интерфейс VPN (AmneziaWG)'));
o.default = 'AWG1';
o.rmempty = false;

o = s.option(form.Value, 'doh_port', _('Локальный порт DoH (через VPN)'),
_('Порт экземпляра https-dns-proxy, трафик которого направлен в туннель (по умолчанию 5053).'));
o.datatype = 'port';
o.default = '5053';
o.rmempty = false;

o = s.option(form.Value, 'doh_port_wan', _('Локальный порт DoH (через WAN)'),
_('Порт второго экземпляра https-dns-proxy, работающего напрямую через WAN (по умолчанию 5054). Используется в диагностике Health Check.'));
o.datatype = 'port';
o.default = '5054';
o.rmempty = false;

o = s.option(form.Value, 'cron_schedule', _('Расписание Cron'),
_('Формат crontab (по умолчанию 30 4 * * * — каждый день в 04:30).'));
o.default = '30 4 * * *';

return m.render();
}
});
