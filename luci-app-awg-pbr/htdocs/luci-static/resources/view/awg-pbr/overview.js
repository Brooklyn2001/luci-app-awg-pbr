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
var callHealth = rpc.declare({ object: 'luci.awg-pbr', method: 'health' });
var callToggleOffload = rpc.declare({ object: 'luci.awg-pbr', method: 'toggle_offloading' });
var callTestDomain = rpc.declare({ object: 'luci.awg-pbr', method: 'test_domain', params: [ 'domain' ] });

return view.extend({
	load: function() {
		return Promise.all([ callStatus(), callGetCustom(), callHealth() ]);
	},

	render: function(data) {
		var st = data.at(0) || {};
		var custom = (data.at(1) && data.at(1).content) || '';
		var h = data.at(2) || {};

		var hsEl = E('span');
		var domTotalEl = E('span');
		var domIpsEl = E('span');
		var cidrNetsEl = E('span');
		var lastUpdEl = E('span');
		var runningBadgeEl = E('span', { 'style': 'color:#ff9800;font-weight:bold;margin-left:8px;' });
		var nftWarnEl = E('div', { 'style': 'display:none; margin:8px 0 0; padding:8px 10px; border:1px solid #f44336; border-radius:4px; color:#f44336; font-weight:bold; background:rgba(244,67,54,0.06);' });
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

			var missing = [];
			if (s.nft_dom_set === 0)
				missing.push('pbr_' + s.interface + '_4_dst_ip_user');
			if (s.nft_cidr_set === 0)
				missing.push('pbr_' + s.interface + '_4_dst_ip_cidr_lists');
			if (missing.length) {
				nftWarnEl.textContent = 'Не найдены nft-наборы pbr: ' + missing.join(', ') +
					'. Убедитесь, что сервис pbr запущен и настроен на интерфейс ' + (s.interface || 'AWG1') + '.';
				nftWarnEl.style.display = '';
			}
			else {
				nftWarnEl.style.display = 'none';
			}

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

		var healthBodyEl = E('tbody');
		var healthIcon = function(ok) {
			return E('span', { 'style': (ok ? 'color:#4caf50' : 'color:#f44336') + ';font-weight:bold;' }, ok ? '\u2713' : '\u2717');
		};
		var healthRow = function(label, ok, hint) {
			healthBodyEl.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, label),
				E('td', { 'class': 'td left' }, [ healthIcon(ok), hint ? E('span', { 'style': 'color:#888;' }, ' — ' + hint) : null ])
			]));
		};
		var offloadBtn = E('button', { 'class': 'btn cbi-button-action' }, _('Отключить Flow Offloading'));
		var handleToggleOffload = function() {
			callToggleOffload().then(function(res) {
				ui.addNotification(null, E('p', res.output || _('Flow Offloading отключен')));
				callHealth().then(renderHealth);
			});
		};
		offloadBtn.addEventListener('click', handleToggleOffload);

		var renderHealth = function(hh) {
			while (healthBodyEl.firstChild)
				healthBodyEl.removeChild(healthBodyEl.firstChild);
			healthRow(_('dnsmasq-full с nftset'), !!hh.dnsmasq_nftset, hh.dnsmasq_nftset ? _('поддерживает nftset') : _('установите dnsmasq-full'));
			healthRow(_('Сервис pbr'), !!hh.pbr_running, hh.pbr_running ? _('запущен') : _('не запущен'));
			healthRow(_('VPN-интерфейс ' + (hh.interface || 'AWG1')), !!hh.iface_up, hh.iface_up ? _('поднят') : _('не найден'));
			healthRow(_('Flow Offloading'), !hh.offloading, hh.offloading ? _('включён — отключите') : _('выключен'));
			healthRow(_('DoH через VPN') + ' (127.0.0.1:' + (hh.doh_port || 5053) + ')', !!hh.doh_vpn, hh.doh_vpn ? _('отвечает') : _('недоступен'));
			healthRow(_('DoH через WAN') + ' (127.0.0.1:' + (hh.doh_port_wan || 5054) + ')', !!hh.doh_wan, hh.doh_wan ? _('отвечает') : _('недоступен'));
			healthRow(_('nft-набор доменов'), !!hh.nft_dom_set, hh.nft_dom_set ? _('существует') : _('отсутствует'));
			healthRow(_('nft-набор подсетей'), !!hh.nft_cidr_set, hh.nft_cidr_set ? _('существует') : _('отсутствует'));
		};

		renderHealth(h);

		var domainInput = E('input', { 'class': 'cbi-input-text', 'type': 'text', 'placeholder': 'youtube.com' });
		var domainOutEl = E('pre', {
			'style': 'white-space:pre-wrap; background:rgba(128,128,128,0.1); border:1px solid rgba(128,128,128,0.3); padding:8px; border-radius:4px; margin-top:8px; min-height:1em;'
		});
		var handleTestDomain = function() {
			var dom = (domainInput.value || '').trim();
			if (!dom)
				return;
			domainOutEl.textContent = 'Проверка ' + dom + '...';
			callTestDomain(dom).then(function(res) {
				var lines = [];
				lines.push('Домен: ' + res.domain);
				lines.push('В списке маршрутизации: ' + (res.in_list ? 'ДА' : 'нет'));
				lines.push('VPN-интерфейс: ' + (res.interface || 'AWG1'));
				lines.push('Резолвится в IP: ' + (res.resolved_ips || '—'));
				lines.push('IP в nftset (пойдёт через VPN): ' + (res.in_nftset || '—'));
				lines.push('Маршрут: ' + (res.route || '—'));
				domainOutEl.textContent = lines.join('\n');
			});
		};

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', _('AWG Split Routing — Статус и управление')),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Диагностика окружения (Health Check)')),
				E('table', { 'class': 'table' }, healthBodyEl),
				E('div', { 'style': 'margin-top:10px;' }, [ offloadBtn ])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Проверить маршрутизацию домена')),
				E('div', { 'style': 'display:flex; gap:10px; align-items:center;' }, [
					domainInput,
					E('button', { 'class': 'btn cbi-button-action', 'click': handleTestDomain }, _('Проверить'))
				]),
				domainOutEl
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Состояние маршрутизации')),
				nftWarnEl,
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
