'use strict';
'require view';
'require form';
'require rpc';
'require ui';
'require uci';
'require tools.widgets as widgets';

var callExportConfig = rpc.declare({ object: 'luci.awg-pbr', method: 'export_config' });
var callImportConfig = rpc.declare({ object: 'luci.awg-pbr', method: 'import_config', params: [ 'uci', 'custom_list' ] });

return view.extend({
load: function() {
return uci.load('network');
},

render: function() {
var m, s, o;

// Дефолт основного интерфейса — первый реальный AmneziaWG/WireGuard из сети
// (как делает бэкенд), без хардкода имён.
var vpnIfaces = uci.sections('network', 'interface').filter(function(sec) {
return sec.proto === 'amneziawg' || sec.proto === 'wireguard';
}).map(function(sec) { return sec['.name']; });
var firstVpn = vpnIfaces[0] || '';

m = new form.Map('awg-pbr', _('Базовые настройки AWG Split Routing'),
_('Параметры привязки к интерфейсу AmneziaWG и локальному шифрованному DNS (https-dns-proxy).'));

s = m.section(form.NamedSection, 'global', 'main', _('Основные параметры'));
s.addremove = false;

o = s.option(form.Flag, 'enabled', _('Включить автообновление списков'));
o.rmempty = false;

o = s.option(widgets.NetworkSelect, 'interface', _('Основной интерфейс VPN (AmneziaWG)'),
_('Используется для DoH через VPN, загрузки Telegram и как интерфейс по умолчанию для источников.'));
o.default = firstVpn;
o.rmempty = false;

o = s.option(form.DynamicList, 'interfaces', _('Пул VPN-интерфейсов'),
_('Интерфейсы, доступные для привязки источников на вкладке «Списки и подсети». Основной интерфейс используется всегда, даже если не указан здесь.'));
uci.sections('network', 'interface').forEach(function(sec) {
if (sec['.name'] !== 'loopback')
o.value(sec['.name'], sec['.name']);
});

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

return m.render().then(function(node) {
var exportBtn = E('button', { 'class': 'btn cbi-button-action' }, _('Экспорт конфигурации'));
exportBtn.addEventListener('click', function() {
callExportConfig().then(function(res) {
var blob = new Blob([ JSON.stringify(res, null, 2) ], { type: 'application/json' });
var a = E('a', { 'href': URL.createObjectURL(blob), 'download': 'awg-pbr-config.json' });
document.body.appendChild(a);
a.click();
a.remove();
URL.revokeObjectURL(a.href);
});
});

var fileInput = E('input', { 'type': 'file', 'accept': '.json,application/json', 'style': 'display:none;' });
var importBtn = E('button', { 'class': 'btn cbi-button-neutral' }, _('Импорт конфигурации'));
importBtn.addEventListener('click', function() { fileInput.click(); });
fileInput.addEventListener('change', function() {
var f = fileInput.files[0];
fileInput.value = '';
if (!f)
return;
var reader = new FileReader();
reader.onload = function() {
var data;
try { data = JSON.parse(reader.result); }
catch (e) {
ui.addNotification(null, E('p', _('Файл не является корректным JSON')));
return;
}
if (!data || typeof data.uci !== 'string') {
ui.addNotification(null, E('p', _('В файле нет поля uci — это не экспорт AWG Split Routing')));
return;
}
ui.showModal(_('Импорт конфигурации'), [
E('p', _('Текущие настройки AWG Split Routing и пользовательский список доменов будут заменены содержимым файла. Продолжить?')),
E('div', { 'class': 'right' }, [
E('button', { 'class': 'btn', 'click': ui.hideModal }, _('Отмена')),
' ',
E('button', { 'class': 'btn cbi-button-positive', 'click': function() {
ui.hideModal();
callImportConfig(data.uci, data.custom_list || '').then(function(res) {
ui.addNotification(null, E('p', res.output || _('Импорт завершён')));
setTimeout(function() { location.reload(); }, 2000);
});
} }, _('Импортировать'))
])
]);
};
reader.readAsText(f);
});

node.appendChild(E('div', { 'class': 'cbi-section' }, [
E('h3', _('Экспорт / импорт конфигурации')),
E('div', { 'class': 'cbi-section-descr' }, _('Резервная копия настроек и пользовательского списка доменов (JSON) для быстрого переноса при перепрошивке роутера.')),
E('div', { 'style': 'display:flex; gap:10px;' }, [ exportBtn, importBtn, fileInput ])
]));
return node;
});
}
});
