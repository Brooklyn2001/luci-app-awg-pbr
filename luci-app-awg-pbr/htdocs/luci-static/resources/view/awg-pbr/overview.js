'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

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
		var custom = (data.at(1) && data.at(1).content) || '';

		var hsEl = E('span');
		var domTotalEl = E('span');
		var domIpsEl = E('span');
		var cidrNetsEl = E('span');
		var lastUpdEl = E('span');
		var runningBadgeEl = E('span', { 'style': 'color:#ff9800;font-weight:bold;margin-left:8px;' });
		var logPreEl = E('pre', {
			'style': 'white-space:pre-wrap; background:rgba(128,128,128,0.15); border:1px solid rgba(128,128,128,0.3); padding:10px; border-radius:4px;'
		});
		var logSectionEl = E('div', { 'class': 'cbi-section', 'style': 'display:none;' }, [
			E('h3', _('Лог последнего обновления')),
			logPreEl
		]);

		var updateView = function(s) {
			var isOk = (s.handshake_age >= 0 && s.handshake_age < 300);
			hsEl.style.color = isOk ? '#4caf50' : '#f44336';
			hsEl.style.fontWeight = 'bold';
			hsEl.textContent = isOk
				? ('Активен (handshake ' + s.handshake_age + ' сек. назад)')
				: 'Нет связи или давно не обновлялся';

			domTotalEl.textContent = String(s.total_domains || 0);
			domIpsEl.textContent = String(s.active_domain_ips || 0);
			cidrNetsEl.textContent = String(s.cidr_subnets || 0);
			lastUpdEl.textContent = s.last_update || _('Никогда');
			runningBadgeEl.textContent = s.is_running ? _('(Выполняется обновление...)') : '';

			if (s.last_log) {
				logPreEl.textContent = s.last_log;
				logSectionEl.style.display = '';
			}
		};

		updateView(st);

		poll.add(function() {
			return callStatus().then(function(newSt) {
				updateView(newSt);
			});
		}, 3);

		var textarea = E('textarea', {
			'class': 'cbi-input-textarea',
			'style': 'width:100%; font-family:monospace;',
			'rows': 10,
			'placeholder': 'Введите корневые домены по одному на строку (например: example.com)'
		}, custom);

		var handleUpdate = function() {
			callRunUpdate().then(function(res) {
				ui.addNotification(null, E('p', res.output));
				callStatus().then(updateView);
			});
		};

		var handleClean = function() {
			callCleanStubs().then(function(res) {
				ui.addNotification(null, E('p', res.output || _('Очистка завершена')));
				callStatus().then(updateView);
			});
		};

		var handleSaveCustom = function() {
			callSaveCustom(textarea.value).then(function(res) {
				ui.addNotification(null, E('p', res.output || _('Пользовательский список сохранён')));
				callStatus().then(updateView);
			});
		};

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', _('AWG Split Routing — Статус и управление')),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Состояние маршрутизации')),
				E('table', { 'class': 'table' }, [
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left', 'width': '35%' }, _('Интерфейс VPN')),
						E('td', { 'class': 'td left' }, [ E('strong', st.interface || 'AWG1'), ' — ', hsEl ])
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('Доменов в списках')),
						E('td', { 'class': 'td left' }, domTotalEl)
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('Активных IP в nftset')),
						E('td', { 'class': 'td left' }, domIpsEl)
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('Подсетей CDN (Telegram / Meta / WhatsApp)')),
						E('td', { 'class': 'td left' }, cidrNetsEl)
					]),
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td left' }, _('Последнее автообновление')),
						E('td', { 'class': 'td left' }, [ lastUpdEl, runningBadgeEl ])
					])
				]),
				E('div', { 'style': 'margin-top:12px; display:flex; gap:10px;' }, [
					E('button', { 'class': 'btn cbi-button-action', 'click': handleUpdate }, _('Обновить списки сейчас')),
					E('button', { 'class': 'btn cbi-button-neutral', 'click': handleClean }, _('Очистить заглушки провайдера'))
				])
			]),
			logSectionEl,
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Пользовательский список доменов (custom_list.txt)')),
				E('div', { 'class': 'cbi-section-descr' }, _('Указывайте корневые домены по одному на строку (поддомены подхватятся автоматически).')),
				textarea,
				E('div', { 'style': 'margin-top:10px;' }, [
					E('button', { 'class': 'btn cbi-button-save', 'click': handleSaveCustom }, _('Сохранить и применить список'))
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
