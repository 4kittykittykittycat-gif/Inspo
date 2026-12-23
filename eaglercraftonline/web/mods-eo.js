	// ---- Eaglercraft Online: which mods work. eaglercraftonline/apply.py puts this in front of the script's exports.
	// Every mod is one of: works (we played with this exact file), checking, untested, no (it can't be added, and why).
	var EO_STATUS = /*EO_STATUS*/{ mods: {} };
	var EO_KEY = "eaglercraftonline.mods";
	var eoBySha = Object.create(null), eoFits = Object.create(null), eoChecks = Object.create(null), eoRevision = 1;
	var eoVerdicts = new WeakMap(), eoQueue = Promise.resolve(), eoWanted = "";
	(function () {
		Object.keys(EO_STATUS.mods).forEach(function (id) {
			var files = EO_STATUS.mods[id].files || [];
			files.forEach(function (f) { eoBySha[f.sha1] = f; });
		});
	})();

	function eoSaved() {
		var v = null;
		try { v = JSON.parse(localStorage.getItem(EO_KEY) || "null"); } catch (e) { v = null; }
		if (!v || typeof v !== "object" || !v.files || typeof v.files !== "object") { return { files: {} }; }
		// a newer build may run what an older one couldn't
		for (var k in v.files) { if (EO_STATUS.build && v.files[k] && v.files[k].build && v.files[k].build !== EO_STATUS.build) { delete v.files[k]; } }
		return v;
	}
	/** Remembers why one file can't be used on this computer. */
	function eoRemember(key, why, id) {
		var v = eoSaved();
		v.files[key] = { why: String(why).slice(0, 160), id: id || "", build: EO_STATUS.build || "" };
		var keys = Object.keys(v.files);
		while (keys.length > 300) { delete v.files[keys.shift()]; }
		try { localStorage.setItem(EO_KEY, JSON.stringify(v)); } catch (e) {}
		eoRevision++;
	}
	function eoShort(why) {
		return String(why || "").replace(/^Error: /, "").replace(/\s+/g, " ").trim().slice(0, 160);
	}
	/** The files of a project we played with: the one that works, or null. */
	function eoWorking(id) {
		var p = EO_STATUS.mods[id];
		var found = p && p.files.filter(function (f) { return f.result === "works" && !eoSaved().files[f.file]; })[0];
		return found || null;
	}

	/** One mod file, read here: "" or the reason it can't be added. */
	function eoFileProblem(raw, filename) {
		var u8 = toUint8Array(raw);
		if (!u8 || u8.length < 22) { return "This isn't a mod file"; }
		var sha = eoVerdicts.get(u8);
		if (!sha) { sha = bytesToHex(sha1(u8)); eoVerdicts.set(u8, sha); }
		var known = eoBySha[sha], saved = eoSaved().files;
		if (saved[sha]) { return saved[sha].why; }
		if (filename && saved[filename]) { return saved[filename].why; }
		if (known) { return known.result === "works" ? "" : known.reason; }
		var meta = inspectJarMetadata(u8, filename || "");
		if (!meta.ok) { return ""; } // the game's own reader says what's wrong with it
		var why = getImpossibleModReason(meta.modId, "");
		if (why) { return eoShort(why); }
		for (var i = 0; i < meta.rootExternalDepends.length; i++) {
			if (getImpossibleModReason(meta.rootExternalDepends[i], "")) {
				return "Needs " + meta.rootExternalDepends[i] + ", which can't run in a browser";
			}
		}
		if (eoNative(u8, 0)) { return "Has parts made for Windows, Mac or Linux"; }
		return "";
	}
	function eoNative(u8, depth) {
		var zip;
		try { zip = indexZipEntries(u8); } catch (e) { return false; }
		if (!zip) { return false; }
		for (var i = 0; i < zip.names.length; i++) {
			var n = zip.names[i].toLowerCase();
			if (/\.(dll|so|dylib|jnilib)$/.test(n)) { return true; }
			if (depth < 1 && n.endsWith(".jar") && zip.entries[zip.names[i]].uncompSize < 24 * 1024 * 1024) {
				var inner = null;
				try { inner = readZipEntryBytes(u8, zip.entries[zip.names[i]], 24 * 1024 * 1024); } catch (e2) {}
				if (inner && eoNative(inner, depth + 1)) { return true; }
			}
		}
		return false;
	}

	/** "state|reason" for the list. Costs nothing: no request, no download. version and sha1 only for one certain file. */
	function eoState(id, slug, version, sha1) {
		var p = EO_STATUS.mods[id], good = eoWorking(id), saved = eoSaved().files, k;
		if (sha1) {
			if (saved[sha1]) { return "no|" + saved[sha1].why; }
			if (eoBySha[sha1]) { return eoBySha[sha1].result === "works" ? "works|" : "no|" + eoBySha[sha1].reason; }
		} else if (good) { return "works|"; }
		var why = getImpossibleModReason(slug, id);
		if (why) { return "no|" + eoShort(why); }
		if (!sha1 && p && p.files.length) { return "no|" + p.files[p.files.length - 1].reason; }
		for (k in saved) { if (saved[k].id && saved[k].id === id && !sha1) { return "no|" + saved[k].why; } }
		if (eoFits[id]) { return "no|" + eoFits[id]; }
		var c = eoChecks[id + ":" + (version || "")];
		if (c) { return c.state + "|" + c.why; }
		return "untested|" + (sha1 && good ? "We tested another file of this mod" : "Might not work");
	}

	/** What a search answer already says: no file for a version or loader this game can run. */
	function eoFit(hit) {
		if (!hit || hit.projectType !== "mod" || !hit.id) { return; }
		var why = "";
		if (hit.eoVersions.length && !hit.eoVersions.some(isCompatMcVersion)) { why = "No file for Minecraft 26.3"; }
		else if (hit.loaders.length && !hit.loaders.some(function (l) { return /^(fabric|quilt|forge|neoforge|datapack)$/.test(l); })) { why = "Not made for Fabric"; }
		if (why) { eoFits[hit.id] = why; }
		delete hit.eoVersions;
	}

	/** The quick check of a selected mod: its files are read before the button wakes up. One at a time, the newest first. */
	function eoCheck(id, slug, title, version) {
		var key = id + ":" + (version || "");
		eoWanted = key;
		if (eoChecks[key] || eoState(id, slug, version, "").indexOf("untested") !== 0) { return; }
		eoChecks[key] = { state: "checking", why: "Reading the mod's files" };
		eoRevision++;
		eoQueue = eoQueue.then(function () {
			if (eoWanted !== key) { delete eoChecks[key]; eoRevision++; return null; } // passed over quickly
			return resolveInstallPlan({ projectId: id, slug: slug, title: title, projectType: "mod", loader: "fabric", versionId: version || "" }).then(function () {
				eoChecks[key] = { state: "untested", why: "Might not work" };
			}, function (e) {
				var why = eoShort(e && e.message || e);
				if (e && e.eoRefused || /only (supports|has)|No (compatible|downloadable)|built for|can't run|cannot run|requires|Needs /.test(why)) {
					eoChecks[key] = { state: "no", why: why };
				} else { // no internet, or Modrinth is busy: asked again next time, and always before anything is added
					delete eoChecks[key];
					eoWanted = "";
				}
			}).then(function () { eoRevision++; });
		});
	}

	function eoRefused(why) { var e = new Error(why); e.eoRefused = true; return e; }

	/** Reads every file of a plan before the first one is added. */
	function eoVerify(plan) {
		// "incompatibleDeps" also lists mods that only clash with this one, so the needed ones come from the messages.
		var skipped = (plan.missingUnresolved || []).concat((plan.warnings || []).map(function (w) {
			var m = /^Skipped (?:unusable dependency |incompatible dependency )?(.+?)(?: \((?:not used in|requires )|: )/.exec(w);
			return m && w.indexOf("Skipped dependencies for ") !== 0 ? m[1] : "";
		}).filter(Boolean));
		var root = plan.items[plan.items.length - 1];
		if (skipped.length && !(root && eoBySha[root.sha1] && eoBySha[root.sha1].result === "works")) {
			return Promise.reject(eoRefused("Needs " + skipped[0] + ", which doesn't work here"));
		}
		return plan.items.reduce(function (before, item) {
			return before.then(function () {
				if (item.projectType && item.projectType !== "mod") { return null; }
				var known = eoBySha[item.sha1];
				if (known && known.result === "works") { return null; }
				return downloadFileInternal(item.fileUrl, null, item.sha1, item.sha512, true, false).then(function (bytes) {
					var why = eoFileProblem(bytes, item.filename);
					if (!why) { return; }
					throw eoRefused(item.isDependency ? "Needs " + item.title + ": " + why : why);
				});
			});
		}, Promise.resolve()).then(function () { return plan; });
	}

	var eoResolve = resolveInstallPlan, eoResolveMissing = resolveMissingJarDependencies, eoMap = mapSearchHit, eoFacets = buildFacets;
	resolveInstallPlan = function (opts) {
		if (!opts || (opts.projectType && opts.projectType !== "mod")) { return eoResolve(opts); }
		var id = String(opts.projectId || ""), good = !opts.versionId && eoWorking(id);
		if (good) { opts = shallowCloneOpts(opts, "versionId", good.version); }
		var state = eoState(id, opts.slug, opts.versionId, "").split("|");
		if (state[0] === "no" && !opts.versionId) { return Promise.reject(eoRefused(state.slice(1).join("|"))); }
		return eoResolve(opts).then(eoVerify);
	};
	resolveMissingJarDependencies = function (items, opts) {
		return eoResolveMissing(items, opts).then(function (plan) {
			return plan.items.length ? eoVerify(plan) : plan;
		});
	};
	// Mods that can't run are shown dark, not hidden.
	applyImpossibleFilter = function (res) { return res; };
	mapSearchHit = function (h) {
		var hit = eoMap(h);
		hit.eoVersions = Array.isArray(h.versions) ? h.versions : [];
		eoFit(hit);
		return hit;
	};
	buildFacets = function (projectType, mcVersion, loader, category) {
		if (mcVersion !== "works") { return eoFacets(projectType, mcVersion, loader, category); }
		var facets = JSON.parse(eoFacets(projectType, "any", "all", category));
		facets.push(Object.keys(EO_STATUS.mods).filter(eoWorking).map(function (id) { return "project_id:" + id; }));
		return JSON.stringify(facets);
	};
	var eoSearch = search;
	search = function (opts) {
		if (!opts || opts.mcVersion !== "works") { return eoSearch(opts); }
		if (!Object.keys(EO_STATUS.mods).some(eoWorking)) {
			return Promise.resolve({ hits: [], offset: 0, limit: 0, rawHitCount: 0, nextOffset: 0, totalHits: 0, hasMore: false,
				appliedLoader: "all", appliedCategory: "", appliedMcVersion: "works", fallbackNote: "No tested mods yet. Pick \"All\" to see the rest" });
		}
		return eoSearch(Object.assign({}, opts, { autoFallback: false })).then(function (res) {
			return res.hits.length ? res : shallowCloneOpts(res, "fallbackNote", "No tested mod found. Pick \"All\" to see the rest");
		});
	};
	// ---- end of Eaglercraft Online

