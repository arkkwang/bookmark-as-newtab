// Feature lifecycle and host extension points. No feature semantics.
// setup(ctx) may return a disposer. Subscriptions belong to that setup instance;
// the runtime removes them even if setup fails. Features clean up their own
// listeners/timers on setup failure and in dispose().
export function createFeatureRuntime(features) {
  const definitions = features.flatMap((feature) => [feature, ...(feature.settings || [])]);
  const owners = new Map(features.flatMap((feature) => (feature.settings || []).map((setting) => [setting.id, feature.id])));
  const enabled = new Map();
  const active = new Map();
  let host = null;
  let latestView = null;
  let queue = Promise.resolve();
  const key = (feature) => `feature.${feature.id}.enabled`;
  const enqueue = (operation) => {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  };

  async function release(scope) {
    for (const child of scope.settings.values()) await release(child);
    try { await scope.dispose?.(); }
    catch (error) { console.error("features: dispose failed", error); }
    finally {
      scope.before.clear();
      scope.after.clear();
      scope.visible.clear();
      scope.hidden.clear();
      scope.click.clear();
      scope.slot.remove();
      scope.style?.remove();
    }
  }

  async function prepare(feature) {
    const scope = {
      settings: new Map(), before: new Set(), after: new Set(), click: new Set(),
      visible: new Set(), hidden: new Set(), slot: document.createElement("div"),
    };
    scope.slot.className = "feature-slot";
    const subscribe = (listeners) => (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    };
    try {
      host.controlsSlot.appendChild(scope.slot);
      if (feature.stylesheet) {
        scope.style = document.createElement("link");
        scope.style.rel = "stylesheet";
        scope.style.href = feature.stylesheet;
        document.head.appendChild(scope.style);
      }
      scope.dispose = await feature.setup({
        controlsSlot: scope.slot,
        controlsElement: host.controlsElement,
        onBeforeRender: subscribe(scope.before),
        onAfterRender: subscribe(scope.after),
        onVisibleItems: subscribe(scope.visible),
        onBookmarkClick: subscribe(scope.click),
      });
      for (const setting of feature.settings || []) {
        if (enabled.get(setting.id)) scope.settings.set(setting.id, await prepare(setting));
      }
      return scope;
    } catch (error) {
      await release(scope);
      throw error;
    }
  }

  function notify(callbacks, ...args) {
    for (const callback of [...callbacks]) {
      try { callback(...args); }
      catch (error) { console.error("features: notification failed", error); }
    }
  }

  // Each producer owns one declaration, valid only for this committed view.
  function mountView(id, scope, view) {
    scope.hidden.clear();
    let mounting = true;
    notify(scope.after, view.items, (items) => {
      if (latestView !== view || active.get(id) !== scope) return;
      scope.hidden = new Set(items);
      if (!mounting) publishVisible();
    });
    mounting = false;
  }

  // Resolve all producers before notifying consumers, regardless of registration order.
  function publishVisible(newScope) {
    if (!latestView) return;
    const hidden = new Set();
    for (const scope of active.values()) {
      for (const item of scope.hidden) hidden.add(item);
    }
    const visible = latestView.items.filter((item) => {
      const hide = hidden.has(item);
      if (item.element.hidden !== hide) item.element.hidden = hide;
      return !hide;
    });
    const previous = latestView.visible;
    if (previous && previous.length === visible.length && previous.every((item, i) => item === visible[i])) {
      if (newScope) notify(newScope.visible, previous);
      return;
    }
    latestView.visible = visible;
    for (const scope of active.values()) notify(scope.visible, visible);
  }

  return {
    listFeatures: () => features.slice(),
    isEnabled: (id) => enabled.get(id) === true,
    init(context) {
      return enqueue(async () => {
        if (host) throw new Error("Feature runtime is already initialized");
        host = context;
        let stored = {};
        try { stored = await chrome.storage.local.get(definitions.map(key)); }
        catch (error) { console.warn("features: using default settings", error); }
        for (const definition of definitions) {
          enabled.set(definition.id, stored[key(definition)] === undefined ? !!definition.defaultEnabled : !!stored[key(definition)]);
        }
        for (const feature of features) {
          const value = stored[key(feature)] === undefined ? !!feature.defaultEnabled : !!stored[key(feature)];
          enabled.set(feature.id, false);
          if (!value) continue;
          try {
            active.set(feature.id, await prepare(feature));
            enabled.set(feature.id, true);
          } catch (error) {
            console.error(`features: ${feature.id}.setup failed`, error);
          }
        }
      });
    },
    setEnabled(id, value) {
      return enqueue(async () => {
        const feature = definitions.find((candidate) => candidate.id === id);
        if (!feature || !host || enabled.get(id) === !!value) return false;
        const owner = owners.get(id);
        if (owner) {
          const parent = active.get(owner);
          const next = value && parent ? await prepare(feature) : null;
          try { await chrome.storage.local.set({ [key(feature)]: !!value }); }
          catch (error) { if (next) await release(next); throw error; }
          enabled.set(id, !!value);
          const previous = parent?.settings.get(id);
          if (previous) await release(previous);
          parent?.settings.delete(id);
          if (next) parent.settings.set(id, next);
          return false;
        }
        // Stage setup before committing the preference. Failure leaves the
        // previous enabled state intact; queued transitions cannot overlap.
        const previous = active.get(id);
        const next = value ? await prepare(feature) : null;
        try { await chrome.storage.local.set({ [key(feature)]: !!value }); }
        catch (error) {
          if (next) await release(next);
          throw error;
        }
        const needsRender = !!(previous?.before.size || next?.before.size);
        enabled.set(id, !!value);
        active.delete(id);
        if (previous) await release(previous);
        if (next) {
          active.set(id, next);
          // Visual-only features can activate on the current DOM immediately.
          if (latestView) mountView(id, next, latestView);
        }
        publishVisible(next);
        return needsRender;
      });
    },
    clearFeatureState(id) {
      return enqueue(async () => {
        const feature = features.find((candidate) => candidate.id === id);
        if (typeof feature?.clear !== "function") return false;
        await feature.clear();
        return !!active.get(id)?.before.size;
      });
    },
    async beforeRender(source) {
      let tree = structuredClone(source);
      // Registration order is deterministic even after toggling a feature.
      for (const feature of features) {
        const scope = active.get(feature.id);
        if (!scope) continue;
        for (const callback of [...scope.before]) {
          const draft = structuredClone(tree);
          try {
            await callback(draft);
            if (active.get(feature.id) === scope) tree = draft;
          } catch (error) {
            console.error(`features: ${feature.id}.beforeRender failed`, error);
          }
        }
      }
      return tree;
    },
    afterRender(items) {
      latestView = { items, visible: null };
      for (const feature of features) {
        const scope = active.get(feature.id);
        if (scope) mountView(feature.id, scope, latestView);
      }
      publishVisible();
    },
    bookmarkClick(url) {
      for (const feature of features) {
        const scope = active.get(feature.id);
        if (scope) notify(scope.click, url);
      }
    },
    dispose() {
      return enqueue(async () => {
        const scopes = [...active.values()];
        active.clear();
        publishVisible();
        enabled.clear();
        latestView = null;
        host = null;
        for (const scope of scopes) await release(scope);
      });
    },
  };
}
