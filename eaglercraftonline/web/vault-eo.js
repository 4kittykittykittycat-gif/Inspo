	// ---- Eaglercraft Online (maz_35): our own account keys, out of every mod's reach ----
	// The page keeps working with localStorage as before, but these keys aren't there: not through getItem, not as
	// properties, not in a listing, not in another tab's storage events. eaglercraftonline/web/eo.js claims the real ones
	// once, before any mod can run. Nothing is deleted: the launcher uses some of them too.
	(function () {
		// eaglercraftonline.mods only says which mods failed here, and the mod list has to read it. Mods themselves can't.
		var OURS = /^(?:chromium\.account|eaglercraftonline\.(?!mods$)|wispcraft)/i;
		var ACCOUNT_HOST = /^(?:[a-z0-9-]+\.)*(?:eaglercraft\.online|eaglercraftonline\.com|chromiumclient\.com)$/;
		var native = { get: callStorageGet, set: callStorageSet, key: callStorageKey };
		if (!nativeLocalStorage || !native.get || !native.set || !native.key || typeof Proxy !== "function") { return; }
		var remove = uncurryThis(nativeStorageProto.removeItem);
		var clear = uncurryThis(nativeStorageProto.clear);
		var ownKeys = Reflect.ownKeys, getDesc = nativeGetOwnPropDesc;
		function ours(k) { return typeof k === "string" && callReExec(OURS, k) !== null; }
		function blocked(k) { recordBlockedAttempt("storage_get", String(k), "blocked access to an Eaglercraft Online account key"); }
		function listed(real) {
			var all = ownKeys(real), out = [];
			for (var i = 0; i < all.length; i++) { if (!ours(all[i])) { callArrPush(out, all[i]); } }
			return out;
		}
		function guarded(real) {
			var api = nullObj();
			api.getItem = function (k) { k = String(k); if (ours(k)) { blocked(k); return null; } return real.getItem(k); };
			api.setItem = function (k, v) { k = String(k); if (ours(k)) { blocked(k); return; } real.setItem(k, v); };
			api.removeItem = function (k) { k = String(k); if (ours(k)) { blocked(k); return; } remove(real, k); };
			api.key = function (i) { var all = listed(real); return all[i >>> 0] === undefined || isHardBlockedStorageKey(all[i >>> 0]) ? null : all[i >>> 0]; };
			api.clear = function () { var all = listed(real); for (var i = 0; i < all.length; i++) { remove(real, all[i]); } };
			nativeFreeze(api);
			return new Proxy(real, {
				get: function (t, k) {
					if (ours(k)) { blocked(k); return undefined; }
					if (k === "length") { return listed(real).length; }
					if (typeof k === "string" && api[k]) { return api[k]; }
					if (typeof k === "string" && isHardBlockedStorageKey(k)) { return undefined; }
					return real[k];
				},
				set: function (t, k, v) { if (ours(k)) { blocked(k); return true; } api.setItem(k, v); return true; },
				has: function (t, k) { return !ours(k) && k in real; },
				deleteProperty: function (t, k) { api.removeItem(k); return true; },
				defineProperty: function () { return false; },
				setPrototypeOf: function () { return false; },
				preventExtensions: function () { return false; },
				ownKeys: function () { return listed(real); },
				getOwnPropertyDescriptor: function (t, k) { return ours(k) ? undefined : getDesc(real, k); }
			});
		}
		var local = guarded(nativeLocalStorage), session = nativeSessionStorage ? guarded(nativeSessionStorage) : null;
		nativeDefineProperty(root, "localStorage", { get: function () { return local; }, enumerable: true, configurable: false });
		if (session) { nativeDefineProperty(root, "sessionStorage", { get: function () { return session; }, enumerable: true, configurable: false }); }
		// A storage event carries the key, both values and the real storage.
		if (nativeAddEventListener) {
			nativeAddEventListener("storage", function (e) { if (e.key === null || ours(e.key)) { e.stopImmediatePropagation(); } }, true);
		}
		if (typeof root.StorageEvent === "function") {
			try { nativeDefineProperty(root.StorageEvent.prototype, "storageArea", { get: function () { return null; }, configurable: false }); } catch (e) {}
		}

		// The account server only hears from us. A mod's code runs in this page, so its requests are refused here.
		function accountServer(url) {
			try {
				var u = new NativeURL(typeof url === "object" && url && typeof url.url === "string" ? url.url : String(url), root.location ? root.location.href : undefined);
				return callReExec(ACCOUNT_HOST, callStrToLower(urlProp(u, callUrlHostname, "hostname"))) !== null
					&& callStrIndexOf(urlProp(u, callUrlPathname, "pathname"), "/api") === 0;
			} catch (e) { return false; }
		}
		function refuse(url) {
			recordBlockedAttempt("account_server", String(url).slice(0, 80), "blocked request to the account server");
			return makeSecurityError("Requests to the account server are blocked");
		}
		if (nativeFetch) {
			nativeDefineProperty(root, "fetch", {
				value: function (input, init) {
					return accountServer(input) ? promiseReject(refuse(input)) : init === undefined ? nativeFetch(input) : nativeFetch(input, init);
				}, writable: true, enumerable: true, configurable: true
			});
		}
		if (NativeXHR && NativeXHR.prototype) {
			var open = uncurryApply.bind(null, NativeXHR.prototype.open);
			nativeDefineProperty(NativeXHR.prototype, "open", {
				value: function (method, url) { if (accountServer(url)) { throw refuse(url); } return open(this, arguments); },
				writable: true, configurable: true // the single file puts its own over this one; the native one stays out of reach
			});
		}
		if (root.navigator && typeof root.navigator.sendBeacon === "function" && root.Navigator) {
			var beacon = uncurryThis(root.Navigator.prototype.sendBeacon);
			nativeDefineProperty(root.Navigator.prototype, "sendBeacon", {
				value: function (url, data) { if (accountServer(url)) { refuse(url); return false; } return beacon(this, url, data); },
				writable: false, configurable: false
			});
		}
		var claimed = false;
		nativeDefineProperty(root, "__eoClaim", {
			value: function () {
				if (claimed) { recordBlockedAttempt("eo_claim", "__eoClaim", "account storage was already claimed"); return null; }
				claimed = true;
				var storage = nullObj();
				storage.getItem = function (k) { return ours(k) ? native.get(nativeLocalStorage, k) : null; };
				storage.setItem = function (k, v) { if (ours(k)) { native.set(nativeLocalStorage, k, String(v)); } };
				storage.removeItem = function (k) { if (ours(k)) { remove(nativeLocalStorage, k); } };
				return nativeFreeze({ storage: nativeFreeze(storage), fetch: nativeFetch });
			},
			writable: false, enumerable: false, configurable: false
		});
	})();

