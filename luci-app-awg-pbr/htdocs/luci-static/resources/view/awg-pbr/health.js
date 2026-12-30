'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

var callHealth = rpc.declare({ object: 'luci.awg-pbr', method: 'health' });
var callToggleOffload = rpc.declare({ object: 'luci.awg-pbr', method: 'toggle_offloading' });
var callTestDomain = rpc.declare({ object: 'luci.awg-pbr', method: 'test_domain', params: [ 'domain' ] });

return view.extend({
	load: function() {
		return callHealth();
	},

	render: function(h) {
		h = h || {};

		var compBodyEl = E('tbody');
		var dnsBodyEl = E('tbody');
		var ifaceBodyEl = E('tbody');
		var healthIcon = function(ok) {
			return E('span', { 'style': (ok ? 'color:#4caf50' : 'color:#f44336') + ';font-weight:bold;' }, ok ? '✓' : '✗');
		};
		var healthRow = function(bodyEl, label, ok, hint) {
			bodyEl.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, label),
				E('td', { 'class': 'td left' }, [ healthIcon(ok), hint ? E('span', { 'style': 'color:#888;' }, ' — ' + hint) : null ])
			]));
		};

		var offloadBtn = E('button', { 'class': 'btn cbi-button-action' }, _('Отключить Flow Offloading'));
		offloadBtn.addEventListener('click', function() {
			callToggleOffload().then(function(res) {
				ui.addNotification(null, E('p', res.output || _('Flow Offloading отключен')));
				callHealth().then(renderHealth);
			});
		});

		var renderHealth = function(hh) {
			while (compBodyEl.firstChild)
				compBodyEl.removeChild(compBodyEl.firstChild);
			while (dnsBodyEl.firstChild)
				dnsBodyEl.removeChild(dnsBodyEl.firstChild);
			while (ifaceBodyEl.firstChild)
				ifaceBodyEl.removeChild(ifaceBodyEl.firstChild);

			// Группа 1: инфраструктура — пакеты, сервисы, фаервол.
			healthRow(compBodyEl, _('dnsmasq-full с nftset'), !!hh.dnsmasq_nftset, hh.dnsmasq_nftset ? _('поддерживает nftset') : _('установите dnsmasq-full'));
			healthRow(compBodyEl, _('Сервис pbr'), !!hh.pbr_running, hh.pbr_running ? _('запущен') : _('не запущен'));
			healthRow(compBodyEl, _('Автозагрузка pbr'), !!hh.pbr_enabled, hh.pbr_enabled ? _('включена') : _('выключена — маршрутизация не поднимется после перезагрузки'));
			healthRow(compBodyEl, _('Flow Offloading'), !hh.offloading, hh.offloading ? _('включён — отключите') : _('выключен'));

			// Группа 2: DNS.
			healthRow(dnsBodyEl, _('DoH через VPN') + ' (127.0.0.1:' + (hh.doh_port || 5053) + ')', !!hh.doh_vpn, hh.doh_vpn ? _('отвечает') : _('недоступен'));
			healthRow(dnsBodyEl, _('DoH через WAN') + ' (127.0.0.1:' + (hh.doh_port_wan || 5054) + ')', !!hh.doh_wan, hh.doh_wan ? _('отвечает') : _('недоступен'));

			// Группа 3: интерфейсы пула — статус интерфейса и его nft-наборы рядом.
			// Ключи объекта в порядке $IFACES бэкенда: основной интерфейс первым.
			Object.keys(hh.ifaces || {}).forEach(function(name) {
				var ii = hh.ifaces[name] || {};
				var nftOk = !!(ii.nft_dom && ii.nft_cidr);
				var nftHint = nftOk ? _('домены и подсети на месте') : [
					ii.nft_dom ? null : _('нет набора доменов'),
					ii.nft_cidr ? null : _('нет набора подсетей')
				].filter(function(s) { return s; }).join(', ');
				healthRow(ifaceBodyEl, _('VPN-интерфейс ' + name), !!ii.up, ii.up ? _('поднят') : _('не найден'));
				healthRow(ifaceBodyEl, _('nft-сеты ' + name), nftOk, nftHint);
			});

			// Кнопка отключения — только пока offloading реально мешает.
			offloadBtn.style.display = hh.offloading ? '' : 'none';
		};

		renderHealth(h);

		poll.add(function() {
			return callHealth().then(renderHealth);
		}, 5);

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
				if (res.list_interface)
					lines.push('Интерфейс списка: ' + res.list_interface);
				lines.push('VPN-интерфейс: ' + (res.interface || 'не определён'));
				lines.push('Резолвится в IP: ' + (res.resolved_ips || '—'));
				lines.push('IP в nftset (пойдёт через VPN): ' + (res.in_nftset || '—'));
				lines.push('Маршрут: ' + (res.route || '—'));
				domainOutEl.textContent = lines.join('\n');
			});
		};

		var healthTable = function(title, descr, bodyEl, extra) {
			return E('div', { 'class': 'cbi-section' }, [
				E('h4', title),
				descr ? E('div', { 'class': 'cbi-section-descr' }, descr) : null,
				E('table', { 'class': 'table' }, bodyEl),
				extra ? E('div', { 'style': 'margin-top:10px;' }, extra) : null
			]);
		};

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', _('AWG Split Routing — Диагностика окружения')),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Health Check')),
				E('div', { 'class': 'cbi-section-descr' }, _('Проверка компонентов, необходимых для выборочной маршрутизации через VPN. Обновляется автоматически каждые 5 секунд.')),
			]),
			healthTable(_('Компоненты и сервисы'), null, compBodyEl, [ offloadBtn ]),
			healthTable(_('DNS'), null, dnsBodyEl),
			healthTable(_('Интерфейсы VPN и nft-наборы'), null, ifaceBodyEl),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Проверить маршрутизацию домена')),
				E('div', { 'style': 'display:flex; gap:10px; align-items:center;' }, [
					domainInput,
					E('button', { 'class': 'btn cbi-button-action', 'click': handleTestDomain }, _('Проверить'))
				]),
				domainOutEl
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
