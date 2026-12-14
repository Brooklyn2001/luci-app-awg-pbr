'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

var callHealth = rpc.declare({ object: 'luci.awg-pbr', method: 'health' });
var callToggleOffload = rpc.declare({ object: 'luci.awg-pbr', method: 'toggle_offloading' });

return view.extend({
	load: function() {
		return callHealth();
	},

	render: function(h) {
		h = h || {};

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

		var offloadBtn = E('button', { 'class': 'btn cbi-button-action' }, _('Отключить Flow Offloading'));
		offloadBtn.addEventListener('click', function() {
			callToggleOffload().then(function(res) {
				ui.addNotification(null, E('p', res.output || _('Flow Offloading отключен')));
				callHealth().then(renderHealth);
			});
		});

		renderHealth(h);

		poll.add(function() {
			return callHealth().then(renderHealth);
		}, 5);

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', _('AWG Split Routing — Диагностика окружения')),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', _('Health Check')),
				E('div', { 'class': 'cbi-section-descr' }, _('Проверка компонентов, необходимых для выборочной маршрутизации через VPN. Обновляется автоматически каждые 5 секунд.')),
				E('table', { 'class': 'table' }, healthBodyEl),
				E('div', { 'style': 'margin-top:10px;' }, [ offloadBtn ])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
