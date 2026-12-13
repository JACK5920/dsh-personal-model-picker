//#region lib/types/client/service.js (ported to 0.3.0-rc.1 API)
/** Map with enumerable values, keyed by object identity (sessions, bindings). */
var WeakMapWithValues = class {
	keys = new WeakMap();
	valueSet = new Set();
	values = this.valueSet;
	get(key) { return this.keys.get(key); }
	has(key) { return this.keys.has(key); }
	set(key, value) {
		if (this.keys.has(key)) {
			const previous = this.keys.get(key);
			if (previous === value) return this;
			this.valueSet.delete(previous);
		}
		this.keys.set(key, value);
		this.valueSet.add(value);
		return this;
	}
	delete(key) {
		if (!this.keys.has(key)) return false;
		const value = this.keys.get(key);
		const deleted = this.keys.delete(key);
		this.valueSet.delete(value);
		return deleted;
	}
};

/** The `ctx.modelDirectories` session model-selection service. */
var ModelDirectoryResolver = class extends _deepseek_ai_cordis.Service {
	static inject = [
		"sessions",
		"remote",
		"remote.session",
		"remote.models",
		"remote.subagents"
	];
	live = { directories: new WeakMapWithValues() };
	catalog;
	/** Localized composer-block copy; this plugin owns the string it raises. */
	blockReason;
	constructor(ctx, config) {
		super(ctx, "modelDirectories");
		this.blockReason = config.blockReason;
		this.catalog = new ModelCatalogDirectory(ctx);
		this.catalog.load().catch(() => {});
		ctx.on("connection/reset", () => {
			this.catalog.resetGeneration();
			for (const directory of this.live.directories.values) directory.resetConnected();
		});
		ctx.remote.$on("llm/adapters-updated", () => { this.catalog.refresh(); });
		ctx.remote.$on("llm/models-updated", () => { this.catalog.refresh(); });
		ctx.remote.$on("settings/document-updated", () => { this.catalog.refresh(); });
		ctx.remote.$on("credentials/record-updated", () => { this.catalog.refresh(); });
		ctx.remote.$on("credentials/reference-updated", () => { this.catalog.refresh(); });
	}
	/**
	* Resolve the per-session shared directory. Accepts a sessionId and keeps
	* the plugin's original call signature; internally keyed by binding as in 0.3.0.
	*/
	directoryFor(sessionId) {
		const { live } = this;
		const sessions = this.ctx.sessions;
		const binding = sessions.binding(sessionId);
		if (binding === void 0) throw new Error(`dsh-personal-model-picker: session "${String(sessionId)}" resolved no binding`);
		const existing = live.directories.get(binding);
		if (existing !== void 0) return existing;
		const actx = sessions.scope(sessionId);
		if (actx === void 0) throw new Error(`dsh-personal-model-picker: session "${String(sessionId)}" resolved no scope`);
		// 0.3.0 routes per session: normal -> session.selectModel, subagent -> subagents.selectModelByUser.
		const selectModel = (selection) => {
			const args = { sessionId, ...selection };
			return sessions.subagentAddress(sessionId) === void 0
				? this.ctx.remote.session.selectModel(args)
				: this.ctx.remote.subagents.selectModelByUser({ childSessionId: sessionId, ...selection });
		};
		const address = () => sessions.subagentAddress(sessionId);
		const directory = new ModelDirectory(
			selectModel,
			sessionId,
			address,
			this.catalog,
			binding.session.projections.faceOf("modelSelection"),
			() => binding.session.getSnapshot().blank,
			(name, attributes) => this.ctx.get("productAnalytics")?.track(name, attributes)
		);
		live.directories.set(binding, directory);
		const conversation = this.ctx.get("conversation");
		if (conversation !== void 0) {
			const publish = () => {
				conversation.blocks.set(sessionId, directory.store.getSnapshot().routable === false ? { reason: this.blockReason() } : void 0);
			};
			publish();
			actx.effect(() => {
				const stop = directory.store.subscribe(publish);
				return () => {
					stop();
					conversation.blocks.set(sessionId, void 0);
				};
			}, "dsh-personal-model-picker: composer block");
		}
		actx.effect(() => () => {
			directory.dispose();
			live.directories.delete(binding);
		}, "dsh-personal-model-picker: session directory");
		return directory;
	}
};
//#endregion
