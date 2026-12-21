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
	"remote.session",
	"remote.llm",
	"remote.settings"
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
		const modelMetaStore = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({});
		let metaLoading = false;
		const loadModelMeta = () => {
			if (metaLoading) return;
			const remote = ctx.remote;
			if (remote === void 0) return;
			metaLoading = true;
			const settingsCall = typeof remote.settings?.describe === "function" ? remote.settings.describe() : Promise.resolve(null);
			const providersCall = typeof remote.llm?.listProviders === "function" ? remote.llm.listProviders() : Promise.resolve(null);
			const declaredCall = typeof remote.llm?.listConfigurableProviders === "function" ? remote.llm.listConfigurableProviders() : Promise.resolve(null);
			Promise.all([settingsCall, providersCall, declaredCall]).then(async ([settingsRes, providersRes, declaredRes]) => {
				const next = {};
				const namespaces = settingsRes?.ok === true && Array.isArray(settingsRes.value?.namespaces) ? settingsRes.value.namespaces : [];
				const piAi = namespaces.find((ns) => ns?.ns === "llm-pi-ai");
				const piProviders = piAi?.value?.providers ?? {};
				for (const [providerId, profile] of Object.entries(piProviders)) {
					if (profile === null || typeof profile !== "object" || !Array.isArray(profile.models)) continue;
					for (const model of profile.models) {
						if (model === null || typeof model !== "object" || typeof model.id !== "string") continue;
						next[providerId + "/" + model.id] = {
							contextWindow: typeof model.contextWindow === "number" ? model.contextWindow : void 0,
							vision: Array.isArray(model.input) ? model.input.includes("image") : void 0
						};
					}
				}
				const providers = providersRes?.ok === true && Array.isArray(providersRes.value) ? providersRes.value : [];
				const declared = declaredRes?.ok === true && Array.isArray(declaredRes.value) ? declaredRes.value : [];
				for (const entry of declared) {
					const providerId = entry?.provider;
					if (typeof providerId !== "string" || providerId === "" || piProviders[providerId] !== void 0) continue;
					if (!providers.some((p) => p?.id === providerId)) continue;
					const ns = entry.settingsNs;
					if (typeof ns !== "string" || ns === "" || typeof remote.llm?.discoverModels !== "function") continue;
					try {
						const res = await remote.llm.discoverModels(ns, { provider: providerId });
						if (res?.ok === true && Array.isArray(res.value)) {
							for (const model of res.value) {
								if (model === null || typeof model !== "object" || typeof model.id !== "string") continue;
								next[providerId + "/" + model.id] = {
									contextWindow: typeof model.contextWindow === "number" ? model.contextWindow : void 0,
									vision: Array.isArray(model.inputModalities) ? model.inputModalities.includes("image") : void 0
								};
							}
						}
					} catch {}
				}
				modelMetaStore.set(next);
			}).catch(() => {}).finally(() => { metaLoading = false; });
		};
		ctx.remote.$on?.("llm/adapters-updated", () => { metaLoading = false; loadModelMeta(); });
		ctx.remote.$on?.("settings/document-updated", () => { metaLoading = false; loadModelMeta(); });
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
					meta: modelMetaStore,
					loadMeta: loadModelMeta,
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
