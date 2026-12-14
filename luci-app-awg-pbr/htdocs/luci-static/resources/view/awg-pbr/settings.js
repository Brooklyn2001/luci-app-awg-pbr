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

o = s.option(form.ListValue, 'cron_mode', _('Расписание автообновления'));
o.value('off', _('Выключено'));
o.value('6h', _('Каждые 6 часов'));
o.value('daily', _('Ежедневно'));
o.value('weekly', _('Еженедельно'));
o.default = 'daily';
o.rmempty = false;

o = s.option(form.Value, 'cron_time', _('Время обновления'),
_('Час:минута для ежедневного и еженедельного режимов (по умолчанию 04:30).'));
o.default = '04:30';
o.validate = function(section, value) {
return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value) || _('Ожидается формат ЧЧ:ММ, например 04:30');
};
o.depends('cron_mode', 'daily');
o.depends('cron_mode', 'weekly');

o = s.option(form.ListValue, 'cron_weekday', _('День недели'));
o.value('1', _('Понедельник'));
o.value('2', _('Вторник'));
o.value('3', _('Среда'));
o.value('4', _('Четверг'));
o.value('5', _('Пятница'));
o.value('6', _('Суббота'));
o.value('0', _('Воскресенье'));
o.default = '0';
o.depends('cron_mode', 'weekly');

return m.render();
}
});
