//#region lib/types/client/directory.js (ported to 0.3.0-rc.1 API)
/** 0.3.0 model-selectability rule: a session is selectable when unaddressed or continuable. */
function modelSelectable(address) {
	return address === void 0 || address.mode === "continuable";
}
/** Projection value is consumed as-is; kept as a named seam for future shaping. */
function modelSelectionProjection(value) {
	return value === void 0 ? void 0 : value;
}

/** One session's shared directory controller; disposed with the session scope. */
var ModelDirectory = class {
	selectModel;
	sessionId;
	address;
	catalog;
	projected;
	isBlank;
	track;
	store = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({
		current: null,
		routable: null,
		groups: [],
		failures: [],
		status: "idle",
		pending: null,
		error: null
	});
	generation = 0;
	disposed = false;
	unsubscribeCatalog;
	unsubscribeSelection;
	/**
	* @param selectModel - routes the selection RPC for this session.
	* @param sessionId - owning session.
	* @param address - subagent address used for selectability checks.
	* @param catalog - host-generation shared catalog.
	* @param projected - durable model selection projection.
	* @param isBlank - whether the session has no user content yet.
	* @param track - optional analytics sink.
	*/
	constructor(selectModel, sessionId, address, catalog, projected, isBlank, track) {
		this.selectModel = selectModel;
		this.sessionId = sessionId;
		this.address = address;
		this.catalog = catalog;
		this.projected = projected;
		this.isBlank = isBlank;
		this.track = track;
		this.unsubscribeCatalog = catalog.store.subscribe(() => {
			this.syncInputs();
		});
		this.unsubscribeSelection = projected.subscribe(() => {
			this.syncInputs();
		});
		this.syncInputs();
	}
	async load() {
		this.assertAvailable();
		await this.catalog.load();
		this.syncInputs();
		return this.store.getSnapshot();
	}
	async select(selection) {
		this.assertAvailable();
		const previous = this.store.getSnapshot().current;
		const previousEffort = previous?.reasoningEffort ?? (previous === null ? void 0 : this.catalog.reasoningFor(previous)?.defaultEffort);
		const nextEffort = selection.reasoningEffort ?? this.catalog.reasoningFor(selection)?.defaultEffort;
		const generation = ++this.generation;
		this.store.update((s) => {
			s.status = "selecting";
			s.pending = selection;
			s.error = null;
		});
		const result = await this.selectModel(selection);
		if (this.disposed || generation !== this.generation) return result.ok ? { ok: true, value: void 0 } : result;
		if (!result.ok) {
			this.store.update((s) => {
				s.status = "error";
				s.pending = null;
				s.error = `${result.error.code}: ${result.error.message}`;
			});
			return result;
		}
		if (previous !== null) {
			const from = `${previous.provider}/${previous.model}`;
			const to = `${selection.provider}/${selection.model}`;
			if (from !== to) this.track?.("model_switch", { ...this.isBlank() ? {} : { session_id: this.sessionId }, switch_from: from, switch_to: to });
			if (from === to && previousEffort !== nextEffort) this.track?.("thinking_level_switch", { ...this.isBlank() ? {} : { session_id: this.sessionId }, model_name: to, switch_from: previousEffort ?? "default", switch_to: nextEffort ?? "default" });
		}
		this.store.update((s) => {
			s.status = "ready";
			s.pending = null;
			s.error = null;
		});
		this.syncInputs();
		return { ok: true, value: void 0 };
	}
	resetConnected() {
		if (this.disposed) return;
		++this.generation;
		this.store.update((state) => {
			if (state.status === "selecting") state.status = "idle";
			state.pending = null;
			state.error = null;
		});
		this.syncInputs();
	}
	dispose() {
		this.disposed = true;
		this.unsubscribeSelection();
		this.unsubscribeCatalog();
	}
	assertAvailable() {
		if (!modelSelectable(this.address())) throw new Error("model selection is unavailable for addressed subagent sessions");
	}
	syncInputs() {
		if (this.disposed) return;
		const catalog = this.catalog.store.getSnapshot();
		const projected = modelSelectionProjection(this.projected.getSnapshot());
		const defaultSelection = this.address() === void 0 ? catalog.value?.default : void 0;
		const intended = projected?.next ?? defaultSelection;
		const reasoning = intended === void 0 ? void 0 : this.catalog.reasoningFor(intended);
		const effort = intended?.reasoningEffort ?? reasoning?.defaultEffort;
		const retainedEffort = effort === void 0 ? void 0 : reasoning?.efforts.find((level) => level.id === effort)?.name ?? effort;
		if (catalog.status !== "ready" || catalog.value === null || projected === void 0) {
			this.store.set({
				current: catalog.value === null ? null : this.store.getSnapshot().current,
				...retainedEffort === void 0 ? {} : { retainedEffort },
				routable: null,
				groups: catalog.value?.groups ?? [],
				failures: catalog.value?.failures ?? [],
				status: catalog.status === "error" ? "error" : "loading",
				pending: this.store.getSnapshot().pending,
				error: catalog.error
			});
			return;
		}
		const selection = projected.next ?? defaultSelection;
		const routable = selection !== void 0 && catalog.value.groups.some((group) => group.id === selection.provider && group.models.some((model) => model.id === selection.model));
		this.store.set({
			current: selection ?? null,
			routable,
			groups: catalog.value.groups,
			failures: catalog.value.failures,
			status: this.store.getSnapshot().status === "selecting" ? "selecting" : "ready",
			pending: this.store.getSnapshot().pending,
			error: null
		});
	}
};
//#endregion
