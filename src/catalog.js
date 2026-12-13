//#region lib/types/client/catalog.js (ported to 0.3.0-rc.1 API)
/** One Host-generation model catalog shared by every Session selector. */
var ModelCatalogDirectory = class {
	ctx;
	store = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({
		value: null,
		status: "idle",
		error: null
	});
	/** adapter-declared reasoning metadata, keyed by provider/model. */
	reasoning = new Map();
	reasoningFor(selection) {
		return this.reasoning.get(JSON.stringify([selection.provider, selection.model]));
	}
	generation = 0;
	inflight;
	constructor(ctx) {
		this.ctx = ctx;
	}
	load() {
		const state = this.store.getSnapshot();
		if (state.status === "ready" && state.value !== null) return Promise.resolve(state.value);
		if (this.inflight !== void 0) return this.inflight;
		const generation = this.generation;
		this.store.update((draft) => {
			draft.status = "loading";
			draft.error = null;
		});
		// 0.3.0 exposes the catalog on `remote.models`, not `remote.session`.
		const operation = this.ctx.remote.models.catalog().then((response) => {
			if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
			if (generation === this.generation) {
				for (const group of response.value.groups) for (const model of group.models)
					this.reasoning.set(JSON.stringify([group.id, model.id]), model.reasoning);
				this.store.set({
					value: response.value,
					status: "ready",
					error: null
				});
			}
			return response.value;
		}).catch((error) => {
			if (generation === this.generation) this.store.update((draft) => {
				draft.status = "error";
				draft.error = error instanceof Error ? error.message : String(error);
			});
			throw error;
		}).finally(() => {
			if (generation === this.generation && this.inflight === operation) this.inflight = void 0;
		});
		this.inflight = operation;
		return operation;
	}
	invalidate(clear = false) {
		this.generation += 1;
		this.inflight = void 0;
		const value = clear ? null : this.store.getSnapshot().value;
		this.store.set({
			value,
			status: "idle",
			error: null
		});
	}
	refresh() {
		this.invalidate();
		this.load().catch(() => {});
	}
	resetGeneration() {
		this.reasoning.clear();
		this.invalidate(true);
		this.load().catch(() => {});
	}
};
//#endregion
