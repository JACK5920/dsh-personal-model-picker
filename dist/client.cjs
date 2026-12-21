window.__ModuleLoader__.load({id:"dsh-personal-model-picker",factory:(require)=>{const module={exports:{}};const exports=module.exports;
let _deepseek_ai_cordis = require("@deepseek-ai/cordis");
let _deepseek_ai_dsh_client_store = require("@deepseek-ai/dsh-client-store");
let react_jsx_runtime = require("react/jsx-runtime");
let react = require("react");
let react_dom = require("react-dom");
let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");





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



//#region lib/types/client/selection-helpers.js
/**
* Keep the model's adapter default when a model row is selected. For the
* currently selected route, an explicit session effort takes precedence.
*/
function reasoningEffortForModel(current, provider, model) {
	if (current?.provider === provider && current.model === model.id) {
		return current.reasoningEffort ?? model.reasoning?.defaultEffort;
	}
	return model.reasoning?.defaultEffort;
}

/** Place a menu near its trigger while clamping its actual dimensions to the viewport. */
function menuPlacement(rect, viewport, measured, margins = {}) {
	const side = margins.side ?? 12;
	const gap = margins.gap ?? 8;
	const requestedHeight = measured.height;
	const availableAbove = Math.max(0, rect.top - side - gap);
	const availableBelow = Math.max(0, viewport.height - rect.bottom - side - gap);
	const placeBelow = availableAbove < requestedHeight && availableBelow > availableAbove;
	const height = Math.min(requestedHeight, placeBelow ? availableBelow : availableAbove);
	const width = Math.min(measured.width, Math.max(0, viewport.width - side * 2));
	const left = Math.max(side, Math.min(rect.left, viewport.width - width - side));
	const top = placeBelow ? rect.bottom + gap : rect.top - gap - height;
	return { left, top: Math.max(side, Math.min(top, viewport.height - side - height)), width, height };
}
//#endregion

//#region ../../../node_modules/.pnpm/clsx@2.1.1/node_modules/clsx/dist/clsx.mjs
function r(e) {
	var t, f, n = "";
	if ("string" == typeof e || "number" == typeof e) n += e;
	else if ("object" == typeof e) if (Array.isArray(e)) {
		var o = e.length;
		for (t = 0; t < o; t++) e[t] && (f = r(e[t])) && (n && (n += " "), n += f);
	} else for (f in e) e[f] && (n && (n += " "), n += f);
	return n;
}
function clsx() {
	for (var e, t, f = 0, n = "", o = arguments.length; f < o; f++) (e = arguments[f]) && (t = r(e)) && (n && (n += " "), n += t);
	return n;
}
//#endregion

//#region \0dsh-css:/home/runner/work/deepseek-harness/deepseek-harness/packages/client/ui-model-selection/src/client/ModelSelect.module.css.mjs
let css = "._7KE1Ra_root{min-width:0;position:relative}._7KE1Ra_trigger{min-width:0;max-width:min(360px,45cqw);height:28px;color:var(--dsw-alias-label-secondary);cursor:pointer;background:0 0;border:none;border-radius:24px;outline:none;align-items:center;gap:4px;padding:0 4px 0 8px;font-size:13px;font-weight:500;line-height:20px;display:flex}._7KE1Ra_trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}._7KE1Ra_trigger:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}._7KE1Ra_trigger:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}._7KE1Ra_triggerLabel{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}._7KE1Ra_triggerEffort{text-overflow:ellipsis;white-space:nowrap;min-width:0;color:var(--dsw-alias-label-caption);flex-shrink:1000;overflow:hidden}._7KE1Ra_triggerIcon{flex:none;display:none}@container (width<=360px){._7KE1Ra_triggerIcon{display:block}._7KE1Ra_triggerLabel,._7KE1Ra_triggerEffort{display:none}}._7KE1Ra_chevron{color:var(--dsw-alias-label-caption);flex:none;transition:transform .12s}._7KE1Ra_chevronOpen{transform:rotate(180deg)}._7KE1Ra_menu{z-index:1100;background:var(--dsw-alias-bg-layer-1);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);width:max-content;min-width:min(240px,100vw - 32px);max-width:min(420px,100vw - 32px);max-height:min(360px,100vh - 96px);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);border:0;border-radius:20px;flex-direction:column;padding:4px;display:flex;position:fixed;overflow:hidden}._7KE1Ra_status,._7KE1Ra_empty{color:var(--dsw-alias-label-tertiary);padding:10px;font-size:13px;line-height:20px}._7KE1Ra_error,._7KE1Ra_warning{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);border-radius:8px;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:4px;padding:7px 8px;font-size:12px;line-height:18px;display:flex}._7KE1Ra_warning{background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-state-warn-label)}._7KE1Ra_retry{color:inherit;font:inherit;cursor:pointer;background:0 0;border:none;flex:none;padding:0;font-weight:600}._7KE1Ra_groups{min-height:0;overflow-y:auto}._7KE1Ra_group+._7KE1Ra_group{margin-top:4px}._7KE1Ra_groupTitle{z-index:1;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-tertiary);padding:5px 8px 3px;font-size:12px;font-weight:500;line-height:18px;position:sticky;top:0}._7KE1Ra_option{box-sizing:border-box;width:auto;min-width:100%;min-height:38px;color:inherit;text-align:left;cursor:pointer;background:0 0;border:none;border-radius:10px;outline:none;align-items:center;gap:8px;padding:6px 8px;display:flex}._7KE1Ra_option:hover:not(:disabled),._7KE1Ra_option:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}._7KE1Ra_selected{background:0 0}._7KE1Ra_option:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}._7KE1Ra_optionCopy{flex-direction:column;flex:1;min-width:0;display:flex}._7KE1Ra_modelName{color:inherit;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:500;line-height:20px;overflow:hidden}._7KE1Ra_check{color:var(--dsw-alias-label-primary);flex:0 0 18px;place-items:center;display:grid}._7KE1Ra_cell{box-sizing:border-box;width:auto;min-width:100%;height:40px;color:var(--dsw-alias-label-primary);cursor:pointer;text-align:left;background:0 0;border:none;border-radius:10px;align-items:center;gap:8px;padding:0 10px;font-size:14px;line-height:22px;display:flex}._7KE1Ra_cell:hover{background:var(--dsw-alias-interactive-bg-hover)}._7KE1Ra_cellLabel{white-space:nowrap;flex:none}._7KE1Ra_cellValue{text-overflow:ellipsis;white-space:nowrap;text-align:right;min-width:0;color:var(--dsw-alias-label-tertiary);flex:auto;overflow:hidden}._7KE1Ra_cellChevron{color:var(--dsw-alias-label-tertiary);flex:none}";
css += ".personal-model-gear{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:transform .45s cubic-bezier(.34,1.56,.64,1),background-color .18s,color .18s}.personal-model-gear:hover{transform:rotate(180deg);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);animation:personal-model-gear-spin 1.4s linear .45s infinite}.personal-model-gear:active{transform:rotate(360deg) scale(.9)}.personal-model-gear:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:1px}@keyframes personal-model-gear-spin{to{transform:rotate(360deg)}}";
css += ".personal-model-columns button{min-height:30px;padding:4px 6px;gap:3px!important;width:100%;min-width:0;border-radius:6px;font-size:12px;line-height:20px}.personal-model-columns button span{font-size:12px}.personal-model-columns button:hover,.personal-model-columns button:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}.personal-model-columns ._7KE1Ra_check{flex-basis:14px}.personal-model-columns ._7KE1Ra_selected{background:var(--dsw-alias-interactive-bg-hover)}";
const tagId = "dsh-personal-model-picker/ModelSelect.module.css";
if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
	const tag = document.createElement("style");
	tag.dataset.plugin = "dsh-personal-model-picker";
	tag.dataset.pluginCss = tagId;
	tag.textContent = css;
	document.head.appendChild(tag);
}
var ModelSelect_module_css_default = {
	"cell": "_7KE1Ra_cell",
	"cellChevron": "_7KE1Ra_cellChevron",
	"cellLabel": "_7KE1Ra_cellLabel",
	"cellValue": "_7KE1Ra_cellValue",
	"check": "_7KE1Ra_check",
	"chevron": "_7KE1Ra_chevron",
	"chevronOpen": "_7KE1Ra_chevronOpen",
	"empty": "_7KE1Ra_empty",
	"error": "_7KE1Ra_error",
	"group": "_7KE1Ra_group",
	"groupTitle": "_7KE1Ra_groupTitle",
	"groups": "_7KE1Ra_groups",
	"menu": "_7KE1Ra_menu",
	"modelName": "_7KE1Ra_modelName",
	"option": "_7KE1Ra_option",
	"optionCopy": "_7KE1Ra_optionCopy",
	"retry": "_7KE1Ra_retry",
	"root": "_7KE1Ra_root",
	"selected": "_7KE1Ra_selected",
	"status": "_7KE1Ra_status",
	"trigger": "_7KE1Ra_trigger",
	"triggerEffort": "_7KE1Ra_triggerEffort",
	"triggerIcon": "_7KE1Ra_triggerIcon",
	"triggerLabel": "_7KE1Ra_triggerLabel",
	"warning": "_7KE1Ra_warning"
};
//#endregion

//#region lib/types/client/ModelSelect.js
/**
* ModelSelect: the composer's named model seat (`conversation.input.model`).
* Two-level selection per figma 496:26454's MenuDropdown: the root menu is
* the Model / Effort row pair (label + current value + a right chevron),
* each drilling into its own list — the provider-grouped model list over
* the shared directory, and the effort levels. The trigger (313:14108's
* ToggleButton) shows both: model name + effort in the caption tone.
* Data and submission ride the SAME per-session ModelDirectory as the
* /model popup; exact-model reasoning metadata and the selected effort come
* from the Host rather than a client-owned vocabulary. A rejected selection
* announces through the shared transient Toast anchored to the composer
* card; the in-menu strip with Retry remains the catalog-load surface.
*/
/** Effort level ids → dictionary keys. Adapters report opaque ids ("low", "xhigh"); the Host
 * may instead hand back an already-localized display name, which passes through untouched. */
const EFFORT_LABEL_KEYS = {
	off: "effort.level.off",
	minimal: "effort.level.minimal",
	low: "effort.level.low",
	medium: "effort.level.medium",
	high: "effort.level.high",
	xhigh: "effort.level.xhigh",
	max: "effort.level.max"
};
/** Icon exports were renamed across DSH core versions (IconXxx14/16 → IconXxxRegular). Resolve
 * them defensively: a missing export must render as "no icon" instead of throwing, because a
 * throw inside the seat's render makes the slot ledger abdicate the whole model entry. */
const iconOrNull = (Icon) => Icon ?? (() => null);
const IconDataOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconDataOutlineRegular);
const IconChevronDownOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular);
const IconChevronRightOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconChevronRightOutlineRegular);
const IconCheckOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutlineRegular);
const IconWarningOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular);
const IconSettingsOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconSettingsOutlineRegular);
const Toast = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.Toast);
/** Unplaced portal card: hidden but laid out at a fixed origin so offsetWidth/offsetHeight are real (Menu primitive's measure pass). */
const MEASURE_STYLE = {
	visibility: "hidden",
	left: 0,
	top: 0
};

/**
* Fixed card height for the provider/model pane. place() anchors the card by its
* BOTTOM edge (top = trigger.top - 8 - measured height), so any height change
* while hovering also moves the card's top edge - and with it the provider rows
* under a stationary pointer, which flips the hover to another provider and
* starts a resize loop. A constant height (28px column header + 320px model
* column + the card's own padding) removes the loop: hovering a provider only
* swaps the right column's contents, which scroll.
*/
const MODEL_PANE_HEIGHT = 348;
/** 最近使用：本浏览器里最近点选过的模型（provider + model），仅用于在模型列顶部置顶。 */
const RECENT_KEY = "dsh-personal-model-picker.recent";
const RECENT_LIMIT = 8;
const readRecentModels = () => {
	try {
		const raw = window.localStorage.getItem(RECENT_KEY);
		const parsed = raw === null ? null : JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.flatMap((entry) => entry !== null && typeof entry === "object" && typeof entry.provider === "string" && typeof entry.model === "string" ? [{ provider: entry.provider, model: entry.model }] : []);
	} catch {
		return [];
	}
};
const rememberRecentModel = (selection) => {
	try {
		const next = [{ provider: selection.provider, model: selection.model }, ...readRecentModels().filter((entry) => entry.provider !== selection.provider || entry.model !== selection.model)];
		window.localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, RECENT_LIMIT)));
	} catch {}
};
/**
* Render the composer model seat.
* @param props - owner share (locked) + injected face (shared directory
* store/verbs) + the standard locale seat.
* @returns the trigger and, while open, the two-level menu.
*/
function ModelSelect({ locked, available, directory, load, select, openSettings, t }) {
	const effortDisplayName = (value) => {
		const key = EFFORT_LABEL_KEYS[String(value).toLowerCase()];
		return key === void 0 ? value : t(key);
	};
	const state = (0, react.useSyncExternalStore)((fn) => directory.subscribe(fn), () => directory.getSnapshot());
	const [open, setOpen] = (0, react.useState)(false);
	const [pane, setPane] = (0, react.useState)("root");
	const lastActionRef = (0, react.useRef)("load");
	const [toast, setToast] = (0, react.useState)(null);
	const [hoverModelId, setHoverModelId] = (0, react.useState)(null);
	const [query, setQuery] = (0, react.useState)("");
	const [recent, setRecent] = (0, react.useState)(() => readRecentModels());
	const toastSeq = (0, react.useRef)(0);
	const rootRef = (0, react.useRef)(null);
	const triggerRef = (0, react.useRef)(null);
	const menuRef = (0, react.useRef)(null);
	const [menuPos, setMenuPos] = (0, react.useState)(null);
	const effortTriggerRef = (0, react.useRef)(null);
	const itemRefs = (0, react.useRef)([]);
	const id = (0, react.useId)();
	const choices = (0, react.useMemo)(() => state.groups.flatMap((group) => group.models.map((model) => ({
		group,
		model,
		selection: {
			provider: group.id,
			model: model.id,
			...model.reasoning?.defaultEffort === void 0 ? {} : { reasoningEffort: model.reasoning.defaultEffort }
		}
	}))), [state.groups]);
	const currentChoice = choices[state.current === null ? -1 : choices.findIndex((c) => c.selection.provider === state.current?.provider && c.selection.model === state.current.model)];
	const reasoning = currentChoice?.model.reasoning;
	const effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort;
	const effortLabel = reasoning === void 0 ? void 0 : effectiveEffort === void 0 ? t("effort.providerDefault") : effortDisplayName(reasoning.efforts.find((level) => level.id === effectiveEffort)?.name ?? effectiveEffort);
	const effortChoices = (0, react.useMemo)(() => reasoning === void 0 ? [] : [...reasoning.defaultEffort === void 0 ? [{
		key: "provider-default",
		effort: void 0,
		label: t("effort.providerDefault")
	}] : [], ...reasoning.efforts.map((effort) => ({
		key: `effort:${effort.id}`,
		effort: effort.id,
		label: effortDisplayName(effort.name)
	}))], [reasoning, t]);
	const busy = state.status === "selecting";
	const reload = () => {
		lastActionRef.current = "load";
		load();
	};
	(0, react.useEffect)(() => {
		if (!open) return;
		const closeOutside = (event) => {
			if (!document.hasFocus()) return;
			if (rootRef.current?.contains(event.target) === true) return;
			if (menuRef.current?.contains(event.target) === true) return;
			setOpen(false);
		};
		document.addEventListener("mousedown", closeOutside);
		return () => {
			document.removeEventListener("mousedown", closeOutside);
		};
	}, [open]);
	(0, react.useLayoutEffect)(() => {
		if (!open) {
			setMenuPos(null);
			return;
		}
		const place = () => {
			/* v8 ignore next 2 -- the trigger ref is attached whenever the menu is open. */
			const rect = (pane === "effort" ? effortTriggerRef.current : triggerRef.current)?.getBoundingClientRect();
			if (rect === void 0) return;
			const MARGIN = 12;
			const GAP = 8;
			const modelPane = pane.startsWith("model");
			const anchor = rootRef.current?.getBoundingClientRect();
			// The provider column has to show names in full, so the card may grow past the trigger
			// area: at least 380px (a ~150px provider column once the 40% split applies), capped by
			// the viewport. Names longer than the column wrap instead of ellipsizing.
			const width = Math.min(Math.max(anchor?.width ?? 320, 420), window.innerWidth - MARGIN * 2, 560);
			// Measure after applying the constrained width; both columns share this card.
			if (menuRef.current && modelPane) {
				menuRef.current.style.width = `${width}px`;
				menuRef.current.style.minWidth = "0";
				menuRef.current.style.height = `${MODEL_PANE_HEIGHT}px`;
				menuRef.current.style.maxHeight = "none";
			}
			const lw = menuRef.current?.offsetWidth ?? width;
			const lh = menuRef.current?.offsetHeight ?? 196;
			const placement = menuPlacement(rect, { width: window.innerWidth, height: window.innerHeight }, { width: lw, height: lh }, { side: MARGIN, gap: GAP });
			setMenuPos({
				left: placement.left, top: placement.top, boxSizing: "border-box", overflow: "hidden",
				width: modelPane ? placement.width : undefined, minWidth: modelPane ? 0 : undefined,
				// Override the stylesheet's `max-width: min(420px, 100vw - 32px)` so the computed
				// width above is the real ceiling; otherwise the provider column silently shrinks.
				maxWidth: modelPane ? placement.width : undefined,
				height: modelPane ? placement.height : undefined,
				maxHeight: placement.height, borderRadius: 12
			});
		};
		place();
		window.addEventListener("scroll", place, true);
		window.addEventListener("resize", place);
		return () => {
			window.removeEventListener("scroll", place, true);
			window.removeEventListener("resize", place);
		};
	}, [
		open,
		pane,
		state
	]);
	if (!available) return null;
	const show = () => {
		setHoverModelId(null);
		setQuery("");
		setRecent(readRecentModels());
		setPane("model");
		setOpen(true);
		reload();
	};
	const close = (restoreFocus = false) => {
		setOpen(false);
		setPane("root");
		if (restoreFocus) queueMicrotask(() => {
			triggerRef.current?.focus();
		});
	};
	const moveFocus = (offset) => {
		// Disabled rows cannot take focus: skipping them keeps ArrowUp/Down responsive while
		// a selection is in flight (every model row is disabled during `busy`).
		const items = itemRefs.current.filter((item) => item !== null && !item.disabled);
		if (items.length === 0) return;
		const active = items.findIndex((item) => item === document.activeElement);
		items[(Math.max(active, 0) + offset + items.length) % items.length]?.focus();
	};
	const onRootKeyDown = (event) => {
		if (event.key === "Escape" && open) {
			event.preventDefault();
			if (query !== "") {
				setQuery("");
				return;
			}
			close(true);
			return;
		}
		if (!open) return;
		if (event.target instanceof HTMLInputElement) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			moveFocus(event.key === "ArrowDown" ? 1 : -1);
		}
	};
	/** Hover-intent delay: dragging the pointer diagonally from the provider column to the model
	 * column crosses other provider rows; switching instantly would swap the list under the
	 * cursor mid-travel. Clicking or focusing still switches immediately. */
	const hoverTimer = (0, react.useRef)(0);
	const schedulePane = (next) => {
		window.clearTimeout(hoverTimer.current);
		hoverTimer.current = window.setTimeout(() => setPane(next), 90);
	};
	(0, react.useEffect)(() => () => {
		window.clearTimeout(hoverTimer.current);
	}, []);
	const onBlur = (event) => {
		if (busy) return;
		if (!document.hasFocus()) return;
		if (event.relatedTarget instanceof Node && (rootRef.current?.contains(event.relatedTarget) === true || menuRef.current?.contains(event.relatedTarget) === true)) return;
		close();
	};
	const settleSelection = (accepted, keepOpen = false) => {
		if (accepted) {
			if (!keepOpen && rootRef.current !== null) close(true);
			return;
		}
		const message = directory.getSnapshot().error;
		if (message !== null) {
			toastSeq.current += 1;
			setToast({
				seq: toastSeq.current,
				text: t("error.action", { message })
			});
		}
	};
	const choose = (selection, keepOpen = false) => {
		if (state.current?.provider === selection.provider && state.current.model === selection.model) {
			if (!keepOpen) close(true);
			return;
		}
		lastActionRef.current = "select";
		select(selection).then((accepted) => {
			if (accepted === true) {
				rememberRecentModel(selection);
				setRecent(readRecentModels());
			}
			settleSelection(accepted, keepOpen);
		});
	};
	const chooseEffort = (effort) => {
		if (state.current === null) return;
		if (effectiveEffort === effort) {
			close(true);
			return;
		}
		const selection = {
			provider: state.current.provider,
			model: state.current.model,
			...effort === void 0 ? {} : { reasoningEffort: effort }
		};
		lastActionRef.current = "select";
		select(selection).then(settleSelection);
	};
	const waiting = state.current === null && state.status === "loading";
	const modelLabel = waiting ? t("trigger.loading") : currentChoice?.model.id ?? (state.current === null ? t("trigger.fallback") : `${state.current.provider}/${state.current.model}`);
	const triggerLabel = effortLabel === void 0 ? modelLabel : `${modelLabel} · ${effortLabel}`;
	const triggerAria = waiting ? t("trigger.loading") : state.current === null ? t("trigger.selectAria") : effortLabel === void 0 ? t("trigger.aria", { model: modelLabel }) : t("trigger.ariaEffort", {
		model: modelLabel,
		effort: effortLabel
	});
	itemRefs.current = [];
	let itemIndex = 0;
	// Left column lists the "最近使用" group above the providers; right column shows the models of
	// whichever left entry is active: pane "model:recent" → recent models, "model:<provider>" → that
	// provider's models, plain "model" → the current provider's models. Search overrides both.
	const modelQuery = query.trim().toLowerCase();
	const recentPane = modelQuery === "" && pane === "model:recent";
	const activeProviderId = recentPane ? "" : pane.startsWith("model:") && pane !== "model:recent" ? pane.slice("model:".length) : state.current?.provider ?? state.groups[0]?.id;
	const activeGroup = state.groups.find((group) => group.id === activeProviderId);
	const searchMatches = modelQuery === "" ? [] : state.groups.flatMap((group) => group.models.filter((model) => `${group.name ?? ""} ${model.name ?? ""} ${model.id ?? ""}`.toLowerCase().includes(modelQuery)).map((model) => ({ group, model })));
	const recentEntries = modelQuery === "" ? recent.flatMap((entry) => {
		const group = state.groups.find((g) => g.id === entry.provider);
		const model = group?.models.find((m) => m.id === entry.model);
		return group !== void 0 && model !== void 0 ? [{ group, model }] : [];
	}).slice(0, RECENT_LIMIT) : [];
	const modelEffortLabel = (model) => {
		const r = model.reasoning;
		if (r === void 0) return t("effort.placeholder");
		if (state.current?.provider === activeGroup?.id && state.current.model === model.id && effortLabel !== void 0) return effortLabel;
		const eff = r.defaultEffort;
		if (eff === void 0) return t("effort.providerDefault");
		return r.efforts.find((level) => level.id === eff)?.name ?? eff;
	};
	const footerModel = currentChoice?.model;
	const footerReasoning = footerModel?.reasoning;
	const footerIsCurrent = footerModel !== void 0 && state.current?.provider === activeGroup?.id && state.current.model === footerModel.id;
	const footerEfforts = footerReasoning === void 0 ? [] : [...footerReasoning.defaultEffort === void 0 ? [{
		key: "footer-default",
		effort: void 0,
		label: t("effort.providerDefault")
	}] : [], ...footerReasoning.efforts.map((effort) => ({
		key: `footer:${effort.id}`,
		effort: effort.id,
		label: effortDisplayName(effort.name)
	}))];
	const footerActiveEffort = effectiveEffort;
	const chooseFooterEffort = (effort) => {
		if (state.current === null) return;
		chooseEffort(effort);
	};
	const itemRef = () => {
		const at = itemIndex++;
		return (node) => {
			itemRefs.current[at] = node;
		};
	};
	const renderModelRow = (group, model, showProvider, keyPrefix = "", onHoverExtra = null) => {
		const selected = state.current?.provider === group.id && state.current.model === model.id;
		return (0, react_jsx_runtime.jsxs)("button", {
			ref: itemRef(), type: "button", role: "menuitemradio", "aria-checked": selected, className: clsx(ModelSelect_module_css_default.option, selected && ModelSelect_module_css_default.selected), title: model.name ?? model.id, disabled: busy, onMouseEnter: () => { if (!busy) { setHoverModelId(model.id); onHoverExtra?.(); } }, onFocus: () => { setHoverModelId(model.id); onHoverExtra?.(); }, onMouseDown: (event) => { event.preventDefault(); },
			onClick: () => {
				const reasoningEffort = reasoningEffortForModel(state.current, group.id, model);
				choose({ provider: group.id, model: model.id, ...reasoningEffort === void 0 ? {} : { reasoningEffort } }, true);
			},
			children: [(0, react_jsx_runtime.jsxs)("span", { className: ModelSelect_module_css_default.optionCopy, style: { display: "flex", flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden" }, children: [(0, react_jsx_runtime.jsx)("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: "0 1 auto" }, children: model.id })] }), (0, react_jsx_runtime.jsx)("span", { className: ModelSelect_module_css_default.check, children: selected ? (0, react_jsx_runtime.jsx)(IconCheckOutlineRegular, {}) : null })]
		}, keyPrefix + group.id + "/" + model.id);
	};
	return (0, react_jsx_runtime.jsxs)("div", {
		ref: rootRef,
		className: ModelSelect_module_css_default.root,
		style: { display: "flex", alignItems: "center", gap: 4 },
		onKeyDown: onRootKeyDown,
		onBlur,
		children: [
			(0, react_jsx_runtime.jsxs)("button", {
				ref: triggerRef,
				type: "button",
				className: ModelSelect_module_css_default.trigger,
				"aria-label": triggerAria,
				"aria-haspopup": "menu",
				"aria-expanded": open,
				"aria-controls": open ? `${id}-menu` : void 0,
				title: triggerLabel,
				disabled: locked,
				onClick: () => {
					if (open && pane !== "effort") close();
					else show();
				},
				children: [
					(0, react_jsx_runtime.jsx)(IconDataOutlineRegular, {
						className: ModelSelect_module_css_default.triggerIcon,
						size: 16
					}),
					(0, react_jsx_runtime.jsx)("span", {
						className: ModelSelect_module_css_default.triggerLabel,
						children: triggerLabel
					}),
					(0, react_jsx_runtime.jsx)(IconChevronDownOutlineRegular, { className: clsx(ModelSelect_module_css_default.chevron, open && ModelSelect_module_css_default.chevronOpen) })
				]
			}),
			open && (0, react_dom.createPortal)((0, react_jsx_runtime.jsxs)("div", {
				ref: menuRef,
				id: `${id}-menu`,
				className: ModelSelect_module_css_default.menu,
				style: menuPos ?? MEASURE_STYLE,
				role: "menu",
				"aria-label": t("menu.aria"),
				"aria-busy": state.status === "loading" || busy,
				children: [
					pane === "root" && (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsxs)("button", {
						ref: itemRef(),
						type: "button",
						role: "menuitem",
						className: ModelSelect_module_css_default.cell,
						onClick: () => {
							setPane("model");
						},
						children: [
							(0, react_jsx_runtime.jsx)("span", {
								className: ModelSelect_module_css_default.cellLabel,
								children: t("menu.model")
							}),
							(0, react_jsx_runtime.jsx)("span", {
								className: ModelSelect_module_css_default.cellValue,
								children: modelLabel
							}),
							(0, react_jsx_runtime.jsx)(IconChevronRightOutlineRegular, { className: ModelSelect_module_css_default.cellChevron })
						]
					}), (0, react_jsx_runtime.jsxs)("button", {
						ref: itemRef(),
						type: "button",
						role: "menuitem",
						className: ModelSelect_module_css_default.cell,
						onClick: () => {
							setPane("effort");
						},
						children: [
							(0, react_jsx_runtime.jsx)("span", {
								className: ModelSelect_module_css_default.cellLabel,
								children: t("menu.effort")
							}),
							(0, react_jsx_runtime.jsx)("span", {
								className: ModelSelect_module_css_default.cellValue,
								children: effortLabel
							}),
							(0, react_jsx_runtime.jsx)(IconChevronRightOutlineRegular, { className: ModelSelect_module_css_default.cellChevron })
						]
					})] }),
					pane.startsWith("model") && (0, react_jsx_runtime.jsxs)("div", { style: { flex: "none", display: "flex", alignItems: "center", gap: 2, padding: "2px 6px 4px", borderBottom: "1px solid var(--dsw-alias-border-l1)", marginBottom: 2 }, children: [(0, react_jsx_runtime.jsx)("input", { type: "text", value: query, placeholder: "\u641C\u7D22\u6A21\u578B\u540D\u79F0\u3001ID \u6216\u4F9B\u5E94\u5546\u2026", "aria-label": "\u641C\u7D22\u6A21\u578B", onChange: (event) => setQuery(event.target.value), style: { flex: "1 1 auto", minWidth: 0, boxSizing: "border-box", height: 22, background: "transparent", border: "none", borderRadius: 0, color: "var(--dsw-alias-label-primary)", fontSize: 12, padding: "0 6px", outline: "none" } }), (0, react_jsx_runtime.jsx)("button", { type: "button", className: "personal-model-gear", title: t("menu.settings"), "aria-label": t("menu.settings"), onClick: (event) => { event.preventDefault(); event.stopPropagation(); close(); openSettings?.(); }, children: (0, react_jsx_runtime.jsx)(IconSettingsOutlineRegular, { size: 14 }) })] }),
					pane.startsWith("model") && (0, react_jsx_runtime.jsxs)("div", {
						className: "personal-model-columns",
						style: { display: "grid", gridTemplateColumns: "minmax(0, 40%) minmax(0, 1fr)", gridTemplateRows: "32px minmax(0, 1fr) auto", width: "100%", flex: "1 1 auto", minHeight: 0, overflow: "hidden" },
						children: [
							(0, react_jsx_runtime.jsxs)("div", {
								style: { gridColumn: 1, gridRow: "1 / 3", display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, overflow: "hidden", padding: "0 3px 2px 0" },
								children: [
									(0, react_jsx_runtime.jsx)("div", { style: { flex: "none", padding: "4px 6px 2px", fontSize: 12, color: "var(--dsw-alias-label-secondary)", fontWeight: 600 }, children: t("menu.provider") }),
									(0, react_jsx_runtime.jsxs)("div", {
										style: { flex: "1 1 auto", minHeight: 0, overflowY: "auto", overflowX: "hidden" },
										children: [
									state.groups.map((group) => {
										const providerSelected = state.current?.provider === group.id;
										const providerActive = group.id === activeProviderId;
										return (0, react_jsx_runtime.jsxs)("button", {
											ref: itemRef(), title: group.name, type: "button", role: "menuitemradio", "aria-checked": providerSelected,
											className: clsx(ModelSelect_module_css_default.option, providerActive && ModelSelect_module_css_default.selected),
											style: { width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 8 },
											onMouseEnter: () => { setHoverModelId(null); schedulePane(`model:${group.id}`); }, onFocus: () => { setHoverModelId(null); setPane(`model:${group.id}`); }, onClick: () => { setHoverModelId(null); setPane(`model:${group.id}`); },
											children: [(0, react_jsx_runtime.jsx)("span", { className: ModelSelect_module_css_default.optionCopy, style: { minWidth: 0 }, children: (0, react_jsx_runtime.jsx)("span", { className: ModelSelect_module_css_default.modelName, style: { whiteSpace: "normal", overflowWrap: "anywhere", textOverflow: "clip", lineHeight: "18px" }, children: group.name }) }), providerSelected && (0, react_jsx_runtime.jsx)("span", { className: ModelSelect_module_css_default.check, children: (0, react_jsx_runtime.jsx)(IconCheckOutlineRegular, {}) })]
										}, group.id);
									}),
									state.failures.map((failure) => (0, react_jsx_runtime.jsx)("div", { className: ModelSelect_module_css_default.warning, children: t("warning.groupLoad", { name: failure.name, message: failure.message }) }, failure.id)),
										(0, react_jsx_runtime.jsx)("div", { style: { flex: "none", height: 1, background: "var(--dsw-alias-border-l1)", margin: "4px 6px 2px" } }),
										(0, react_jsx_runtime.jsxs)("button", {
											ref: itemRef(), type: "button", role: "menuitemradio", "aria-checked": recentPane,
											className: clsx(ModelSelect_module_css_default.option, recentPane && ModelSelect_module_css_default.selected),
											style: { width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 8 },
											onMouseEnter: () => { setHoverModelId(null); schedulePane("model:recent"); }, onFocus: () => { setHoverModelId(null); setPane("model:recent"); }, onClick: () => { setHoverModelId(null); setPane("model:recent"); },
											children: [(0, react_jsx_runtime.jsx)("span", { className: ModelSelect_module_css_default.optionCopy, style: { minWidth: 0 }, children: (0, react_jsx_runtime.jsx)("span", { className: ModelSelect_module_css_default.modelName, style: { whiteSpace: "normal", overflowWrap: "anywhere", textOverflow: "clip", lineHeight: "18px" }, children: t("menu.recent") }) }), recentEntries.length > 0 ? (0, react_jsx_runtime.jsx)("span", { className: ModelSelect_module_css_default.check, style: { color: "var(--dsw-alias-label-tertiary)" }, children: (0, react_jsx_runtime.jsx)("span", { style: { fontSize: 11, lineHeight: "16px" }, children: String(recentEntries.length) }) }) : null]
										}, "recent-group")
										]
									})
								]
							}),
							activeGroup !== void 0 && (0, react_jsx_runtime.jsxs)("div", {
								key: activeGroup.id,
								style: { gridColumn: 2, gridRow: "1 / 3", minWidth: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden", padding: "0 0 2px 4px", borderLeft: "1px solid var(--dsw-alias-border-l1)" },
								children: [(0, react_jsx_runtime.jsx)("div", { style: { position: "sticky", top: 0, background: "var(--dsw-alias-bg-layer-1)", padding: "4px 6px", height: 32, boxSizing: "border-box", color: "var(--dsw-alias-label-secondary)", fontSize: 12, fontWeight: 600 }, children: t("menu.model") }), modelQuery !== "" ? (searchMatches.length === 0 ? (0, react_jsx_runtime.jsx)("div", { style: { padding: "10px 6px", color: "var(--dsw-alias-label-tertiary)", fontSize: 12 }, children: "\u65E0\u5339\u914D\u6A21\u578B" }) : searchMatches.map((entry) => renderModelRow(entry.group, entry.model, true))) : activeGroup.models.map((model) => renderModelRow(activeGroup, model, false))]
							}),
							recentPane && (0, react_jsx_runtime.jsxs)("div", {
								key: "recent",
								style: { gridColumn: 2, gridRow: "1 / 3", minWidth: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden", padding: "0 0 2px 4px", borderLeft: "1px solid var(--dsw-alias-border-l1)" },
								children: [(0, react_jsx_runtime.jsx)("div", { style: { position: "sticky", top: 0, background: "var(--dsw-alias-bg-layer-1)", padding: "4px 6px", height: 32, boxSizing: "border-box", color: "var(--dsw-alias-label-secondary)", fontSize: 12, fontWeight: 600 }, children: t("menu.recent") }), recentEntries.length === 0 ? (0, react_jsx_runtime.jsx)("div", { style: { padding: "10px 6px", color: "var(--dsw-alias-label-tertiary)", fontSize: 12 }, children: "\u6682\u65E0\u6700\u8FD1\u4F7F\u7528" }) : recentEntries.map((entry) => renderModelRow(entry.group, entry.model, true, "recent/"))]
							}),
							footerModel !== void 0 && (0, react_jsx_runtime.jsxs)("div", { style: { gridColumn: "1 / 3", gridRow: 3, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", padding: "6px 6px 4px", borderTop: "1px solid var(--dsw-alias-border-l1)", minWidth: 0 }, children: [(0, react_jsx_runtime.jsx)("span", { style: { flex: "none", color: "var(--dsw-alias-label-secondary)", fontSize: 12, marginRight: 2 }, children: t("menu.effort") }), footerEfforts.length === 0 ? (0, react_jsx_runtime.jsx)("span", { style: { color: "var(--dsw-alias-label-tertiary)", fontSize: 12 }, children: t("effort.providerDefault") }) : footerEfforts.map((level) => (0, react_jsx_runtime.jsx)("button", { type: "button", disabled: busy, role: "menuitemradio", "aria-checked": footerActiveEffort === level.effort, onClick: () => { chooseFooterEffort(level.effort); }, style: { flex: "none", width: "auto", minHeight: 0, border: footerActiveEffort === level.effort ? "1px solid var(--dsw-alias-border-l3)" : "1px solid var(--dsw-alias-border-l1)", background: footerActiveEffort === level.effort ? "var(--dsw-alias-interactive-bg-hover)" : "transparent", color: footerActiveEffort === level.effort ? "var(--dsw-alias-label-primary)" : "var(--dsw-alias-label-secondary)", borderRadius: 999, padding: "2px 10px", fontSize: 12, lineHeight: "18px", cursor: busy ? "default" : "pointer", fontWeight: footerActiveEffort === level.effort ? 600 : 500 }, children: level.label }, level.key))] })
						]
					}),
					pane === "effort" && (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [state.error !== null && lastActionRef.current === "load" && (0, react_jsx_runtime.jsxs)("div", {
						className: ModelSelect_module_css_default.error,
						children: [(0, react_jsx_runtime.jsx)("span", { children: t("error.action", { message: state.error }) }), (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: ModelSelect_module_css_default.retry,
							onClick: reload,
							children: t("action.reload")
						})]
					}), effortChoices.length === 0 ? (0, react_jsx_runtime.jsx)("div", {
						className: ModelSelect_module_css_default.empty,
						children: t("empty.efforts")
					}) : effortChoices.map((level) => (0, react_jsx_runtime.jsxs)("button", {
						ref: itemRef(),
						type: "button",
						role: "menuitemradio",
						"aria-checked": effectiveEffort === level.effort,
						className: clsx(ModelSelect_module_css_default.option, effectiveEffort === level.effort && ModelSelect_module_css_default.selected),
						disabled: busy,
						onClick: () => {
							chooseEffort(level.effort);
						},
						children: [(0, react_jsx_runtime.jsx)("span", {
							className: ModelSelect_module_css_default.optionCopy,
							children: (0, react_jsx_runtime.jsx)("span", {
								className: ModelSelect_module_css_default.modelName,
								children: level.label
							})
						}), (0, react_jsx_runtime.jsx)("span", {
							className: ModelSelect_module_css_default.check,
							children: effectiveEffort === level.effort ? (0, react_jsx_runtime.jsx)(IconCheckOutlineRegular, {}) : null
						})]
					}, level.key))] })
				]
			}), document.body),
			toast !== null && (0, react_jsx_runtime.jsx)(Toast, {
				text: toast.text,
				icon: (0, react_jsx_runtime.jsx)(IconWarningOutlineRegular, {}),
				anchor: rootRef.current?.closest("[data-composer-card]") ?? null,
				onDone: () => {
					setToast(null);
				}
			}, toast.seq)
		]
	});
}
//#endregion

//#region lib/types/client/locales.js
/**
* `model` namespace dictionaries.
*
* `trigger.selectAria` intentionally matches `trigger.fallback` but remains a
* separate key: the visible fallback label and the accessible name of
* an unset trigger are free to diverge per locale, and folding it into
* `trigger.aria` would announce the degenerate "Select model, current Select
* model".
*/
/** Simplified Chinese dictionary (the key-set source of truth). */
const zh = {
	"command.description": "选择本会话使用的模型",
	"option.loadError": "目录加载失败：{message}",
	"option.deepseekV4Flash.description": "快速、高效且经济；适合目标明确、常规或并行任务。",
	"option.deepseekV4Pro.description": "更强的自主编码、知识与复杂推理能力；适合复杂或质量优先的任务，但成本更高。",
	"trigger.fallback": "选择模型",
	"trigger.loading": "正在加载模型…",
	"trigger.selectAria": "选择模型",
	"trigger.aria": "选择模型，当前 {model}",
	"trigger.ariaEffort": "选择模型，当前 {model}，推理等级 {effort}",
	"menu.aria": "模型与推理等级",
	"menu.provider": "供应商",
	"menu.model": "模型",
	"menu.recent": "最近使用",
	"menu.settings": "打开模型设置",
	"effort.placeholder": "标准",
	"effort.prefix": "推理等级：",
	"menu.effort": "推理等级",
	"effort.providerDefault": "供应商默认",
	"effort.level.off": "关闭",
	"effort.level.minimal": "最低",
	"effort.level.low": "低",
	"effort.level.medium": "中",
	"effort.level.high": "高",
	"effort.level.xhigh": "超高",
	"effort.level.max": "最高",
	"status.loading": "正在刷新模型列表…",
	"error.action": "模型操作失败：{message}",
	"action.reload": "重新加载",
	"warning.groupLoad": "{name} 加载失败：{message}",
	"empty.models": "没有可用的模型。",
	"blocked.composer": "当前模型不可用，请先选择模型",
	"empty.efforts": "当前使用供应商默认设置。此模型未声明可调推理等级，不会额外发送等级参数。"
};
/** English dictionary, checked complete against the zh key set. */
const en = {
	"command.description": "Select the model for this conversation",
	"option.loadError": "Catalog failed to load: {message}",
	"option.deepseekV4Flash.description": "Fast, efficient, and economical; suited to focused, routine, or parallel tasks.",
	"option.deepseekV4Pro.description": "Stronger agentic coding, knowledge, and difficult reasoning; suited to complex or quality-critical tasks at higher cost.",
	"trigger.fallback": "Select model",
	"trigger.loading": "Loading models…",
	"trigger.selectAria": "Select model",
	"trigger.aria": "Select model, current {model}",
	"trigger.ariaEffort": "Select model, current {model}, reasoning effort {effort}",
	"menu.aria": "Model and reasoning effort",
	"menu.provider": "Provider",
	"menu.model": "Model",
	"menu.recent": "Recently used",
	"menu.settings": "Open model settings",
	"effort.placeholder": "Standard",
	"effort.prefix": "Effort: ",
	"menu.effort": "Effort",
	"effort.providerDefault": "Default",
	"effort.level.off": "Off",
	"effort.level.minimal": "Minimal",
	"effort.level.low": "Low",
	"effort.level.medium": "Medium",
	"effort.level.high": "High",
	"effort.level.xhigh": "Extra high",
	"effort.level.max": "Max",
	"status.loading": "Refreshing model list…",
	"error.action": "Model operation failed: {message}",
	"action.reload": "Reload",
	"warning.groupLoad": "{name} failed to load: {message}",
	"empty.models": "No models available.",
	"blocked.composer": "This model is unavailable — select one to continue",
	"empty.efforts": "This model provides no reasoning effort levels."
};
//#endregion

//#region lib/types/client/index.js
/** One selectable row's id: an opaque row key (resolved by lookup, never parsed). */
function rowId(providerId, modelId) {
	return `${providerId}/${modelId}`;
}
const BUILTIN_DESCRIPTION_KEYS = {
	"deepseek-official/deepseek-v4-flash": "option.deepseekV4Flash.description",
	"deepseek-official/deepseek-v4-pro": "option.deepseekV4Pro.description"
};
function descriptionOf(providerId, model, t) {
	const key = BUILTIN_DESCRIPTION_KEYS[rowId(providerId, model.id)];
	return key !== void 0 && model.description === en[key] ? t(key) : model.description;
}
/** Flatten the directory into popup rows; failure rows are listed for visibility but never selectable. */
function optionsOf(directory, t) {
	const rows = [];
	for (const group of directory.groups) for (const model of group.models) {
		const description = descriptionOf(group.id, model, t);
		rows.push({
			id: rowId(group.id, model.id),
			label: model.name,
			detail: description !== void 0 ? `${group.name} · ${description}` : group.name,
			...directory.current !== null && directory.current.provider === group.id && directory.current.model === model.id ? { active: true } : {}
		});
	}
	for (const failure of directory.failures) rows.push({
		id: `failure/${failure.id}`,
		label: failure.name,
		detail: t("option.loadError", { message: failure.message })
	});
	return rows;
}
/**
* Resolve a picked row back to its model selection by matching against the loaded
* groups (the same data the rows were built from — ids stay opaque).
* @param state - the session's directory snapshot.
* @param id - the picked row id.
* @returns the row's model selection, or undefined for failure rows / stale ids.
*/
function selectionOf(state, id) {
	for (const group of state.groups) for (const model of group.models) {
		if (rowId(group.id, model.id) !== id) continue;
		const reasoningEffort = reasoningEffortForModel(state.current, group.id, model);
		return {
			provider: group.id,
			model: model.id,
			...reasoningEffort === void 0 ? {} : { reasoningEffort }
		};
	}
}
/** Dictionary namespace owned by this plugin. */
const NS = "model";
/** Required services: the contribution registry, the seat's slot registry, locale, and the service's own faces. */
const inject = [
	"commandUi",
	"locale",
	"sessions",
	"slots",
	"remote",
	"remote.session"
];
/**
* Client plugin body: mount ModelDirectoryResolver, register the `model` dictionaries,
* then register the /model popup contribution and the composer model seat
* over the service.
* @param ctx - client root context.
*/
function apply(ctx) {
	ctx.effect(() => ctx.locale.register(NS, {
		zh,
		en
	}), "dsh-personal-model-picker: dictionaries");
	const t = ctx.locale.bind(NS);
	ctx.plugin(ModelDirectoryResolver, { blockReason: () => t("blocked.composer") });
	ctx.inject(["commandUi", "modelDirectories"], (scope) => {
		const command = scope.get("commandUi");
		const models = scope.modelDirectories;
		const sessions = scope.sessions;
		scope.effect(() => command.register({
			name: "model",
			description: () => t("command.description"),
			available: (session) => sessions.subagentAddress(session.sessionId) === void 0,
			ui: {
				kind: "popupSelect",
				options: async (session) => {
					if (sessions.subagentAddress(session.sessionId) !== void 0) throw new Error("model selection is unavailable for addressed subagent sessions");
					return optionsOf(await models.directoryFor(session.sessionId).load(), t);
				},
				onSelect: async (option, session) => {
					if (sessions.subagentAddress(session.sessionId) !== void 0) throw new Error("model selection is unavailable for addressed subagent sessions");
					const directory = models.directoryFor(session.sessionId);
					const selection = selectionOf(directory.store.getSnapshot(), option.id);
					if (selection === void 0) throw new Error("this provider's catalog failed to load — pick a model from a loaded group");
					const result = await directory.select(selection);
					if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
				}
			}
		}), "dsh-personal-model-picker: /model contribution");
	});
	ctx.inject(["slots", "modelDirectories"], (scope) => {
		const models = scope.modelDirectories;
		const sessions = scope.sessions;
		const openModelSettings = () => {
			try {
				const entry = scope.slots.entries("sidebar.settings").find((item) => item?.store !== void 0);
				const instance = entry?.store?.create?.();
				if (instance?.actions?.openSection) {
					instance.actions.openSection("models");
					return true;
				}
				if (instance?.actions?.open) {
					instance.actions.open();
					return true;
				}
			} catch {}
			return false;
		};
		scope.slots.inject("conversation.input.model", () => scope.slots.register({
			name: "conversation.input.model",
			locale: NS,
			inject: (sessionId) => {
				const directory = models.directoryFor(sessionId);
				const available = sessions.subagentAddress(sessionId) === void 0;
				return {
					available,
					directory: directory.store,
					openSettings: openModelSettings,
					load: () => {
						if (available) directory.load().catch(() => {});
					},
					select: (selection) => available ? directory.select(selection).then((result) => result.ok === true, () => false) : Promise.resolve(false)
				};
			}
		}, ModelSelect));
	});
}
//#endregion
exports.ModelDirectory = ModelDirectory;
exports.ModelDirectoryResolver = ModelDirectoryResolver;
exports.apply = apply;
exports.inject = inject;
return module.exports;}});
