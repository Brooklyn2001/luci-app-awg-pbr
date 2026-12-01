'use strict';
'require view';
'require rpc';
'require ui';

var callStatus = rpc.declare({ object: 'luci.awg-pbr', method: 'status' });
var callRunUpdate = rpc.declare({ object: 'luci.awg-pbr', method: 'run_update' });
var callCleanStubs = rpc.declare({ object: 'luci.awg-pbr', method: 'clean_stubs' });
var callGetCustom = rpc.declare({ object: 'luci.awg-pbr', method: 'get_custom' });
var callSaveCustom = rpc.declare({ object: 'luci.awg-pbr', method: 'save_custom', params: [ 'content' ] });

return view.extend({
load: function() {
return Promise.all([ callStatus(), callGetCustom() ]);
},

render: function(data) {
				var st = data.at(0) || {};
		var custom = (data[1] && data[1].content) || '';

var isOk = (st.handshake_age >= 0 && st.handshake_age < 300);

var statusBadge = st.is_running
? ' <span style="color:#ef6c00;font-weight:bold;">(Выполняется обновление...)</span>'
: '';

var textarea = E('textarea', {
'class': 'cbi-input-textarea',
'style': 'width:100%; font-family:monospace;',
'rows': 10,
'placeholder': 'Введите корневые домены по одному на строку (например: example.com)'
}, custom);

var handleUpdate = function() {
callRunUpdate().then(function(res) {
ui.addNotification(null, E('p', res.output));
setTimeout(function() { window.location.reload(); }, 2500);
});
};

var handleClean = function() {
callCleanStubs().then(function(res) {
ui.addNotification(null, E('p', res.output || _('Очистка завершена')));
});
};

var handleSaveCustom = function() {
callSaveCustom(textarea.value).then(function(res) {
ui.addNotification(null, E('p', res.output || _('Пользовательский список сохранён')));
});
};

var sections = [
E('h2', _('AWG Split Routing — Статус и управление')),
E('div', { 'class': 'cbi-section' }, [
E('h3', _('Состояние маршрутизации')),
E('table', { 'class': 'table' }, [
E('tr', { 'class': 'tr' }, [
E('td', { 'class': 'td left', 'width': '35%' }, _('Интерфейс VPN')),
E('td', { 'class': 'td left' }, [ E('strong', st.interface || 'AWG1'), ' — ', E('span', { 'style': isOk ? 'color:#4caf50;font-weight:bold;' : 'color:#f44336;font-weight:bold;' }, isOk ? 'Активен (handshake ' + st.handshake_age + ' сек. назад)' : 'Нет связи или давно не обновлялся') ])
]),
E('tr', { 'class': 'tr' }, [
E('td', { 'class': 'td left' }, _('Доменов в списках')),
E('td', { 'class': 'td left' }, String(st.total_domains || 0))
]),
E('tr', { 'class': 'tr' }, [
E('td', { 'class': 'td left' }, _('Активных IP в nftset')),
E('td', { 'class': 'td left' }, String(st.active_domain_ips || 0))
]),
E('tr', { 'class': 'tr' }, [
E('td', { 'class': 'td left' }, _('Подсетей CDN (Telegram / Meta / WhatsApp)')),
E('td', { 'class': 'td left' }, String(st.cidr_subnets || 0))
]),
E('tr', { 'class': 'tr' }, [
E('td', { 'class': 'td left' }, _('Последнее автообновление')),
E('td', { 'class': 'td left' }, [ E('span', st.last_update || _('Никогда')), E('span', { 'innerHTML': statusBadge }) ])
])
]),
E('div', { 'style': 'margin-top:12px; display:flex; gap:10px;' }, [
E('button', { 'class': 'btn cbi-button-action', 'click': handleUpdate }, _('Обновить списки сейчас')),
E('button', { 'class': 'btn cbi-button-neutral', 'click': handleClean }, _('Очистить заглушки провайдера (188.186.x.x)'))
])
])
];

if (st.last_log) {
sections.push(E('div', { 'class': 'cbi-section' }, [
E('h3', _('Лог последнего обновления')),
E('pre', { 'style': 'white-space:pre-wrap; background:rgba(128,128,128,0.15); border:1px solid rgba(128,128,128,0.3); padding:10px; border-radius:4px;' }, st.last_log)
]));
}

sections.push(E('div', { 'class': 'cbi-section' }, [
E('h3', _('Пользовательский список доменов (custom_list.txt)')),
E('div', { 'class': 'cbi-section-descr' }, _('Указывайте корневые домены по одному на строку (поддомены подхватятся автоматически).')),
textarea,
E('div', { 'style': 'margin-top:10px;' }, [
E('button', { 'class': 'btn cbi-button-save', 'click': handleSaveCustom }, _('Сохранить и применить список'))
])
]));

return E('div', { 'class': 'cbi-map' }, sections);
},

handleSaveApply: null,
handleSave: null,
handleReset: null
});
