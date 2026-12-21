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
const IconSearchOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconSearchOutlineRegular);
const IconSparkleRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconSparkleRegular);
const IconEyeOutlineRegular = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.IconEyeOutlineRegular);
const Toast = iconOrNull(_deepseek_ai_dsh_client_ui_primitives.Toast);
const EMPTY_MODEL_META = { getSnapshot: () => ({}), subscribe: () => () => {} };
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
const MODEL_PANE_HEIGHT = 368;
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
const formatContextWindow = (value) => {
	if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "";
	if (value < 1000) return String(value);
	const trim = (text) => text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
	const k = value / 1000;
	return Number(k.toFixed(1)) < 1000 ? trim(k.toFixed(1)) + "K" : trim((value / 1e6).toFixed(2)) + "M";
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
function ModelSelect({ locked, available, directory, load, select, openSettings, meta, loadMeta, t }) {
	const effortDisplayName = (value) => {
		const key = EFFORT_LABEL_KEYS[String(value).toLowerCase()];
		return key === void 0 ? value : t(key);
	};
	const state = (0, react.useSyncExternalStore)((fn) => directory.subscribe(fn), () => directory.getSnapshot());
	const metaStore = meta ?? EMPTY_MODEL_META;
	const modelMeta = (0, react.useSyncExternalStore)((fn) => metaStore.subscribe(fn), () => metaStore.getSnapshot());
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
			const width = Math.min(Math.max(anchor?.width ?? 320, 440), window.innerWidth - MARGIN * 2, 560);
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
				maxHeight: placement.height, borderRadius: 16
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
		loadMeta?.();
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
		const info = modelMeta?.[group.id + "/" + model.id] ?? modelMeta?.[model.id];
		const contextText = formatContextWindow(info?.contextWindow);
		return (0, react_jsx_runtime.jsxs)("button", {
			ref: itemRef(), type: "button", role: "menuitemradio", "aria-checked": selected, className: clsx("personal-model-row", selected && "selected"), title: model.name ?? model.id, disabled: busy, onMouseEnter: () => { if (!busy) { setHoverModelId(model.id); onHoverExtra?.(); } }, onFocus: () => { setHoverModelId(model.id); onHoverExtra?.(); }, onMouseDown: (event) => { event.preventDefault(); },
			onClick: () => {
				const reasoningEffort = reasoningEffortForModel(state.current, group.id, model);
				choose({ provider: group.id, model: model.id, ...reasoningEffort === void 0 ? {} : { reasoningEffort } }, true);
			},
			children: [
				(0, react_jsx_runtime.jsx)("span", { className: "personal-model-row-name", children: model.id }),
				(0, react_jsx_runtime.jsxs)("span", { className: "personal-model-row-meta", children: [
					model.reasoning !== void 0 ? (0, react_jsx_runtime.jsx)("span", { className: "personal-model-row-badge", title: t("menu.reasoningBadge"), "aria-label": t("menu.reasoningBadge"), role: "img", children: (0, react_jsx_runtime.jsx)(IconSparkleRegular, { size: 12 }) }) : null,
					info?.vision === true ? (0, react_jsx_runtime.jsx)("span", { className: "personal-model-row-badge", title: t("menu.vision"), "aria-label": t("menu.vision"), role: "img", children: (0, react_jsx_runtime.jsx)(IconEyeOutlineRegular, { size: 12 }) }) : null,
					contextText === "" ? null : (0, react_jsx_runtime.jsx)("span", { className: "personal-model-row-ctx", title: t("menu.context"), children: contextText }),
					selected ? (0, react_jsx_runtime.jsx)("span", { className: "personal-model-row-check", children: (0, react_jsx_runtime.jsx)(IconCheckOutlineRegular, {}) }) : null
				] })
			]
		}, keyPrefix + group.id + "/" + model.id);
	};;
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
				className: clsx(ModelSelect_module_css_default.menu, "personal-model-menu"),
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
					pane.startsWith("model") && (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						(0, react_jsx_runtime.jsxs)("div", { className: "personal-model-searchbar", children: [
							(0, react_jsx_runtime.jsx)(IconSearchOutlineRegular, { size: 14 }),
							(0, react_jsx_runtime.jsx)("input", { className: "personal-model-search-input", type: "text", value: query, placeholder: t("menu.search"), "aria-label": t("menu.search"), onChange: (event) => setQuery(event.target.value) }),
							(0, react_jsx_runtime.jsx)("button", { type: "button", className: "personal-model-gear", title: t("menu.settings"), "aria-label": t("menu.settings"), onClick: (event) => { event.preventDefault(); event.stopPropagation(); close(); openSettings?.(); }, children: (0, react_jsx_runtime.jsx)(IconSettingsOutlineRegular, { size: 14 }) })
						] }),
						(0, react_jsx_runtime.jsxs)("div", { className: "personal-model-body", children: [
							(0, react_jsx_runtime.jsxs)("div", { className: "personal-model-rail", role: "group", "aria-label": t("menu.provider"), children: [
								(0, react_jsx_runtime.jsxs)("button", {
									ref: itemRef(), type: "button", role: "menuitemradio", "aria-checked": recentPane,
									className: clsx("personal-model-rail-item", recentPane && "active"),
									onMouseEnter: () => { setHoverModelId(null); schedulePane("model:recent"); }, onFocus: () => { setHoverModelId(null); setPane("model:recent"); }, onClick: () => { setHoverModelId(null); setPane("model:recent"); },
									title: t("menu.recent"),
									children: [(0, react_jsx_runtime.jsx)("span", { className: "personal-model-rail-label", children: t("menu.recent") }), (0, react_jsx_runtime.jsx)("span", { className: "personal-model-rail-count", children: String(recentEntries.length) })]
								}, "recent-group"),
								state.groups.map((group) => {
									const providerActive = group.id === activeProviderId;
									return (0, react_jsx_runtime.jsxs)("button", {
										ref: itemRef(), type: "button", role: "menuitemradio", "aria-checked": state.current?.provider === group.id,
										className: clsx("personal-model-rail-item", providerActive && "active"),
										onMouseEnter: () => { setHoverModelId(null); schedulePane(`model:${group.id}`); }, onFocus: () => { setHoverModelId(null); setPane(`model:${group.id}`); }, onClick: () => { setHoverModelId(null); setPane(`model:${group.id}`); },
										title: group.name,
										children: [(0, react_jsx_runtime.jsx)("span", { className: "personal-model-rail-label", children: group.name }), (0, react_jsx_runtime.jsx)("span", { className: "personal-model-rail-count", children: String(group.models.length) })]
									}, group.id);
								}),
								state.failures.map((failure) => (0, react_jsx_runtime.jsx)("div", { className: ModelSelect_module_css_default.warning, children: t("warning.groupLoad", { name: failure.name, message: failure.message }) }, failure.id))
							] }),
							(0, react_jsx_runtime.jsx)("div", { className: "personal-model-list", children: modelQuery !== "" ? (searchMatches.length === 0 ? (0, react_jsx_runtime.jsx)("div", { className: "personal-model-empty", children: t("menu.noMatch") }) : searchMatches.map((entry) => renderModelRow(entry.group, entry.model, true))) : recentPane ? (recentEntries.length === 0 ? (0, react_jsx_runtime.jsx)("div", { className: "personal-model-empty", children: t("menu.noRecent") }) : recentEntries.map((entry) => renderModelRow(entry.group, entry.model, true, "recent/"))) : activeGroup !== void 0 ? activeGroup.models.map((model) => renderModelRow(activeGroup, model, false)) : (0, react_jsx_runtime.jsx)("div", { className: "personal-model-empty", children: t("menu.noMatch") }) })
						] }),
						footerModel !== void 0 && (0, react_jsx_runtime.jsxs)("div", { className: "personal-model-reasoning", children: [
							(0, react_jsx_runtime.jsx)("span", { className: "personal-model-reasoning-label", children: t("menu.reasoningShort") }),
							footerEfforts.length === 0 ? (0, react_jsx_runtime.jsx)("span", { className: "personal-model-reasoning-empty", children: t("effort.providerDefault") }) : (0, react_jsx_runtime.jsx)("div", { className: "personal-model-segment", role: "group", "aria-label": t("menu.effort"), children: footerEfforts.map((level) => (0, react_jsx_runtime.jsx)("button", { type: "button", disabled: busy, role: "menuitemradio", "aria-checked": footerActiveEffort === level.effort, className: footerActiveEffort === level.effort ? "active" : void 0, title: level.label, onClick: () => { chooseFooterEffort(level.effort); }, children: level.effort === void 0 ? "omit" : level.effort }, level.key)) })
						] })
					] }),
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
